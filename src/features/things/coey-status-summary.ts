import { format } from "date-fns";
import { laneOf, type Thing } from "@/domain/thing";

export type StatusComment = {
  body: string;
  author: string;
  at: string;
  sending?: boolean;
  attachments?: unknown[];
};
export type StatusEvent = { event: string; at: string };
/**
 * `quip` is Coey's light one-line opener; `current`/`next` stay plain facts.
 * `mood` drives the card's colour intensity and `badge` is its short label
 * ("Past its date · 2h", "Due in 3h", "In progress").
 */
export type CoeyStatusSummary = {
  current: string;
  next: string;
  updatedAt?: string;
  quip?: string;
  mood?: CoeyMood;
  badge?: string;
};

export type CoeyMood =
  | "cancelled" | "sorted" | "blocked" | "snoozed" | "with_sender" | "waiting_for_catch"
  | "overdue" | "due_soon" | "in_progress" | "not_started";

// Kept short and kind: a smile, never a scolding.
const QUIPS: Record<CoeyMood, readonly string[]> = {
  cancelled: ["Called off. One less Thing, literally.", "Cancelled. No hard feelings."],
  sorted: ["Sorted. Take a bow.", "Done and dusted. I’ll stop hovering."],
  blocked: ["Stuck behind something. Let’s find who holds the key.", "Blocked. Walls move, eventually."],
  snoozed: ["Having a little nap. I’ll wake it on time.", "Snoozed. Even Things need rest."],
  with_sender: ["The ball is back in the sender’s court.", "Bounced back. Their serve now."],
  waiting_for_catch: ["Tossed, not caught yet. The ball is mid-air.", "Waiting for a catch. Good hands, please."],
  overdue: ["Past due. The clock noticed first.", "Past its date. Let’s not let it grow roots."],
  due_soon: ["Due soon. The clock is politely clearing its throat.", "Deadline’s close. No pressure, just a little pressure."],
  in_progress: ["Moving nicely. Keep the momentum.", "In motion. I like where this is going."],
  not_started: ["In hand, not in motion yet.", "Caught and warming up."],
};

/** Same Thing, same mood → same line, so the card never flickers between renders. */
function pickQuip(mood: CoeyMood, seed: string): string {
  const lines = QUIPS[mood];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return lines[Math.abs(hash) % lines.length]!;
}

const DUE_SOON_MS = 24 * 60 * 60 * 1000;

