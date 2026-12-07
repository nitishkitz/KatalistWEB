export type ConversationMessage = { role: "user" | "assistant"; content: string };
/** Keep early user decisions alongside recent exchanges; never relabel assistant text as user facts. */
export function conversationHistory(raw: unknown, maxBytes = Number.POSITIVE_INFINITY): ConversationMessage[] {
  if (!Array.isArray(raw)) return [];
  const safe = raw
    .filter((t): t is ConversationMessage =>
      Boolean(
        t &&
        typeof t === "object" &&
        (t.role === "user" || t.role === "assistant") &&
        typeof t.content === "string" &&
        t.content.trim(),
      ),
    )
    .map((t) => ({ role: t.role, content: t.content.slice(0, 1200) }));
  const selected =
    safe.length <= 32
      ? safe
      : [
          ...safe
            .slice(0, -24)
            .filter((t) => t.role === "user")
            .slice(0, 8),
          ...safe.slice(-24),
        ];
  // Byte budget (UTF-8 of the JSON): Indic scripts are ~3 bytes a character, so 32 turns can
  // reach ~115 KB and break the routes' 64 KB body cap. Drop the oldest turns first.
  while (selected.length > 0 && jsonBytes(selected) > maxBytes) selected.shift();
  return selected;
}

/** Request body cap of /api/assistant/stream and /api/coey/prepare-thought is 64 KB; stay under it. */
export const COEY_REQUEST_BUDGET_BYTES = 56 * 1024;
/** Most of the budget a turn's file excerpts may use, so history always keeps some room. */
export const COEY_SOURCES_BUDGET_BYTES = 24 * 1024;

const encoder = new TextEncoder();
export function jsonBytes(value: unknown): number {
  return encoder.encode(JSON.stringify(value) ?? "").length;
}

/** Shortens file excerpts (marking them partial) until they fit [maxBytes]. */
export function fitFileSources<T extends { text: string; partial: boolean }>(sources: T[], maxBytes = COEY_SOURCES_BUDGET_BYTES): T[] {
  let fitted = sources;
  while (fitted.length > 0 && jsonBytes(fitted) > maxBytes) {
    const longest = fitted.reduce((a, b, i, all) => (b.text.length > all[a]!.text.length ? i : a), 0);
    const text = fitted[longest]!.text;
    if (text.length <= 200) {
      fitted = fitted.filter((_, i) => i !== longest);
      continue;
    }
    fitted = fitted.map((s, i) => (i === longest ? { ...s, text: text.slice(0, Math.floor(text.length * 0.75)), partial: true } : s));
  }
  return fitted;
}
