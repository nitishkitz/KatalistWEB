/**
 * Chat replies (`list_messages.reply_to_message_id`) and quick reactions (`list_message_reactions`)
 * come from migration 20261207110000. A database that has not applied it yet must keep working:
 * the first "missing column/table" answer switches the feature off for this session, the request is
 * repeated without it, and the UI hides the reply/reaction controls.
 */
const MISSING_SCHEMA_CODES = new Set(["42703", "42P01", "PGRST204", "PGRST205"]);

export function isMissingSchemaError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: unknown; message?: unknown };
  if (typeof e.code === "string" && MISSING_SCHEMA_CODES.has(e.code)) return true;
  return typeof e.message === "string" &&
    /column .* does not exist|relation .* does not exist|could not find the .*(column|table)/i.test(e.message);
}

export const chatSchema = { replies: true, reactions: true, meta: true };

/** Tests only: start each case with both features assumed present. */
export function resetChatSchema(): void {
  chatSchema.replies = true;
  chatSchema.reactions = true;
  chatSchema.meta = true;
}

/** WhatsApp-style quick reactions, the same set as the mobile app (list_models.dart). */
export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"] as const;

/** One reaction per person: the same emoji again removes it; another emoji replaces mine. */
export function reactionWrite(
  reactions: ReadonlyArray<{ emoji: string; profileIds: readonly string[] }> | undefined,
  profileId: string,
  emoji: string,
): "remove" | "set" {
  const mine = reactions?.find((r) => r.profileIds.includes(profileId))?.emoji ?? null;
  return mine === emoji ? "remove" : "set";
}
