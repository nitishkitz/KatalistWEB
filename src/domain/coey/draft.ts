import { reversedDateRange } from "./date-range";
import { titleFor } from "./task-title";
/**
 * Turns a validated interpretation into placed, validated drafts. Shared by
 * the composer preview and the server commit, so both reach the same answer.
 *
 * Grounding: every name and time phrase the model returns must appear in the
 * text the user typed; anything else is discarded. People resolve only
 * against the authorized candidate list — the model never names an account.
 */
import { addDays, localParts, nextWorkingDay, zonedInstant, type HolderCalendar, type Mode } from "./calendar";
import type { ActivityType, ComposerSelections, Interpretation, InterpretedThing, TimeExpr } from "./contract";
import type { Anchor, CourtDecision, DraftThing, LaneDecision, ResolvedParticipant } from "./model";
import { placeCourt, placeLane } from "./placement";
import { resolveTimeExpr, typedDays, weekdayDateConflict, weekdayMismatch, type ResolvedTime, type TypedDay } from "./time";
import { chooseResponse, runChecks, type Response, type TimeIssue, type ValidationContext } from "./validation";

export type Candidate = {
  profileId: string;
  actorId: string;
  name: string;
  avatarUrl?: string | null;
  /** Accepted mutual connection: only these can receive Things. */
  connected: boolean;
};

export type Viewer = { profileId: string; actorId: string; name: string };

const LANE_TO_PACE = { now: "urgent", next: "normal", later: "chill" } as const;

const SELF_WORDS = new Set(["me", "myself", "i", "mujhe", "main", "khud", "self"]);

function fold(s: string): string {
  return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/^@/, "").replace(/[._]+/g, " ").trim();
}

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 1; j <= b.length; j++) dp[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i]![j] = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length]![b.length]!;
}

/** True when `phrase` occurs in `text` (case/diacritic-insensitive, @ optional). */
export function grounded(text: string, phrase: string): boolean {
  const t = fold(text).replace(/\s+/g, " ");
  const p = fold(phrase).replace(/\s+/g, " ");
  return p.length > 0 && t.includes(p);
}

const YESTERDAY = /^(?:on\s+)?(?:yesterday|yesturday|yesterdy|ystrday|yday|yest)$/i;

