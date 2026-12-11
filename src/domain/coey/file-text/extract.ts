import type { TextSegment } from "./chunk";
import { EXPLAIN_LIMITS, formatBytes as formatFileSize } from "./limits";

export type ReadableKind = "pdf" | "spreadsheet" | "document" | "text";

export type ExtractedText = {
  kind: ReadableKind;
  segments: TextSegment[];
  /** Set when the extractor stopped early, e.g. "60 of 140 pages" or "3,000 of 9,214 rows". */
  limitNote: string | null;
  /** Short size description for the notice, e.g. "140 pages" or "3 sheets". */
  sizeNote: string;
};

/** A friendly, user-facing reason Coey cannot read a file. */
export class FileTextError extends Error {
  readonly code: "unsupported" | "too_large" | "empty" | "scanned" | "invalid";
  constructor(message: string, code: FileTextError["code"]) {
    super(message);
    this.code = code;
  }
}

const TEXT_EXT = /\.(txt|csv|tsv|md|markdown|json|log|xml|html?|ya?ml)$/i;

/** Which reader applies to a file, or null when Coey cannot read it (images, video, legacy .xls/.doc …). */
export function readableKind(name: string, mime?: string | null): ReadableKind | null {
  const lower = name.toLowerCase();
  if (/\.xlsx$/.test(lower) || (mime ?? "").includes("spreadsheetml")) return "spreadsheet";
  if (/\.docx$/.test(lower) || (mime ?? "").includes("wordprocessingml")) return "document";
  if (TEXT_EXT.test(lower) || /^text\//.test(mime ?? "") || mime === "application/json") return "text";
  return /\.pdf$/.test(lower) || mime === "application/pdf" ? "pdf" : null;
}

const tidy = (s: string) => s.replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").trim();

async function extractPdf(bytes: Uint8Array): Promise<ExtractedText> {
  const { loadPdfjs } = await import("./load-pdfjs");
  const pdfjs = await loadPdfjs();
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: bytes }).promise;
  } catch (error) {
    const name = error && typeof error === "object" && "name" in error ? String(error.name) : "";
    throw new FileTextError(
      name === "PasswordException"
        ? "This PDF is password-protected, so Coey cannot read it."
        : "This PDF could not be opened.",
      "invalid",
    );
  }
  try {
    const total = doc.numPages;
    const count = Math.min(total, EXPLAIN_LIMITS.maxPdfPages);
    const segments: TextSegment[] = [];
    for (let n = 1; n <= count; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let text = "";
      for (const item of content.items) {
        if (!("str" in item)) continue;
        text += item.str + (item.hasEOL ? "\n" : " ");
      }
      page.cleanup();
      segments.push({ label: `Page ${n}`, text: tidy(text) });
    }
    const chars = segments.reduce((sum, s) => sum + s.text.length, 0);
    // A scanned PDF is images of pages: almost no text layer.
    if (chars < Math.max(40, count * 15))
      throw new FileTextError(
        "This PDF looks like a scanned image, so Coey cannot read its text.",
        "scanned",
      );
    return {
      kind: "pdf",
      segments,
      limitNote: total > count ? `${count} of ${total} pages` : null,
      sizeNote: `${total} page${total === 1 ? "" : "s"}`,
    };
  } finally {
    void doc.destroy();
  }
}

async function extractSpreadsheet(bytes: Uint8Array): Promise<ExtractedText> {
  const { readXlsxSheets } = await import("@/features/qa/spreadsheet");
  let sheets;
  try {
    sheets = await readXlsxSheets(bytes, { maxRows: EXPLAIN_LIMITS.maxRows });
  } catch {
    throw new FileTextError("This Excel file could not be opened.", "invalid");
  }
  const clean = (row: string[]) => row.map((c) => c.replace(/[\t\r\n]+/g, " ").trim()).join("\t").replace(/\t+$/, "");
  const segments: TextSegment[] = [];
  let kept = 0;
  let total = 0;
  for (const sheet of sheets) {
    total += sheet.totalRows;
    kept += sheet.rows.length;
    const lines = sheet.rows.map(clean).filter((line) => line.trim());
    if (!lines.length) continue;
    segments.push({ label: `Sheet: ${sheet.name}`, header: lines[0], text: lines.join("\n") });
  }
  const fmt = (n: number) => n.toLocaleString("en-IN");
  return {
    kind: "spreadsheet",
    segments,
    limitNote: total > kept ? `${fmt(kept)} of ${fmt(total)} rows` : null,
    sizeNote: `${sheets.length} sheet${sheets.length === 1 ? "" : "s"}, ${fmt(total)} rows`,
  };
}

const unxml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    if (e[0] === "#")
      return String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()] ?? "";
  });

/** Word paragraphs and table cells from word/document.xml; tabs and line breaks kept. */
export function docxXmlToText(xml: string): string {
  const body = xml.replace(/<w:tab\/>/g, "\t").replace(/<w:(br|cr)\/>/g, "\n");
  const paragraphs: string[] = [];
  for (const p of body.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)) {
    const text = [...p[1].matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>|(\t|\n)/g)]
      .map((m) => (m[1] !== undefined ? unxml(m[1]) : m[2]))
      .join("");
    paragraphs.push(text);
  }
  return paragraphs.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

async function extractDocument(bytes: Uint8Array): Promise<ExtractedText> {
  const { zipRead } = await import("@/features/qa/spreadsheet");
  let xml: Uint8Array | undefined;
  try {
    xml = (await zipRead(bytes, "Word")).get("word/document.xml");
  } catch {
    throw new FileTextError("This Word file could not be opened.", "invalid");
  }
  if (!xml) throw new FileTextError("This Word file could not be opened.", "invalid");
  const text = docxXmlToText(new TextDecoder().decode(xml));
  return { kind: "document", segments: [{ label: "Document", text }], limitNote: null, sizeNote: `${text.split(/\s+/).length.toLocaleString("en-IN")} words` };
}

async function extractPlain(blob: Blob): Promise<ExtractedText> {
  const text = await blob.text();
  if (text.includes("\0")) throw new FileTextError("This file does not contain readable text.", "unsupported");
  return { kind: "text", segments: [{ label: "Text", text }], limitNote: null, sizeNote: formatFileSize(blob.size) };
}

/** Extracts labelled text from a downloaded file in the browser. Throws FileTextError with a friendly message. */
export async function extractFileText(blob: Blob, name: string, mime?: string | null): Promise<ExtractedText> {
  const kind = readableKind(name, mime ?? blob.type);
  if (!kind)
    throw new FileTextError(
      "Coey can read PDF, Excel (.xlsx), Word (.docx), CSV and text files. This file type is not supported yet.",
      "unsupported",
    );
  if (blob.size > EXPLAIN_LIMITS.maxBytes)
    throw new FileTextError(
      `This file is ${formatFileSize(blob.size)}. Coey can read files up to ${formatFileSize(EXPLAIN_LIMITS.maxBytes)}.`,
      "too_large",
    );
  const result =
    kind === "text"
      ? await extractPlain(blob)
      : await (kind === "pdf" ? extractPdf : kind === "spreadsheet" ? extractSpreadsheet : extractDocument)(
          new Uint8Array(await blob.arrayBuffer()),
        );
  if (!result.segments.some((s) => s.text.trim()))
    throw new FileTextError("This file has no readable text.", "empty");
  return result;
}
