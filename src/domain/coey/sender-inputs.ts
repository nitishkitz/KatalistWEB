import type { Thing } from "../thing";
import { isActiveThing, laneOf } from "../thing";

/**
 * Inputs for three composer checks that need what the sender can already see in their own Court
 * (the Things they sent that other people hold): S1 holder load, V4.5 duplicates, S2 urgency
 * inflation. They are pure so the web composer and its tests share them. Nothing here reads
 * another person's own Court: every Thing counted is one the sender sent.
 */

/** S2 needs a few sends before a share means anything, so one urgent send is not "most". */
export const MIN_SENDS_FOR_URGENCY_SHARE = 3;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** The profile that holds [t] now: the schedule's holder, else the assignee. */
function holderOf(t: Thing): string | undefined {
  return t.coey?.schedule.holderProfileId ?? t.assignee.profileId ?? undefined;
}

/** Whether the viewer [me] (a profile id) sent [t] to someone else. */
function sentBy(t: Thing, me: string): boolean {
  const holder = holderOf(t);
  if (!holder || holder === me) return false;
  if (t.coey) return t.coey.schedule.senderProfileId === me;
  return t.owner.profileId === me;
}

/** The Things [me] sent that someone else holds and that are still open. */
export function openSentThings(things: Thing[], me: string): Thing[] {
  return things.filter((t) => isActiveThing(t) && sentBy(t, me));
}

/**
 * S1 (V4.4): per holder, how many of the Things [me] sent them are in their Now lane.
 * Keyed by holder profile id. [assigneeId], when given, keeps only that holder.
 */
export function holderNowCounts(things: Thing[], me: string, assigneeId: string | null = null): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of openSentThings(things, me)) {
    const holder = holderOf(t)!;
    if (assigneeId && holder !== assigneeId) continue;
    if (laneOf(t) === "now") out[holder] = (out[holder] ?? 0) + 1;
  }
  return out;
}

/**
 * V4.5: per holder, the open Things [me] already sent them (id and title), for the duplicate check.
 * The rule normalises and matches the titles itself. [assigneeId], when given, keeps only that holder.
 */
export function openTitlesByHolder(
  things: Thing[],
  me: string,
  assigneeId: string | null = null,
): Record<string, Array<{ thingId: string; title: string }>> {
  const out: Record<string, Array<{ thingId: string; title: string }>> = {};
  for (const t of openSentThings(things, me)) {
    const holder = holderOf(t)!;
    if (assigneeId && holder !== assigneeId) continue;
    (out[holder] ??= []).push({ thingId: t.id, title: t.title });
  }
  return out;
}

/**
 * S2: the share of the Things [me] sent in the last 7 days that were marked urgent (the sender's
 * pace is urgent, or the owner importance is now). 0 until there are
 * {@link MIN_SENDS_FOR_URGENCY_SHARE} sends in the window. Only Things with a creation time count.
 */
export function senderUrgentShare(things: Thing[], me: string, now: Date): number {
  const since = now.getTime() - WEEK_MS;
  const recent = things.filter((t) => {
    if (!sentBy(t, me) || !t.createdAt) return false;
    const at = Date.parse(t.createdAt);
    return Number.isFinite(at) && at >= since && at <= now.getTime();
  });
  if (recent.length < MIN_SENDS_FOR_URGENCY_SHARE) return 0;
  const urgent = recent.filter((t) => (t.coey ? t.coey.schedule.pace === "urgent" : false) || t.ownerImportance === "now");
  return urgent.length / recent.length;
}

/** The three inputs together, as `ValidationContext` fields. */
export function senderInputs(things: Thing[], me: string, now: Date) {
  return {
    holderNowCounts: holderNowCounts(things, me),
    openTitlesByHolder: openTitlesByHolder(things, me),
    senderUrgentShare: senderUrgentShare(things, me, now),
  };
}