/** "45m", "3h", "2d": the shortest honest span for a badge. */
function span(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

const BADGES: Record<CoeyMood, string> = {
  cancelled: "Cancelled",
  sorted: "Sorted",
  blocked: "Blocked",
  snoozed: "Snoozed",
  with_sender: "With sender",
  waiting_for_catch: "Waiting for catch",
  overdue: "Past its date",
  due_soon: "Due soon",
  in_progress: "In progress",
  not_started: "Not started",
};

function badgeFor(mood: CoeyMood, thing: Thing, now: number): string {
  const due = thing.dueAt ? Date.parse(thing.dueAt) : NaN;
  if (mood === "overdue" && Number.isFinite(due)) return `Past its date · ${span(now - due)}`;
  if (mood === "due_soon" && Number.isFinite(due)) return `Due in ${span(due - now)}`;
  return BADGES[mood];
}

function quipMood(thing: Thing, now: number): CoeyMood {
  const state = thing.coey?.schedule?.state;
  if (thing.workStatus === "cancelled" || thing.cancelledAt) return "cancelled";
  if (thing.workStatus === "sorted" || state === "sorted") return "sorted";
  if (state === "blocked") return "blocked";
  if (state === "snoozed") return "snoozed";
  if (state === "with_sender") return "with_sender";
  if (thing.acknowledgement === "waiting_for_catch") return "waiting_for_catch";
  const due = thing.dueAt ? Date.parse(thing.dueAt) : NaN;
  // A date-only due is stored as the start of its day: due all that day, overdue once it ends.
  if (Number.isFinite(due) && (thing.dueHasTime ? due < now : due + 86_400_000 <= now)) return "overdue";
  if (Number.isFinite(due) && due - now <= DUE_SOON_MS) return "due_soon";
  return thing.workStatus === "under_progress" ? "in_progress" : "not_started";
}

const compact = (value: string, limit = 100) => {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text;
};
const time = (value: string | undefined) => (value ? Date.parse(value) || 0 : 0);

/** Read-only projection: never posts comments, changes counts, or invents events. */
export function summarizeThingStatus(
  thing: Thing,
  comments: readonly StatusComment[] = [],
  events: readonly StatusEvent[] = [],
  now: number = Date.now(),
): CoeyStatusSummary {
  const latestComment = comments
    .filter((c) => !c.sending)
    .reduce<StatusComment | undefined>(
      (latest, row) => (!latest || time(row.at) > time(latest.at) ? row : latest),
      undefined,
    );
  const latestEvent = events.reduce<StatusEvent | undefined>(
    (latest, row) => (!latest || time(row.at) > time(latest.at) ? row : latest),
    undefined,
  );
  const updatedAt = [thing.updatedAt, latestComment?.at, latestEvent?.at]
    .filter((at): at is string => time(at) > 0)
    .sort((a, b) => time(b) - time(a))[0];
  const mood = quipMood(thing, now);
  const quip = pickQuip(mood, thing.id ?? thing.title ?? "");
  const badge = badgeFor(mood, thing, now);
  const result = (current: string, next: string): CoeyStatusSummary => ({
    current,
    next,
    updatedAt,
    quip,
    mood,
    badge,
  });
  const name = compact(thing.assignee.name || "The assignee", 35);
  const schedule = thing.coey?.schedule;
  if (thing.workStatus === "cancelled" || thing.cancelledAt) {
    return result("This Thing is cancelled.", "No next action while it remains cancelled.");
  }
  if (thing.workStatus === "sorted" || schedule?.state === "sorted") {
    return result("This Thing is sorted.", "No further action unless it needs reopening.");
  }
  if (schedule?.state === "blocked") {
    return result(
      schedule.blockedOn?.note
        ? `Blocked: ${compact(schedule.blockedOn.note)}.`
        : "This Thing is blocked.",
      "Suggested next: resolve the blocker before continuing.",
    );
  }
  if (schedule?.state === "snoozed") {
    return result(
      "This Thing is snoozed.",
      "Suggested next: resume when the snooze ends, or wake it sooner.",
    );
  }
  if (schedule?.state === "with_sender") {
    return result(
      "This Thing is back with the sender.",
      "Suggested next: review the latest handoff before assigning it again.",
    );
  }
  if (thing.acknowledgement === "waiting_for_catch") {
    return result(
      `Waiting for ${name} to catch this.`,
      `Next: ${name} needs to accept the handoff.`,
    );
  }

  const pace = laneOf(thing);
  const lane = pace[0].toUpperCase() + pace.slice(1);
  const state =
    thing.workStatus === "under_progress"
      ? `In progress with ${name}`
      : `Caught by ${name}; work has not started`;
  const due =
    thing.dueAt && time(thing.dueAt) > 0
      ? ` · Due ${format(new Date(thing.dueAt), thing.dueHasTime ? "MMM d, h:mm a" : "MMM d")}`
      : "";
  const fileCount =
    thing.attachmentsUnavailable || thing.overviewStatsUnavailable
      ? undefined
      : thing.detailLevel === "detail" && thing.files
        ? thing.files.length
        : thing.attachmentCount;
  const files = fileCount ? ` · ${fileCount} ${fileCount === 1 ? "file" : "files"} attached` : "";
  let current = `${state} · ${lane}${due}${files}.`;
  // Event rows have no actor identity in this read model. Never attribute them to the assignee.
  const eventText: Record<string, string> = {
    file_added: "A file was added",
    attachment_added: "A file was added",
    file_removed: "A file was removed",
    attachment_removed: "A file was removed",
    due_changed: "The due date changed",
    due_date_changed: "The due date changed",
    reassigned: "The assignee changed",
    nudged: "A nudge was sent",
    pace_changed: "The pace changed",
    importance_changed: "The sender’s priority changed",
    work_status_changed: "The work status changed",
    description_updated: "The description changed",
  };
  // Do not present old history as the latest update after newer state changes.
  const latestAt = time(updatedAt);
  if (latestComment && time(latestComment.at) >= latestAt) {
    current = `${compact(latestComment.author, 30)} ${latestComment.attachments?.length ? "shared a file" : "commented"}. ${current}`;
  } else if (latestEvent && time(latestEvent.at) >= latestAt && eventText[latestEvent.event]) {
    current = `${eventText[latestEvent.event]}. ${current}`;
  }

  // Only a clearly labeled next action is treated as an agreed instruction.
  // General discussion is not interpreted as a new commitment.
  const explicitNext = latestComment?.body.match(
    /(?:^|\n)\s*(?:next(?: step)?|action(?: needed)?|todo)\s*:\s*([^\n]+)/i,
  )?.[1];
  if (explicitNext)
    return result(
      current,
      `${compact(latestComment!.author, 30)} requested: ${compact(explicitNext, 110)}`,
    );
  const descriptionNext =
    thing.description?.match(
      /(?:^|\n)\s*(?:next(?: step)?|action(?: needed)?|todo)\s*:\s*([^\n]+)/i,
    )?.[1] ?? thing.description?.match(/(?:^|\n)\s*[-*]\s*\[ \]\s*([^\n]+)/)?.[1];
  if (descriptionNext) return result(current, `Next: ${compact(descriptionNext, 110)}`);
  if (latestComment?.body.trim()) {
    return result(
      current,
      `Suggested next: review ${compact(latestComment.author, 30)}’s latest comment before continuing.`,
    );
  }
  const documentTask = /\b(docs?|documents?|files?)\b/i.test(thing.title);
  const hasCommentFiles = comments.some((c) => !c.sending && Boolean(c.attachments?.length));
  if (documentTask && (fileCount !== undefined || hasCommentFiles)) {
    return result(
      current,
      fileCount === 0 && !hasCommentFiles
        ? "Suggested next: attach the required documents."
        : "Suggested next: confirm all required documents are included.",
    );
  }
  return result(
    current,
    thing.workStatus === "not_started"
      ? "Suggested next: start the work or agree on a start time."
      : "Next step isn’t recorded yet. Add it in a comment.",
  );
}
