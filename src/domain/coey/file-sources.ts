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
export async function readTextAttachment(
  id: string,
  file: { name: string; size: number; type: string; text: () => Promise<string> },
): Promise<FileSource> {
  if (!/\.(txt|csv|md|json)$/i.test(file.name) || file.size > 1024 * 1024)
    throw new Error(
      "Reading is supported for text, CSV, Markdown and JSON files up to 1 MB. PDFs and images can be attached, but their contents cannot be read here.",
    );
  const text = await file.text();
  if (!text.trim() || text.includes("\0"))
    throw new Error("This file does not contain supported readable text.");
  return { id, name: file.name, text: text.slice(0, 6000), partial: text.length > 6000 };
}
