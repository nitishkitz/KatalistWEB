import { chunkSegments, estimateDuration, type TextPart } from "@/domain/coey/file-text/chunk";
import type { ExtractedText, ReadableKind } from "@/domain/coey/file-text/extract";
import { EXPLAIN_LIMITS } from "@/domain/coey/file-text/limits";
import type {
  ExplainFileRequest,
  ExplainFileResponse,
  FileExplanation,
  PartNotes,
} from "@/domain/coey/file-text/contract";

/** What Coey is about to read; shown in the large-file notice before any AI call. */
export type ExplainPlan = {
  fileName: string;
  kind: ReadableKind;
  parts: TextPart[];
  /** "Whole file", or what was left out, e.g. "Read 60 of 140 pages". */
  coverage: string;
  sizeNote: string;
  /** More than one part: ask before starting and show progress. */
  large: boolean;
  estimate: string;
};

export type ExplainResult = {
  explanation: FileExplanation;
  coverage: string;
  /** Labels of parts that could not be read after a retry. */
  missing: string[];
  partCount: number;
};

/** A failed request with what the orchestrator needs to decide on a retry. */
export class ExplainRequestError extends Error {
  readonly status: number;
  readonly retryAfterSec?: number;
  constructor(message: string, status: number, retryAfterSec?: number) {
    super(message);
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

export type PostExplain = (body: ExplainFileRequest, signal: AbortSignal) => Promise<ExplainFileResponse>;

export function buildPlan(fileName: string, extracted: ExtractedText): ExplainPlan {
  const chunked = chunkSegments(extracted.segments);
  const notes: string[] = [];
  if (extracted.limitNote) notes.push(`Read ${extracted.limitNote}`);
  if (chunked.truncated && chunked.lastLabel) notes.push(`stopped after ${chunked.lastLabel} (${EXPLAIN_LIMITS.maxParts}-part limit)`);
  return {
    fileName: fileName.slice(0, 160),
    kind: extracted.kind,
    parts: chunked.parts,
    coverage: notes.length ? notes.join("; ") : "Whole file",
    sizeNote: extracted.sizeNote,
    large: chunked.parts.length > 1,
    estimate: estimateDuration(chunked.parts.length),
  };
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      reject(signal.reason);
    }, { once: true });
  });

/** One request, retried once. A 429 waits for retry-after (at most 30 s); other failures wait ~1.5 s. */
async function withRetry<T>(run: () => Promise<T>, signal: AbortSignal, retryDelayMs: number): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (signal.aborted) throw error;
    const status = error instanceof ExplainRequestError ? error.status : 0;
    if (status === 400 || status === 401 || status === 413 || status === 503) throw error;
    const delay = status === 429 ? Math.min(30, (error as ExplainRequestError).retryAfterSec ?? 5) * 1000 : retryDelayMs;
    await wait(delay, signal);
    return run();
  }
}

/** If the combine call fails twice, the part notes still make a useful (plainer) answer. */
function explanationFromNotes(fileName: string, notes: Array<PartNotes & { label: string }>): FileExplanation {
  return {
    title: fileName,
    overview: notes.map((n) => n.notes).join(" ").slice(0, 1500),
    key_points: notes.flatMap((n) => n.key_points).slice(0, 8),
    numbers: notes.flatMap((n) => n.numbers).slice(0, 6),
    caveats: ["Coey could not merge the parts into one summary, so this shows the notes for each part."],
  };
}

/**
 * Runs the explanation: one call for a small file; for a large file, the parts are read `concurrency` at a
 * time (each retried once), then merged in one combine call. Parts that still fail are skipped and named.
 */
export async function runExplain(
  plan: ExplainPlan,
  deps: {
    post: PostExplain;
    signal: AbortSignal;
    onProgress?: (state: { stage: "reading"; done: number; total: number } | { stage: "combining" }) => void;
    concurrency?: number;
    retryDelayMs?: number;
  },
): Promise<ExplainResult> {
  const { post, signal } = deps;
  const retryDelayMs = deps.retryDelayMs ?? 1500;
  const base = { fileName: plan.fileName, kind: plan.kind, coverage: plan.coverage };
  const total = plan.parts.length;
  if (total === 0) throw new ExplainRequestError("This file has no readable text.", 422);

  if (total === 1) {
    deps.onProgress?.({ stage: "reading", done: 0, total: 1 });
    const res = await withRetry(() => post({ ...base, mode: "single", text: plan.parts[0].text }, signal), signal, retryDelayMs);
    if (res.mode === "part") throw new ExplainRequestError("Unexpected response.", 502);
    return { explanation: res.explanation, coverage: plan.coverage, missing: [], partCount: 1 };
  }

  const notes: Array<(PartNotes & { label: string }) | null> = new Array(total).fill(null);
  let done = 0;
  let next = 0;
  deps.onProgress?.({ stage: "reading", done: 0, total });
  const worker = async () => {
    while (next < total) {
      const part = plan.parts[next++];
      try {
        const res = await withRetry(
          () => post({ ...base, mode: "part", text: part.text, label: part.label, partIndex: part.index, partCount: total }, signal),
          signal,
          retryDelayMs,
        );
        if (res.mode === "part") notes[part.index] = { ...res.notes, label: part.label };
      } catch (error) {
        if (signal.aborted) throw error;
        // Skipped and reported in the answer; the other parts carry on.
      }
      done += 1;
      deps.onProgress?.({ stage: "reading", done, total });
    }
  };
  await Promise.all(Array.from({ length: Math.min(deps.concurrency ?? EXPLAIN_LIMITS.concurrency, total) }, worker));

  const read = notes.filter((n): n is PartNotes & { label: string } => n !== null);
  const missing = plan.parts.filter((p) => !notes[p.index]).map((p) => p.label);
  if (!read.length) throw new ExplainRequestError("Coey could not read this file right now. Please try again.", 502);

  deps.onProgress?.({ stage: "combining" });
  let explanation: FileExplanation;
  try {
    const res = await withRetry(() => post({ ...base, mode: "combine", parts: read, missing }, signal), signal, retryDelayMs);
    if (res.mode === "part") throw new ExplainRequestError("Unexpected response.", 502);
    explanation = res.explanation;
  } catch (error) {
    if (signal.aborted) throw error;
    explanation = explanationFromNotes(plan.fileName, read);
  }
  return { explanation, coverage: plan.coverage, missing, partCount: total };
}

/** The browser's request to the endpoint, with the caller's Supabase session. */
export async function postExplainFile(body: ExplainFileRequest, signal: AbortSignal): Promise<ExplainFileResponse> {
  const { authedFetch } = await import("@/lib/authed-fetch");
  const res = await authedFetch("/api/coey/explain-file", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const data = (await res.json().catch(() => null)) as { message?: string } | ExplainFileResponse | null;
  if (!res.ok) {
    const retry = Number(res.headers.get("retry-after"));
    throw new ExplainRequestError(
      (data && "message" in data && data.message) || "Coey could not read this file right now.",
      res.status,
      Number.isFinite(retry) && retry > 0 ? retry : undefined,
    );
  }
  return data as ExplainFileResponse;
}
