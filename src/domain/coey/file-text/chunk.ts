import { EXPLAIN_LIMITS } from "./limits";

/** One labelled piece of extracted text: a PDF page, a sheet, or a whole text document. */
export type TextSegment = {
  /** Where this text comes from, e.g. "Page 3" or "Sheet: Sales". */
  label: string;
  text: string;
  /** Repeated at the top of every continuation piece (the header row of a sheet). */
  header?: string;
};

/** One request's worth of text, with a human label such as "Page 4 – Page 6". */
export type TextPart = { index: number; label: string; text: string };

export type ChunkResult = {
  parts: TextPart[];
  /** True when parts were dropped because of `maxParts`. */
  truncated: boolean;
  /** Label of the last piece that was kept (for "Coey read up to …"). */
  lastLabel: string | null;
};

/** Cuts at most `max` characters without splitting a surrogate pair (an emoji or rare script character). */
function safeCut(text: string, max: number): number {
  if (text.length <= max) return text.length;
  let at = max;
  const code = text.charCodeAt(at);
  if (code >= 0xdc00 && code <= 0xdfff) at -= 1;
  return at;
}

/** Splits one long text on line breaks, then on spaces, so no piece is longer than `max`. */
function splitLong(text: string, max: number): string[] {
  const out: string[] = [];
  let current = "";
  const flush = () => {
    if (current.trim()) out.push(current);
    current = "";
  };
  for (const line of text.split("\n")) {
    if (line.length > max) {
      flush();
      let rest = line;
      while (rest.length > max) {
        let cut = safeCut(rest, max);
        const space = rest.lastIndexOf(" ", cut);
        if (space > max * 0.6) cut = space;
        out.push(rest.slice(0, cut));
        rest = rest.slice(cut).trimStart();
      }
      current = rest;
      continue;
    }
    const next = current ? `${current}\n${line}` : line;
    if (next.length > max) {
      flush();
      current = line;
    } else current = next;
  }
  flush();
  return out;
}

/**
 * Packs labelled segments into parts of about `target` characters, on segment and line boundaries.
 * Each piece inside a part starts with its label in square brackets, so Coey can say "on page 7".
 */
export function chunkSegments(
  segments: ReadonlyArray<TextSegment>,
  options: { target?: number; maxParts?: number } = {},
): ChunkResult {
  const target = options.target ?? EXPLAIN_LIMITS.partChars;
  const maxParts = options.maxParts ?? EXPLAIN_LIMITS.maxParts;

  const pieces: Array<{ label: string; text: string }> = [];
  for (const segment of segments) {
    const text = segment.text.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    if (!text) continue;
    const header = segment.header?.trim();
    const marker = `[${segment.label}]\n`;
    const room = Math.max(200, target - marker.length - (header ? header.length + 1 : 0));
    const bodies = splitLong(text, room);
    bodies.forEach((body, i) => {
      const withHeader = header && i > 0 ? `${header}\n${body}` : body;
      pieces.push({ label: segment.label, text: `${marker}${withHeader}` });
    });
  }

  const parts: TextPart[] = [];
  let truncated = false;
  let lastLabel: string | null = null;
  let current: { first: string; last: string; texts: string[]; size: number } | null = null;
  const close = () => {
    if (!current) return;
    parts.push({
      index: parts.length,
      label: current.first === current.last ? current.first : `${current.first} – ${current.last}`,
      text: current.texts.join("\n\n"),
    });
    current = null;
  };
  for (const piece of pieces) {
    const size = piece.text.length + 2;
    if (current && current.size + size > target) close();
    if (!current) {
      if (parts.length >= maxParts) {
        truncated = true;
        break;
      }
      current = { first: piece.label, last: piece.label, texts: [], size: 0 };
    }
    current.texts.push(piece.text);
    current.last = piece.label;
    current.size += size;
    lastLabel = piece.label;
  }
  close();
  return { parts, truncated, lastLabel };
}

/** "about 1 minute" style estimate for the large-file notice. */
export function estimateDuration(partCount: number): string {
  const seconds = Math.ceil(partCount / EXPLAIN_LIMITS.concurrency) * EXPLAIN_LIMITS.secondsPerPart + 6;
  if (seconds < 50) return "less than a minute";
  const minutes = Math.round(seconds / 60);
  return minutes <= 1 ? "about 1 minute" : `about ${minutes} minutes`;
}
