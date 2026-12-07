/**
 * What a manual nudge answers, and the words shown for it (decision D25).
 *
 * `nudge_thing_v2` either records the nudge ("sent") or lines it up for the holder's next
 * working start ("queued"). A queued nudge has one of two reasons: it is the second tap of the
 * holder's day, or the holder is off right now.
 */
export type NudgeQueuedReason = "second_tap" | "outside_hours";

export type NudgeResult = {
  status: "sent" | "queued";
  reason: NudgeQueuedReason | null;
  holderFirstName: string | null;
  deliverAt: string | null;
};

export const NUDGE_SENT_RESULT: NudgeResult = { status: "sent", reason: null, holderFirstName: null, deliverAt: null };

/** The server's error hint (`RAISE … USING HINT`) mapped to the sentence shown to the person. */
export const NUDGE_HINT_COPY: Record<string, string> = {
  nudge_limit: "Coey already has a tap lined up for tomorrow.",
  not_connected: "You can nudge only people you’re connected with.",
  nudge_blocked: "This is waiting on something, so a nudge wouldn’t help.",
  thing_closed: "This is already done.",
};

/** Reads the jsonb the RPC returns. An unknown or empty shape counts as "sent". */
export function parseNudgeResult(data: unknown): NudgeResult {
  const row = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  if (row.status !== "queued") return NUDGE_SENT_RESULT;
  return {
    status: "queued",
    reason: row.reason === "outside_hours" ? "outside_hours" : "second_tap",
    holderFirstName: typeof row.holder_first_name === "string" && row.holder_first_name ? row.holder_first_name : null,
    deliverAt: typeof row.deliver_at === "string" ? row.deliver_at : null,
  };
}

/** Keeps the original error unless its hint has friendly copy of its own. */
export function friendlyNudgeError(error: unknown): unknown {
  const hint = (error as { hint?: unknown } | null)?.hint;
  const copy = typeof hint === "string" ? NUDGE_HINT_COPY[hint] : undefined;
  if (!copy) return error;
  return Object.assign(new Error(copy), { code: (error as { code?: string }).code, hint });
}

/**
 * The toast for a queued nudge, or null when the nudge was sent. `fallbackFirstName` is used when
 * the server did not return the holder's name.
 */
export function nudgeQueuedMessage(
  result: NudgeResult | null | undefined,
  fallbackFirstName?: string | null,
): string | null {
  if (!result || result.status !== "queued") return null;
  const first = result.holderFirstName ?? (fallbackFirstName?.trim() || null);
  if (result.reason === "outside_hours") {
    const subject = first ? `${first} is` : "They are";
    return `${subject} off for now. I’ll tap them when their day starts.`;
  }
  return `I gave ${first ?? "them"} a gentle tap already today. I’ll try again tomorrow morning.`;
}
