import { zonedInstant } from "./calendar";
import { namesPersonExactly } from "./person-name";

/**
 * "Set up" plans: one prompt that creates a List (or Bucket), adds people with roles, tosses one
 * Thing to everyone and schedules a call. The model only extracts fields; this file decides what
 * is allowed. Nothing here runs anything: the client executes a plan only after Confirm.
 */

export type SetupRole = "collaborator" | "view_only";
export type SetupPerson = { id: string; name: string; connected: boolean };
export type SetupMember = { profileId: string; name: string; role: SetupRole };
export type SetupUnresolved = { mention: string; reason: "unknown" | "ambiguous" | "not_connected" };

export type SetupPlan = {
  target: "list" | "bucket";
  /** Empty until the user names it. */
  name: string;
  description: string | null;
  /** Lists only. "ask" until the user uploads a picture or skips. */
  cover: "ask" | "chosen" | "skip";
  members: SetupMember[];
  unresolved: SetupUnresolved[];
  /** Mentions the user chose to leave out; never re-asked. */
  leftOut: string[];
  /** Tossed to every member of a List; kept by the user in a Bucket. */
  thing: { title: string; description: string | null } | null;
  meeting: { title: string; startsAt: string; endsAt: string } | null;
  /** Plain-language limits shown in the preview. */
  notes: string[];
};

export type SetupQuestion =
  | { kind: "name"; text: string }
  | { kind: "people"; text: string }
  | { kind: "cover"; text: string }
  | { kind: "confirm"; text: string };

export type SetupContext = {
  people: SetupPerson[];
  /** Everything the user typed in this setup, joined. Mentions must appear here. */
  userText: string;
  timezone: string;
  now: number;
  previous: SetupPlan | null;
};

const ROLES: readonly SetupRole[] = ["collaborator", "view_only"];
const MEETING_CUE = /\b(call|meeting|meet|sync|catch[- ]?up|standup|stand-up|huddle)\b/i;
const MAX_MEMBERS = 24;
const DAY = 86_400_000;

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
};
const lower = (s: string) => s.trim().toLocaleLowerCase();

function resolveMention(mention: string, people: SetupPerson[]): SetupPerson[] {
  const m = lower(mention);
  const full = people.filter((p) => lower(p.name) === m);
  return full.length ? full : people.filter((p) => lower(p.name).split(/\s+/)[0] === m);
}

function resolveMembers(raw: unknown, ctx: SetupContext) {
  const members: SetupMember[] = [];
  const unresolved: SetupUnresolved[] = [];
  const left = new Set(ctx.previous?.leftOut.map(lower) ?? []);
  for (const item of Array.isArray(raw) ? raw.slice(0, MAX_MEMBERS) : []) {
    const r = (item ?? {}) as Record<string, unknown>;
    const mention = text(r.mention, 80)?.replace(/^@/, "");
    // A name the user never wrote is the model's invention: drop it rather than ask about it.
    if (!mention || left.has(lower(mention)) || !namesPersonExactly(ctx.userText, mention)) continue;
    const role: SetupRole = ROLES.includes(r.role as SetupRole) ? (r.role as SetupRole) : "collaborator";
    const found = resolveMention(mention, ctx.people);
    if (found.length !== 1) unresolved.push({ mention, reason: found.length ? "ambiguous" : "unknown" });
    else if (!found[0]!.connected) unresolved.push({ mention, reason: "not_connected" });
    else if (!members.some((x) => x.profileId === found[0]!.id))
      members.push({ profileId: found[0]!.id, name: found[0]!.name, role });
  }
  return { members, unresolved };
}

function parseMeeting(raw: unknown, ctx: SetupContext, fallbackTitle: string): SetupPlan["meeting"] {
  if (!raw || typeof raw !== "object" || !MEETING_CUE.test(ctx.userText)) return null;
  const r = raw as Record<string, unknown>;
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(String(r.start ?? ""));
  if (!m || Number(m[2]) > 23 || Number(m[3]) > 59) return null;
  const start = zonedInstant(m[1]!, Number(m[2]) * 60 + Number(m[3]), ctx.timezone);
  if (!Number.isFinite(start) || start <= ctx.now || start > ctx.now + 365 * DAY) return null;
  const minutes = Number(r.minutes);
  const length = Number.isInteger(minutes) && minutes >= 15 && minutes <= 240 ? minutes : 30;
  return {
    title: text(r.title, 120) ?? fallbackTitle,
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(start + length * 60_000).toISOString(),
  };
}