/** Clock times that cannot exist: "25 o'clock", "26:00", "10:75", "14 pm". */
const IMPOSSIBLE_CLOCK = /\b(?:(?:2[5-9]|[3-9]\d)\s*(?:o['’]?\s?clock|baje|hrs|hours)|(?:2[4-9]|[3-9]\d):\d{2}|\d{1,2}:[6-9]\d|(?:1[3-9]|2\d)\s*(?:am|pm|a\.m\.|p\.m\.))(?![\p{L}\p{N}])/iu;

type Token = { norm: string; start: number; end: number };

/** Words with their positions in the original text. Apostrophes are dropped ("today's" = "todays"). */
function tokens(s: string): Token[] {
  const out: Token[] = [];
  for (const m of s.matchAll(/[\p{L}\p{N}\p{M}'’]+/gu)) {
    const norm = fold(m[0]).replace(/['’]/g, "");
    if (norm) out.push({ norm, start: m.index!, end: m.index! + m[0].length });
  }
  return out;
}

/** Shorthand people type for time words; the model often returns the long form. */
const SHORTHAND: Record<string, string> = {
  tmrw: "tomorrow", tmr: "tomorrow", tmw: "tomorrow", tmrow: "tomorrow", tomo: "tomorrow", "2moro": "tomorrow", "2morrow": "tomorrow",
  tdy: "today", "2day": "today", tonite: "tonight", "2nite": "tonight", nite: "night", mrng: "morning", eve: "evening",
  mon: "monday", tue: "tuesday", tues: "tuesday", wed: "wednesday", thu: "thursday", thurs: "thursday", fri: "friday", sat: "saturday", sun: "sunday",
};

function tokenMatches(typed: string, said: string): boolean {
  if (typed === said || SHORTHAND[typed] === said || SHORTHAND[said] === typed) return true;
  // Numbers must match exactly ("14th" is never "15th"); only an ordinal suffix may differ.
  if (/\d/.test(typed) || /\d/.test(said)) return typed.replace(/(st|nd|rd|th)$/, "") === said.replace(/(st|nd|rd|th)$/, "");
  const shorter = Math.min(typed.length, said.length);
  if (shorter < 4) return false;
  return editDistance(typed, said) <= (shorter >= 7 ? 2 : 1);
}

/**
 * Finds a time phrase the model returned in the text the user typed, allowing for the
 * model having tidied it ("tommorow" → "tomorrow", "todays" → "today's"). Returns the
 * words exactly as typed, or null when the phrase is not in the text at all.
 */
export function groundedSpan(text: string, phrase: string): string | null {
  const r = groundedRange(text, phrase);
  return r ? text.slice(r[0], r[1]) : null;
}

function groundedRange(text: string, phrase: string): [number, number] | null {
  const t = tokens(text);
  const p = tokens(phrase);
  if (!p.length || p.length > t.length) return null;
  // Exact words first, so a tolerant match never picks a different place in the text.
  for (const tolerant of [false, true]) {
    for (let i = 0; i + p.length <= t.length; i++) {
      let ok = true;
      for (let j = 0; j < p.length && ok; j++) ok = tolerant ? tokenMatches(t[i + j]!.norm, p[j]!.norm) : t[i + j]!.norm === p[j]!.norm;
      if (ok) return [t[i]!.start, t[i + p.length - 1]!.end];
    }
  }
  return null;
}

const asExpr = (d: TypedDay): TimeExpr => ({ phrase: d.phrase, day: d.day, time: null, boundary: null, offset_days: null, said_weekday: null }) as TimeExpr;

/**
 * Backs up the model on lines with an action day and an event day ("book todays movie
 * tickets tommorow"). The model sometimes returns one of the two, merges them, or puts the
 * event day in the action slot; the typed words decide. A slot the model filled with a single
 * day word is kept as it is.
 */
export function fillTimeSlots(text: string, action: TimeExpr | null, event: TimeExpr | null): { action: TimeExpr | null; event: TimeExpr | null } {
  const days = typedDays(text);
  if (!days.length || days.length > 2) return { action, event };
  const covers = (expr: TimeExpr | null): TypedDay[] => {
    const r = expr ? groundedRange(text, expr.phrase) : null;
    return r ? days.filter((d) => d.start < r[1] && d.start + d.phrase.length > r[0]) : [];
  };
  // A slot that spans both day words ("today for tommorow") says nothing about either.
  if (covers(action).length > 1) action = null;
  if (covers(event).length > 1) event = null;
  const ev = days.filter((d) => d.event);
  const plain = days.filter((d) => !d.event);
  if (days.length === 2 && ev.length === 1 && plain.length === 1) {
    const [e, a] = [ev[0]!, plain[0]!];
    if (covers(action)[0] === e && !event) return { action: asExpr(a), event: action };
    // "book tickets tomorrow for todays show" read with tomorrow as the event: the typed "for" wins.
    if (e.strong && covers(event)[0] === a && (!action || covers(action)[0] === e)) return { action: event, event: asExpr(e) };
    if (!event && (!action || covers(action)[0] === a)) event = asExpr(e);
    if (!action && (!event || covers(event)[0] === e)) action = asExpr(a);
    return { action, event };
  }
  // "book tomorrow's movie tickets": the one day word names the event.
  if (days.length === 1 && days[0]!.strong && !event && action && covers(action)[0] === ev[0]) return { action: null, event: action };
  return { action, event };
}

/**
 * Resolve one typed name to a person. Exact first/full-name matches resolve;
 * near spellings and duplicates are never auto-selected — the user confirms.
 */
export function resolveMention(
  mention: string,
  role: ResolvedParticipant["role"],
  candidates: Candidate[],
  viewer: Viewer,
  selections: ComposerSelections,
): ResolvedParticipant {
  const key = fold(mention);
  const chosen = selections.people?.[key];
  // A bare first name is "me" only when no other visible person shares it; otherwise ask (V1.2).
  const sharesFirstName = candidates.some((c) => c.profileId !== viewer.profileId && fold(c.name).split(" ")[0] === key);
  if (chosen === "self" || chosen === viewer.profileId || SELF_WORDS.has(key) || key === fold(viewer.name) || (!sharesFirstName && key === fold(viewer.name).split(" ")[0])) {
    return { mention, role, status: "self", profileId: viewer.profileId, actorId: viewer.actorId, name: viewer.name };
  }
  if (chosen === "keep") return { mention, role: "mentioned", status: "resolved", name: mention };
  const others = candidates.filter((c) => c.profileId !== viewer.profileId);
  const asParticipant = (c: Candidate, status: ResolvedParticipant["status"]): ResolvedParticipant => ({
    mention, role, status, profileId: c.profileId, actorId: c.actorId, name: c.name,
  });
  if (chosen) {
    const c = others.find((x) => x.profileId === chosen);
    if (c) return asParticipant(c, c.connected ? "resolved" : "not_connected");
  }
  if (sharesFirstName && key === fold(viewer.name).split(" ")[0]) {
    // "Ravi" when I am Ravi Rao and I know Ravi Kumar: ask, offering me too.
    const same = others.filter((c) => fold(c.name).split(" ")[0] === key);
    return { mention, role, status: "ambiguous", candidates: [
      { profileId: viewer.profileId, actorId: viewer.actorId, name: `${viewer.name} (you)` },
      ...same.map(({ profileId, actorId, name, avatarUrl }) => ({ profileId, actorId, name, avatarUrl })),
    ] };
  }
  const full = others.filter((c) => fold(c.name) === key);
  const first = others.filter((c) => fold(c.name).split(" ")[0] === key);
  const exact = full.length ? full : first;
  if (exact.length === 1) return asParticipant(exact[0]!, exact[0]!.connected ? "resolved" : "not_connected");
  const toCandidates = (list: Candidate[]) => list.map(({ profileId, actorId, name, avatarUrl }) => ({ profileId, actorId, name, avatarUrl }));
  if (exact.length > 1) return { mention, role, status: "ambiguous", candidates: toCandidates(exact) };
  const near = others.filter((c) => {
    const f = fold(c.name).split(" ")[0]!;
    return key.length >= 3 && (f.startsWith(key) || (key.length >= 4 && editDistance(key, f) <= 1));
  });
  if (near.length) return { mention, role, status: "ambiguous", candidates: toCandidates(near) };
  return { mention, role, status: "unknown" };
}

/** Activity priors (§4.5): window → ghost time and natural mode. */
const PRIORS: Partial<Record<ActivityType, { minutes: number | "workday_morning"; mode: Mode | null; weekdaysOnly?: boolean; label: string }>> = {
  "meal.breakfast": { minutes: 9 * 60, mode: "home", label: "9 AM" },
  "meal.lunch": { minutes: 13 * 60 + 30, mode: null, label: "1:30 PM" },
  "meal.chai_snacks": { minutes: 16 * 60 + 30, mode: null, label: "4:30 PM" },
  "meal.dinner": { minutes: 21 * 60, mode: "home", label: "9 PM" },
  "entertainment.movie": { minutes: 21 * 60, mode: "home", label: "9 PM show" },
  "fitness.gym_walk": { minutes: 6 * 60 + 30, mode: "home", label: "6:30 AM" },
  "errand.bank_govt": { minutes: 11 * 60, mode: null, weekdaysOnly: true, label: "11 AM" },
  "work.call_client_dealer": { minutes: 11 * 60, mode: "work", label: "11 AM" },
  "work.review_report": { minutes: "workday_morning", mode: "work", label: "next work morning" },
};

function inferredAnchor(activity: ActivityType | null, now: number, cal: HolderCalendar, accepted: boolean): Anchor | null {
  const prior = activity ? PRIORS[activity] : undefined;
  if (!prior) return null;
  const today = localParts(now, cal.timezone).date;
  let date = today;
  let minutes: number;
  if (prior.minutes === "workday_morning") {
    date = nextWorkingDay(addDays(today, 1), cal);
    minutes = cal.workStart;
  } else {
    minutes = prior.minutes;
    if (zonedInstant(today, minutes, cal.timezone) <= now) date = addDays(today, 1);
    if (prior.weekdaysOnly) date = nextWorkingDay(date, cal);
  }
  return { at: zonedInstant(date, minutes, cal.timezone), date, precision: "time", source: "inferred", accepted, phrase: prior.label };
}

function anchorFrom(r: ResolvedTime): Anchor | null {
  return r.ok ? { at: r.at, date: r.date, precision: r.precision, source: "typed", accepted: true, phrase: r.phrase } : null;
}

export type PlannedThing = {
  draft: DraftThing;
  court: CourtDecision;
  lane: LaneDecision;
};

export type DraftPlan = {
  /** One entry per Thing that will be created (after split/keep-as-one decisions). */
  things: PlannedThing[];
  /** The decision for the input as a whole (answer, note, split offer, or the single Thing's court). */
  court: CourtDecision;
  response: Response;
  timeIssues: TimeIssue[];
  question: InterpretedThing["question"] | null;
};

export type BuildInput = {
  text: string;
  mode: Mode;
  interpretation: Interpretation;
  selections: ComposerSelections;
  candidates: Candidate[];
  viewer: Viewer;
  now: number;
  /** The sender's calendar. Holder calendars refine lanes on the server. */
  cal: HolderCalendar;
  holderCals?: Record<string, HolderCalendar>;
  validation?: Omit<ValidationContext, "now" | "senderCal">;
  /** Known List and Bucket names, so "#Home Reno Tasks" leaves the title whole. */
  tags?: string[];
};

function buildOne(thing: InterpretedThing, input: BuildInput, timeIssues: TimeIssue[], index: number) {
  const { text, selections, now, cal } = input;
  const kind = selections.kindOverride ?? thing.kind;
  // A Thing lands in the mode the user tossed it from (Work or Home). The model's or a
  // prior's guess never moves it to the other Court, where it would seem to vanish.
  const mode: Mode = input.mode;
  const participants = thing.participants
    .filter((p) => grounded(text, p.mention))
    .map((p) => resolveMention(p.mention, p.role, input.candidates, input.viewer, selections));
  // Owner chosen for shared ownership (C7): that person becomes the one doer, the rest are mentioned.
  if (selections.owner) {
    for (const p of participants) {
      if (p.role === "doer" && p.profileId !== selections.owner) p.role = "mentioned";
    }
  }
  const holderCal = (() => {
    const holder = participants.find((p) => p.role === "doer" && p.status === "resolved" && p.profileId);
    return (holder?.profileId && input.holderCals?.[holder.profileId]) || cal;
  })();

  const resolveSlot = (expr: TimeExpr | null, slot: "action" | "event"): { anchor: Anchor | null; resolved: ResolvedTime | null } => {
    const span = expr ? groundedSpan(text, expr.phrase) : null;
    if (!expr || !span) return { anchor: null, resolved: null };
    if (IMPOSSIBLE_CLOCK.test(span)) {
      timeIssues.push({ key: `${index}:${slot}`, phrase: span, reason: "malformed" });
      return { anchor: null, resolved: null };
    }
    const reversed = reversedDateRange(text);
    if (reversed && reversed.phrase.toLowerCase().replace(/\s+/g, "").includes(span.toLowerCase().replace(/\s+/g, ""))) return { anchor: null, resolved: null };
    const key = `${index}:${slot}`;
    // The model has no day for "yesterday"; read it so Coey says it has passed instead of dropping it.
    // The typed word wins even when the model labelled it "today" (seen on device, 8 Dec).
    const day = YESTERDAY.test(span) ? "yesterday" : expr.day;
    // The anchor keeps the words as typed, so the composer highlights what the user wrote.
    const resolved = resolveTimeExpr({ ...expr, day, phrase: span }, now, holderCal, mode, selections.dayChoices?.[key]);
    if (!resolved.ok) timeIssues.push({ key, phrase: resolved.phrase, reason: resolved.reason });
    return { anchor: anchorFrom(resolved), resolved };
  };
  // Single-Thing lines only: in a split the day words may belong to the other Things.
  const slots = input.interpretation.things.length === 1 || selections.split === "one"
    ? fillTimeSlots(text, thing.action_time, thing.event_time)
    : { action: thing.action_time, event: thing.event_time };
  const action = selections.manualAction
    ? { anchor: { at: selections.manualAction.at, date: selections.manualAction.date, precision: selections.manualAction.precision, source: "typed" as const, accepted: true, phrase: selections.manualAction.label }, resolved: null }
    : resolveSlot(slots.action, "action");
  // A manual pick answers any question about the typed action time.
  if (selections.manualAction) for (let i = timeIssues.length - 1; i >= 0; i--) if (timeIssues[i]!.key === `${index}:action`) timeIssues.splice(i, 1);
  const event = resolveSlot(slots.event, "event");
  // V1.5 straight from the text when the model left the impossible time out entirely.
  const badClock = IMPOSSIBLE_CLOCK.exec(text);
  if (badClock && !timeIssues.some((i) => i.key.startsWith(`${index}:`) && i.reason === "malformed")) {
    timeIssues.push({ key: `${index}:action`, phrase: badClock[0], reason: "malformed" });
  }
  const hasTypedTime = Boolean(action.anchor || event.anchor || badClock);
  const inferredTime = hasTypedTime || reversedDateRange(text) ? null : inferredAnchor(thing.activity_type, now, holderCal, Boolean(selections.acceptInferred));

  const draft: DraftThing = {
    kind,
    action: thing.action.trim() || text.trim(),
    textRaw: text,
    ...(input.tags?.length ? { tags: input.tags } : {}),
    captureScope: input.interpretation.things.length > 1 && selections.split !== "one" ? "split" : "single",
    mode,
    participants,
    shape: thing.assign_shape,
    addressesGroup: thing.addresses_group,
    pace: thing.pace,
    pacePhrase: (thing.pace_phrase && groundedSpan(text, thing.pace_phrase)) || null,
    actionTime: action.anchor,
    eventTime: event.anchor,
    inferredTime,
    activityType: thing.activity_type,
    recurrence: thing.recurrence && groundedSpan(text, thing.recurrence.phrase)
      ? { freq: thing.recurrence.freq, weekdays: thing.recurrence.weekdays, monthDay: thing.recurrence.month_day, phrase: groundedSpan(text, thing.recurrence.phrase)! }
      : null,
    waitsOn: thing.waits_on,
    toneHarsh: thing.tone_harsh,
    confidence: thing.confidence,
  };
  if (draft.kind !== "question" && draft.captureScope === "single") draft.action = titleFor(draft);
  // A model-reported pace with no grounded words is not the sender's word (L1/L2 need their word).
  if (draft.pace && !draft.pacePhrase) draft.pace = null;
  // D4: the lane chip edits the sender's pace, an explicit stored decision.
  if (selections.lane) {
    draft.pace = LANE_TO_PACE[selections.lane];
    draft.pacePhrase = null;
  }
  // V2.7 / V2.5 from the typed words, so a model that "fixes" the date cannot hide the clash.
  const conflict = weekdayDateConflict(text, localParts(now, holderCal.timezone).date);
  const conflictKey = event.anchor && !action.anchor ? `${index}:event` : `${index}:action`;
  const modelMismatch = slots.action && action.resolved && weekdayMismatch(slots.action, action.resolved)
    ? { key: `${index}:action`, said: slots.action.said_weekday!, date: action.resolved.ok ? action.resolved.date : "", alt: null as string | null }
    : null;
  const mismatch = modelMismatch ?? (conflict?.check === "V2.7" ? { key: conflictKey, said: conflict.said, date: conflict.date, alt: conflict.alt } : null);
  const recurrenceConflict = conflict?.check === "V2.5" ? { said: conflict.said, date: conflict.date, phrase: conflict.phrase } : null;
  return { draft, holderCal, mismatch, recurrenceConflict };
}

/** Build the full plan for one draft revision. Pure; same result on client and server. */
/**
 * "renew insurance next week, it expires tomorrow": the tail only states the first Thing's
 * deadline, so it is one Thing with an event day, not a split offer.
 */
export function deadlineTail(text: string): boolean {
  const parts = text.split(/[,;]|\s+-\s+/);
  if (parts.length < 2) return false;
  const tail = parts[parts.length - 1]!.trim().toLowerCase();
  return /^(it|this|that|which|the\s+(deadline|due date|last date|expiry)|deadline|due date|last date|expiry)\b[^.]{0,40}\b(expires?|expiring|is|ends?|closes?|due)\b/.test(tail)
    && typedDays(tail).length === 1;
}

export function buildDraftPlan(input: BuildInput): DraftPlan {
  if (input.interpretation.things.length === 2 && !input.selections.split && deadlineTail(input.text)) {
    const [first, second] = input.interpretation.things as [InterpretedThing, InterpretedThing];
    input = { ...input, interpretation: { ...input.interpretation, things: [{
      ...first,
      participants: [...first.participants, ...second.participants],
      action_time: first.action_time ?? second.action_time,
      event_time: first.event_time ?? second.event_time ?? second.action_time,
    }] } };
  }
  const timeIssues: TimeIssue[] = [];
  const split = input.selections.split;
  const source = input.interpretation.things.length > 1 && split === "one"
    ? [mergeThings(input.interpretation.things)]
    : input.interpretation.things;
  const built = source.map((t, i) => buildOne(t, input, timeIssues, i));
  const drafts = built.map((b) => b.draft);

  // Before the user answers a split offer, the input as a whole is the offer.
  let wholeCourt = drafts.length > 1 && split !== "split" ? placeCourt(drafts) : placeCourt(drafts.slice(0, 1));
  // V0.5: no clear meaning. Saved exactly as typed, privately; nobody is notified.
  const unclear = input.interpretation.gibberish && !input.selections.kindOverride;
  if (unclear) wholeCourt = { kind: "inbox", reason: "unresolved_capture", rule: "C10" };
  const things: PlannedThing[] = (drafts.length > 1 && split === "split" ? built : built.slice(0, 1)).map((b) => {
    const court = unclear ? wholeCourt : placeCourt([b.draft]);
    return { draft: b.draft, court, lane: placeLane(b.draft, court, b.holderCal, input.now, paceResolutionOf(input.selections)) };
  });

  const first = things[0];
  const paceConflict = Boolean(first && first.lane.ask === "pace_conflict" && !paceResolutionOf(input.selections));
  const ctx: ValidationContext = { now: input.now, senderCal: input.cal, ...input.validation, dismissedForDraft: input.selections.dismissed };
  const checks = wholeCourt.kind === "answer"
    ? []
    : runChecks(drafts.length > 1 && split !== "split" ? drafts : drafts.slice(0, 1), timeIssues, ctx, {
        forwarded: input.interpretation.forwarded && drafts.length > 1 && !split,
        gibberish: input.interpretation.gibberish,
        weekdayMismatch: built[0]?.mismatch ?? null,
        recurrenceConflict: built[0]?.recurrenceConflict ?? null,
        paceConflict,
      });
  if (wholeCourt.kind === "ask_owner") {
    const holders = wholeCourt.holders;
    checks.unshift({
      id: "C7",
      level: 3,
      severity: "ambiguous",
      message: "Who holds the pen on this one?",
      detail: "One owner keeps it moving. The others can stay in the loop.",
      fixes: holders.filter((h) => h.profileId).map((h) => ({ id: `owner:${h.profileId}`, label: h.name ?? h.mention, fix: { type: "set_owner", profileId: h.profileId!, name: h.name ?? h.mention } })),
    });
  }
  // Split already handled by the C0c offer check (V0.1); a resolved split clears it.
  const filtered = split ? checks.filter((c) => c.id !== "V0.1" && c.id !== "V0.4") : checks;
  return {
    things,
    court: wholeCourt,
    response: chooseResponse(filtered, drafts, ctx),
    timeIssues,
    question: wholeCourt.kind === "answer" ? input.interpretation.things[0]?.question ?? null : null,
  };
}

function mergeThings(things: InterpretedThing[]): InterpretedThing {
  const first = things[0]!;
  return {
    ...first,
    action: things.map((t) => t.action).join("; "),
    participants: things.flatMap((t) => t.participants),
    // "Keep as one": a time read into another part still belongs to the one Thing.
    action_time: first.action_time ?? things.find((t) => t.action_time)?.action_time ?? null,
    event_time: first.event_time ?? things.find((t) => t.event_time)?.event_time ?? null,
    assign_shape: "single",
  };
}

/** A lane chosen on the chip is the sender's decision; it settles any L10 question. */
export function paceResolutionOf(selections: ComposerSelections): "pace" | "anchor" | null {
  return selections.paceConflict ?? (selections.lane ? "pace" : null);
}

/** Whether the plan can be committed now (the send button is never disabled; this picks the path). */
export function commitPath(plan: DraftPlan): "answer" | "commit" | "resolve_first" {
  if (plan.court.kind === "answer") return "answer";
  if (plan.response.interrupt && plan.response.interrupt.level >= 3) return "resolve_first";
  return "commit";
}
