export type FileSource = { id: string; name: string; text: string; partial: boolean };
export function sanitizeFileSources(raw: unknown): FileSource[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 3)
    .flatMap((v) =>
      v &&
      typeof v === "object" &&
      typeof v.id === "string" &&
      typeof v.name === "string" &&
      typeof v.text === "string"
        ? [
            {
              id: v.id.slice(0, 100),
              name: v.name.slice(0, 160),
              text: v.text.slice(0, 6000),
              partial: v.partial === true || v.text.length > 6000,
            },
          ]
        : [],
    );
}

const UNSUPPORTED =
  "Reading is supported for PDF, Excel (.xlsx), Word (.docx), text, CSV, Markdown and JSON files. Images and other files can be attached, but their contents cannot be read here.";

/**
 * Magic Box "Read text": a short excerpt (first 6,000 characters) for the assistant. PDF, Excel and Word files go
 * through the same browser extractor as "Explain with Coey"; for a full read of a long file, use Explain with Coey.
 */
export async function readTextAttachment(
  id: string,
  file: { name: string; size: number; type: string; text: () => Promise<string> },
): Promise<FileSource> {
  const binary = /\.(pdf|xlsx|docx)$/i.test(file.name);
  if (binary && typeof Blob !== "undefined" && file instanceof Blob) {
    const [{ extractFileText }, { chunkSegments }] = await Promise.all([
      import("./file-text/extract"),
      import("./file-text/chunk"),
    ]);
    const extracted = await extractFileText(file, file.name, file.type);
    const { parts, truncated } = chunkSegments(extracted.segments, { target: 6000, maxParts: 2 });
    const first = parts[0]?.text ?? "";
    if (!first.trim()) throw new Error("This file does not contain supported readable text.");
    return { id, name: file.name, text: first.slice(0, 6000), partial: parts.length > 1 || truncated || !!extracted.limitNote };
  }
  if (!/\.(txt|csv|md|json)$/i.test(file.name) || file.size > 1024 * 1024) throw new Error(UNSUPPORTED);
  const text = await file.text();
  if (!text.trim() || text.includes("\0"))
    throw new Error("This file does not contain supported readable text.");
  return { id, name: file.name, text: text.slice(0, 6000), partial: text.length > 6000 };
}
