/** Request/response shapes of POST /api/coey/explain-file, shared by the browser and the server. */
import type { ReadableKind } from "./extract";

export type FileExplanation = {
  title: string;
  overview: string;
  key_points: string[];
  numbers: string[];
  caveats: string[];
};

export type PartNotes = { notes: string; key_points: string[]; numbers: string[] };

type Common = { fileName: string; kind: ReadableKind; coverage: string; question?: string };

export type ExplainFileRequest =
  | (Common & { mode: "single"; text: string })
  | (Common & { mode: "part"; text: string; label: string; partIndex: number; partCount: number })
  | (Common & {
      mode: "combine";
      parts: Array<PartNotes & { label: string }>;
      /** Labels of parts that could not be read, so the answer can say so. */
      missing: string[];
    });

export type ExplainFileResponse =
  | { mode: "single" | "combine"; explanation: FileExplanation }
  | { mode: "part"; notes: PartNotes };

/** Field caps, enforced by the server and respected by the client. */
export const EXPLAIN_FIELD_LIMITS = {
  fileName: 160,
  coverage: 200,
  question: 300,
  label: 120,
  text: 6000,
  notes: 1500,
  point: 300,
  partPoints: 5,
  partNumbers: 5,
  maxParts: 12,
} as const;

/** Plain-text version of an explanation (Copy button, and the Magic Box follow-up source). */
export function explanationToText(e: FileExplanation, coverage: string): string {
  const lines = [e.title, "", e.overview];
  if (e.key_points.length) lines.push("", "Key points:", ...e.key_points.map((p) => `- ${p}`));
  if (e.numbers.length) lines.push("", "Notable figures:", ...e.numbers.map((p) => `- ${p}`));
  if (e.caveats.length) lines.push("", "Notes:", ...e.caveats.map((p) => `- ${p}`));
  lines.push("", `Coverage: ${coverage}`);
  return lines.join("\n");
}
