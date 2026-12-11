/**
 * Caps for "Explain with Coey" (confirmed defaults). Larger files are explained in part, and the answer
 * always says which part was covered. Kept in one place so cost can be tuned without hunting.
 */
export const EXPLAIN_LIMITS = {
  /** Largest file we download for reading (matches the Thing attachment cap). */
  maxBytes: 20 * 1024 * 1024,
  /** PDF pages read from the start of the document. */
  maxPdfPages: 60,
  /** Spreadsheet rows read in total across all sheets. */
  maxRows: 3000,
  /** Target size of one part sent to Coey (characters). The server accepts up to `serverTextChars`. */
  partChars: 5000,
  /** Parts per file; anything after is left out and reported. */
  maxParts: 12,
  /** Parts read at the same time. */
  concurrency: 2,
  /** Hard cap the server enforces on one text field. */
  serverTextChars: 6000,
  /** Rough seconds per part, used only for the "this may take about…" notice. */
  secondsPerPart: 8,
} as const;

/** "1.4 MB" style size, kept here so the reader has no dependency on UI helpers. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
