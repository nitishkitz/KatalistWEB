import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Copy, FileText, Loader2, MessageCircle, RotateCcw, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { CoeyMarkdown } from "@/features/court/assistant/results/CoeyMarkdown";
import { explanationToText } from "@/domain/coey/file-text/contract";
import { FileTextError } from "@/domain/coey/file-text/extract";
import { closeExplain, openExplain, useExplainRequest } from "./explain-store";
import { FileFetchError, fetchFileBlob, type ExplainFileRef } from "./file-ref";
import { buildPlan, ExplainRequestError, postExplainFile, runExplain, type ExplainPlan, type ExplainResult } from "./run-explain";

type View =
  | { stage: "fetching" }
  | { stage: "extracting" }
  | { stage: "confirm"; plan: ExplainPlan }
  | { stage: "reading"; plan: ExplainPlan; done: number; total: number }
  | { stage: "combining"; plan: ExplainPlan }
  | { stage: "done"; result: ExplainResult; fromCache: boolean }
  | { stage: "error"; message: string };

/** Session cache: explaining the same file again is instant and costs nothing. */
const cache = new Map<string, ExplainResult>();
const cacheKey = (ref: ExplainFileRef) => `${ref.key}|${ref.size ?? ""}`;

function friendlyError(error: unknown): string {
  if (error instanceof FileTextError || error instanceof FileFetchError || error instanceof ExplainRequestError) return error.message;
  return "Coey could not explain this file right now. Please try again.";
}

/** Mounted once in AppShell. Opens from any "Explain with Coey" button through the explain store. */
export function CoeyExplainPanel() {
  const request = useExplainRequest();
  const [view, setView] = useState<View>({ stage: "fetching" });
  const controllerRef = useRef<AbortController | null>(null);
  const [copied, setCopied] = useState(false);

  const start = useCallback((ref: ExplainFileRef, plan: ExplainPlan, controller: AbortController) => {
    setView({ stage: "reading", plan, done: 0, total: plan.parts.length });
    runExplain(plan, {
      post: postExplainFile,
      signal: controller.signal,
      onProgress: (p) =>
        setView(p.stage === "combining" ? { stage: "combining", plan } : { stage: "reading", plan, done: p.done, total: p.total }),
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        cache.set(cacheKey(ref), result);
        setView({ stage: "done", result, fromCache: false });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setView({ stage: "error", message: friendlyError(error) });
      });
  }, []);

  // A new request (or the same file clicked again) cancels whatever was running.
  useEffect(() => {
    controllerRef.current?.abort();
    setCopied(false);
    if (!request) return;
    const { ref } = request;
    const cached = cache.get(cacheKey(ref));
    if (cached) {
      setView({ stage: "done", result: cached, fromCache: true });
      return;
    }
    const controller = new AbortController();
    controllerRef.current = controller;
    (async () => {
      try {
        setView({ stage: "fetching" });
        const blob = await fetchFileBlob(ref, controller.signal);
        if (controller.signal.aborted) return;
        setView({ stage: "extracting" });
        const { extractFileText } = await import("@/domain/coey/file-text/extract");
        const extracted = await extractFileText(blob, ref.name, ref.mime || blob.type);
        if (controller.signal.aborted) return;
        const plan = buildPlan(ref.name, extracted);
        if (plan.large) setView({ stage: "confirm", plan });
        else start(ref, plan, controller);
      } catch (error) {
        if (!controller.signal.aborted) setView({ stage: "error", message: friendlyError(error) });
      }
    })();
    return () => controller.abort();
  }, [request, start]);

  const busy = view.stage === "reading" || view.stage === "combining";

  // Leaving the page mid-way would lose the work: ask the browser to confirm.
  useEffect(() => {
    if (!busy) return;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [busy]);

  useEffect(() => {
    if (!request) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) closeExplain();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [request, busy]);

  if (!request) return null;
  const { ref } = request;

  const cancel = () => {
    controllerRef.current?.abort();
    closeExplain();
  };

  const explainAgain = () => {
    cache.delete(cacheKey(ref));
    openExplain(ref);
  };

  const copy = async (result: ExplainResult) => {
    try {
      await navigator.clipboard.writeText(explanationToText(result.explanation, result.coverage));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Could not copy. Select the text and copy it instead.");
    }
  };

  const askFollowUp = async (result: ExplainResult) => {
    const { requestCoeyAsk, revealGlobalMagicBox } = await import("@/features/court/magic-box-entry");
    const handled = requestCoeyAsk({
      question: `What should I focus on in "${ref.name}"?`.slice(0, 800),
      source: { id: `explain:${ref.key}`.slice(0, 100), name: ref.name, text: explanationToText(result.explanation, result.coverage), partial: result.coverage !== "Whole file" },
    });
    if (!handled) await revealGlobalMagicBox();
    closeExplain();
  };

  return (
    <aside
      role="dialog"
      aria-modal="false"
      aria-label={`Coey explains ${ref.name}`}
      className="fixed bottom-4 right-4 top-20 z-[70] flex w-[420px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white katalist-elevation-dialog animate-in slide-in-from-right-8 fade-in duration-200"
    >
      <header className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-violet-100 text-violet-700">
          <Sparkles className="h-4 w-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-slate-900">Coey explains</p>
          <p className="flex items-center gap-1 truncate text-xs text-slate-500" title={ref.name}>
            <FileText className="h-3 w-3 shrink-0" aria-hidden />
            <span className="truncate">{ref.name}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={cancel}
          aria-label={busy ? "Stop and close" : "Close"}
          className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-5 py-4">
        {(view.stage === "fetching" || view.stage === "extracting") && (
          <Status text={view.stage === "fetching" ? "Getting the file…" : "Reading the text…"} />
        )}

        {view.stage === "confirm" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <p className="font-medium">This file is large ({view.plan.sizeNote}).</p>
              <p className="mt-1">
                Coey will read it in {view.plan.parts.length} parts. This may take {view.plan.estimate}. Please keep this page open
                while Coey reads.
              </p>
              {view.plan.coverage !== "Whole file" && (
                <p className="mt-2 text-amber-800">Coey will cover: {view.plan.coverage}.</p>
              )}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => controllerRef.current && start(ref, view.plan, controllerRef.current)}
                className="rounded-full bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-700"
              >
                Start
              </button>
              <button type="button" onClick={cancel} className="rounded-full border border-slate-200 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
                Cancel
              </button>
            </div>
          </div>
        )}

        {(view.stage === "reading" || view.stage === "combining") && (
          <div className="space-y-4">
            <Status
              text={
                view.stage === "combining"
                  ? "Putting it together…"
                  : view.total > 1
                    ? `Reading part ${Math.min(view.done + 1, view.total)} of ${view.total}…`
                    : "Coey is reading…"
              }
            />
            {view.plan.parts.length > 1 && (
              <>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={view.plan.parts.length} aria-valuenow={view.stage === "combining" ? view.plan.parts.length : view.done}>
                  <div
                    className="h-full rounded-full bg-violet-500 transition-[width] duration-500"
                    style={{ width: `${view.stage === "combining" ? 100 : Math.round((view.done / view.total) * 100)}%` }}
                  />
                </div>
                <p className="text-xs text-slate-500">This is a large file, so it takes a little longer. Please keep this page open.</p>
              </>
            )}
            <button type="button" onClick={cancel} className="rounded-full border border-slate-200 px-4 py-1.5 text-xs text-slate-700 hover:bg-slate-50">
              Cancel
            </button>
          </div>
        )}

        {view.stage === "error" && (
          <div className="space-y-4">
            <div className="flex gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <p>{view.message}</p>
            </div>
            <button type="button" onClick={explainAgain} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-4 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
              <RotateCcw className="h-3.5 w-3.5" /> Try again
            </button>
          </div>
        )}

        {view.stage === "done" && <ResultView result={view.result} />}
      </div>

      {view.stage === "done" && (
        <footer className="flex flex-wrap gap-2 border-t border-slate-100 px-5 py-3">
          <button type="button" onClick={() => void askFollowUp(view.result)} className="inline-flex items-center gap-1.5 rounded-full bg-violet-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-violet-700">
            <MessageCircle className="h-3.5 w-3.5" /> Ask a follow-up
          </button>
          <button type="button" onClick={() => void copy(view.result)} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-3.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50">
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? "Copied" : "Copy"}
          </button>
          <button type="button" onClick={explainAgain} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-3.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50">
            <RotateCcw className="h-3.5 w-3.5" /> Explain again
          </button>
        </footer>
      )}
    </aside>
  );
}

