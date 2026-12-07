export type ConversationMessage = { role: "user" | "assistant"; content: string };
/** Keep early user decisions alongside recent exchanges; never relabel assistant text as user facts. */
export function conversationHistory(raw: unknown): ConversationMessage[] {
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
  if (safe.length <= 32) return safe;
  return [
    ...safe
      .slice(0, -24)
      .filter((t) => t.role === "user")
      .slice(0, 8),
    ...safe.slice(-24),
  ];
}