/** Turns untrusted model output into a plan the client may show and run. */
export function validateSetupPlan(raw: unknown, ctx: SetupContext): SetupPlan {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const prev = ctx.previous;
  const target = r.target === "bucket" || r.target === "list" ? r.target : (prev?.target ?? "list");
  const name = text(r.name, 120) ?? prev?.name ?? "";
  const rawThing = (r.thing && typeof r.thing === "object" ? r.thing : null) as Record<string, unknown> | null;
  const thingTitle = rawThing ? text(rawThing.title, 300) : null;
  const plan: SetupPlan = {
    target,
    name,
    description: text(r.description, 500),
    cover: target === "list" ? (prev?.cover ?? "ask") : "skip",
    members: [],
    unresolved: [],
    leftOut: prev?.leftOut ?? [],
    thing: thingTitle ? { title: thingTitle, description: text(rawThing!.description, 2000) } : null,
    meeting: null,
    notes: [],
  };
  if (target === "list") {
    Object.assign(plan, resolveMembers(r.members, ctx));
    plan.meeting = parseMeeting(r.meeting, ctx, name ? `${name} call` : "Call");
  } else {
    const dropped = (Array.isArray(r.members) && r.members.length > 0) || Boolean(r.meeting);
    if (dropped) plan.notes.push("Buckets are private: people, roles and calls only apply to Lists.");
  }
  return plan;
}

/**
 * The plan the browser sends back with a follow-up. It only seeds the next extraction: members are
 * re-resolved and every field is re-validated, so a tampered plan can change nothing on its own.
 */
export function sanitizePreviousPlan(raw: unknown): SetupPlan | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const iso = (v: unknown) => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null);
  const m = (r.meeting ?? null) as Record<string, unknown> | null;
  const startsAt = iso(m?.startsAt);
  const endsAt = iso(m?.endsAt);
  const t = (r.thing ?? null) as Record<string, unknown> | null;
  const thingTitle = text(t?.title, 300);
  return {
    target: r.target === "bucket" ? "bucket" : "list",
    name: text(r.name, 120) ?? "",
    description: text(r.description, 500),
    cover: r.cover === "chosen" || r.cover === "skip" ? r.cover : "ask",
    members: (Array.isArray(r.members) ? r.members.slice(0, MAX_MEMBERS) : []).flatMap((x) => {
      const o = (x ?? {}) as Record<string, unknown>;
      const name = text(o.name, 80);
      return name ? [{ profileId: "", name, role: o.role === "view_only" ? ("view_only" as const) : ("collaborator" as const) }] : [];
    }),
    unresolved: [],
    leftOut: (Array.isArray(r.leftOut) ? r.leftOut.slice(0, MAX_MEMBERS) : []).flatMap((x) => text(x, 80) ?? []),
    thing: thingTitle ? { title: thingTitle, description: text(t?.description, 2000) } : null,
    meeting: m && startsAt && endsAt ? { title: text(m.title, 120) ?? "Call", startsAt, endsAt } : null,
    notes: [],
  };
}

/** People the user removed are remembered so a later reply does not bring them back. */
export function leaveOutUnresolved(plan: SetupPlan): SetupPlan {
  return { ...plan, leftOut: [...plan.leftOut, ...plan.unresolved.map((u) => u.mention)], unresolved: [] };
}

const REASON: Record<SetupUnresolved["reason"], string> = {
  unknown: "not found",
  ambiguous: "more than one match",
  not_connected: "not connected in Team",
};

/** One question at a time, in a fixed order, so the same plan always asks the same thing. */
export function nextSetupQuestion(plan: SetupPlan): SetupQuestion {
  const kind = plan.target === "list" ? "List" : "Bucket";
  if (!plan.name) return { kind: "name", text: `What should the ${kind} be called?` };
  if (plan.unresolved.length)
    return {
      kind: "people",
      text: `I cannot add ${plan.unresolved.map((u) => `${u.mention} (${REASON[u.reason]})`).join(", ")}. Leave them out, or reply with the right name.`,
    };
  if (plan.target === "list" && plan.cover === "ask") return { kind: "cover", text: `Add a cover picture for “${plan.name}”?` };
  return { kind: "confirm", text: "Here is what I will do. Nothing happens until you confirm." };
}