function Status({ text }: { text: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-slate-600" aria-live="polite">
      <Loader2 className="h-4 w-4 animate-spin text-violet-500" aria-hidden /> {text}
    </p>
  );
}

function ResultView({ result }: { result: ExplainResult }) {
  const { explanation: e } = result;
  return (
    <article className="space-y-4 text-sm leading-relaxed text-slate-700">
      <h2 className="text-base font-semibold text-slate-900">{e.title}</h2>
      <CoeyMarkdown text={e.overview} />
      {e.key_points.length > 0 && (
        <section>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Key points</h3>
          <ul className="list-disc space-y-1 pl-5">
            {e.key_points.map((p, i) => <li key={i}>{p}</li>)}
          </ul>
        </section>
      )}
      {e.numbers.length > 0 && (
        <section>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Notable figures</h3>
          <ul className="list-disc space-y-1 pl-5">
            {e.numbers.map((p, i) => <li key={i}>{p}</li>)}
          </ul>
        </section>
      )}
      {(e.caveats.length > 0 || result.missing.length > 0 || result.coverage !== "Whole file") && (
        <section className="rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-600">
          {result.coverage !== "Whole file" && <p>Coverage: {result.coverage}.</p>}
          {result.missing.length > 0 && <p>Coey could not read: {result.missing.join(", ")}.</p>}
          {e.caveats.map((c, i) => <p key={i}>{c}</p>)}
        </section>
      )}
      <p className="text-[11px] text-slate-400">Coey can make mistakes. Check important details in the file.</p>
    </article>
  );
}
