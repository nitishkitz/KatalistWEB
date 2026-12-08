// Spec sweep of the Coey reading path: every check in the Scheduling Model spec that is decided from the
// typed line, plus variants (misspellings, possessives, Hinglish, conflicting times). Each case runs the real
// interpreter (Sarvam) and the real draft planner, then compares the warning raised and the dates resolved.
// Usage: node --experimental-strip-types --experimental-loader ./scripts/alias-loader.mjs scripts/coey-spec-sweep.mjs [filter]
// Needs SARVAM_API_KEY. Synthetic people only; no Katalist data is sent.
import { interpretLine } from "../server/lib/coey/interpret.ts";
import { buildDraftPlan } from "../src/domain/coey/draft.ts";
import { defaultCalendar, zonedInstant } from "../src/domain/coey/calendar.ts";
import { writeFileSync, mkdirSync } from "node:fs";

const TZ = "Asia/Kolkata";
// Tuesday 13 Oct 2026, 14:30 IST. Tomorrow = 10-14 (Wed), day after = 10-15, Friday = 10-16, Sunday = 10-18.
const now = zonedInstant("2026-10-13", 14 * 60 + 30, TZ);
const cal = defaultCalendar(TZ);
const viewer = { profileId: "me", actorId: "a-me", name: "Deva Rao" };
const all = [
  { profileId: "ravi", actorId: "a-ravi", name: "Ravi Kumar", connected: true },
  { profileId: "ravi2", actorId: "a-ravi2", name: "Ravi Teja", connected: true },
  { profileId: "priya", actorId: "a-priya", name: "Priya Shah", connected: true },
  { profileId: "suresh", actorId: "a-suresh", name: "Suresh Babu", connected: true },
];
const one = all.filter((c) => c.profileId !== "ravi2");

// [group, text, expected, people]. expected: { check, noCheck, court, lane, action, event }.
// check: an id prefix that must appear (interrupt, chip or hint). noCheck: a prefix that must NOT appear.
// action / event: the resolved date (YYYY-MM-DD); "none" means that slot must be empty.
const CASES = [
  // Action after event (V2.1), including the 8 Dec report.
  ["V2.1", "Book movie ticket day after tomorrow for today", { check: "V2.1" }],
  ["V2.1", "book todays movie tickets tommorow", { check: "V2.1" }],
  ["V2.1", "book today's movie tickets tomorrow", { check: "V2.1" }],
  ["V2.1", "book tickets tomorrow for todays show", { check: "V2.1" }],
  ["V2.1", "renew insurance next week, it expires tomorrow", { check: "V2.1" }],
  ["V2.1", "submit the form on friday, the deadline is thursday", { check: "V2.1" }],
  ["V2.1", "send the deck on saturday before friday's review", { check: "V2.1" }],
  ["V2.1 ok", "book movie tickets for tomorrow", { noCheck: "V2.1", event: "2026-10-14" }],
  ["V2.1 ok", "book tomorrow's movie tickets", { noCheck: "V2.1", event: "2026-10-14" }],
  ["V2.1 ok", "book movie tickets today for tommorow", { noCheck: "V2.1", action: "2026-10-13", event: "2026-10-14" }],
  ["V2.1 ok", "Send the deck before Friday's review", { noCheck: "V2.1", event: "2026-10-16" }],
  // Misspelled time words must still resolve (never silently dropped).
  ["typo", "call CA tommorow", { action: "2026-10-14" }],
  ["typo", "call CA tomorow 5pm", { action: "2026-10-14" }],
  ["typo", "send the report tmrw", { action: "2026-10-14" }],
  ["typo", "submit the file day after tommorow", { action: "2026-10-15" }],
  ["typo", "pay rent on fridy", { action: "2026-10-16" }],
  ["typo", "meet the CA on wensday", { action: "2026-10-14" }],
  ["typo", "call mom tonite", { action: "2026-10-13" }],
  ["typo", "send invoice by tommorrow eod", { action: "2026-10-14" }],
  // Words that contain a time word are not themselves a time.
  ["possessive", "review todays sales numbers", { noCheck: "V2.1" }],
  ["possessive", "check yesterday's dispatch report", { noCheck: "V2.1" }],
  ["possessive", "plan next week's dealer visits", { noCheck: "V2.1" }],
  ["possessive", "print the Monday-meeting notes", { noCheck: "V2.1" }],
  // Hinglish and Telugu time words.
  ["hinglish", "kal subah 10 baje bank jaana hai", { action: "2026-10-14" }],
  ["hinglish", "parso tak report bhejna", { action: "2026-10-15" }],
  ["hinglish", "aaj shaam CA ko call karna", { action: "2026-10-13" }],
  ["hinglish", "repu dealer ki call cheyali", { action: "2026-10-14" }],
  // V1.4: an ambiguous time resolves to the future and shows the date.
  ["V1.4", "Send the scheme note next Friday", { action: "2026-10-23" }],
  ["V1.4", "Call the dealer on Friday", { action: "2026-10-16" }],
  // V1.5: malformed values.
  ["V1.5", "pay the GST on 31st Feb", { check: "V1.5" }],
  ["V1.5", "call the CA at 25 o'clock", { check: "V1.5" }],
  // V2.2 pace vs anchor; V2.4 personal + other doer; V2.5 recurrence vs date; V2.7 date vs weekday.
  ["V2.2", "Urgent, Kharif scheme deck by November 30", { check: "V2.2" }],
  ["V2.2", "urgent send the audit file in 3 weeks", { check: "V2.2" }],
  ["V2.4", "My breakfast @Ravi", { check: "V2.4" }, one],
  ["V2.5", "Every Monday on the 14th send the invoice", { check: "V2.5" }],
  ["V2.7", "Meet the dealer on Friday 14th", { check: "V2.7" }],
  ["V2.7", "Review on Wednesday 16th", { check: "V2.7" }],
  // V3.1 activity vs time (spec: Breakfast at 22:00).
  ["V3.1", "Breakfast at 22:00", { check: "V3.1" }],
  ["V3.1", "lunch with the team at 3 am", { check: "V3.1" }],
  // V4.1 time already passed; V4.2 closures and holidays.
  ["V4.1", "Call the bank at 9 AM today", { check: "V4.1" }],
  ["V4.1", "aaj subah 9 baje CA ko call", { check: "V4.1" }],
  ["V4.2", "Bank visit on Sunday", { check: "V4.2" }],
  ["V4.2", "Dealer visit on Diwali", { check: "V4.2" }],
  // V0.x input shape.
  ["V0.1", "Call Ravi and send invoice to Priya", { check: "V0.1" }, one],
  ["V0.1", "book the cab, pay the electricity bill and call the CA", { check: "V0.1" }],
  ["V0.2", "Ravi's new number is 9876543210", { check: "V0.2" }, one],
  ["V0.2", "the depot code is 4471", { court: "note" }],
  ["V0.3", "What's pending with Ravi?", { court: "answer" }, one],
  ["V0.3", "whats due tommorow", { court: "answer" }],
  ["V0.5", "asdfgh jkl qwer", { court: "inbox" }],
  // V1.1 missing value; V1.2 people.
  ["V1.2", "Ravi send the price list", { check: "V1.2" }, all],
  ["V1.2u", "Zubin send the GST file", { check: "V1.2u" }, one],
  // V5.1 harsh tone; V5.4 group blast.
  ["V5.1", "Ravi do this NOW, how many times do I have to tell you", { check: "V5.1" }, one],
  // Placement cases C1 to C9.
  ["C1", "Call CA about GST", { court: "my_court" }],
  ["C2", "Maybe a new scheme for Kharif dealers?", { court: "inbox" }],
  ["C3", "Ravi dispatch 40 bags DAP to Suryapet dealer kal urgent", { court: "with_others", lane: "now" }, one],
  ["C5", "Remind me to follow up with Ravi on dispatch tomorrow", { court: "my_court", action: "2026-10-14" }, one],
  ["C6", "Waiting for Ravi's stock numbers", { court: "with_others" }, one],
  ["C7", "Ravi and Priya finish the scheme deck", { check: "C7" }, one],
  ["C9", "Ask Ravi to get Priya to approve", { court: "chain" }, one],
];

const filter = process.argv[2]?.toLowerCase();
const cases = filter ? CASES.filter(([g, t]) => g.toLowerCase().includes(filter) || t.toLowerCase().includes(filter)) : CASES;
const results = [];
let pass = 0;
for (const [group, text, exp, people = all] of cases) {
  const r = await interpretLine(text, { now, timezone: TZ, mode: "work", requestId: "sweep", draftRevision: 1, timeoutMs: 8000 });
  if (!r.ok) {
    results.push({ group, text, ok: false, reason: `provider ${r.reason}` });
    console.log(`ERR   [${group}] ${text}  provider ${r.reason}`);
    continue;
  }
  const plan = buildDraftPlan({ text, mode: "work", interpretation: r.interpretation, selections: {}, candidates: people, viewer, now, cal });
  const t = plan.things[0]?.draft;
  const ids = [plan.response.interrupt, ...plan.response.chips, ...plan.response.hints].filter(Boolean).map((c) => c.id);
  const got = { court: plan.court.kind, lane: plan.things[0]?.lane.lane ?? null, action: t?.actionTime?.date ?? "none", event: t?.eventTime?.date ?? "none", checks: ids };
  const miss = [];
  if (exp.check && !ids.some((id) => id.startsWith(exp.check))) miss.push(`check ${exp.check} missing`);
  if (exp.noCheck && ids.some((id) => id.startsWith(exp.noCheck))) miss.push(`unexpected ${exp.noCheck}`);
  if (exp.court && got.court !== exp.court) miss.push(`court ${got.court} ≠ ${exp.court}`);
  if (exp.lane && got.lane !== exp.lane) miss.push(`lane ${got.lane} ≠ ${exp.lane}`);
  if (exp.action && got.action !== exp.action) miss.push(`action ${got.action} ≠ ${exp.action}`);
  if (exp.event && got.event !== exp.event) miss.push(`event ${got.event} ≠ ${exp.event}`);
  const raw = r.interpretation.things?.[0];
  const ok = miss.length === 0;
  if (ok) pass++;
  results.push({ group, text, ok, miss, got, model: { action_time: raw?.action_time ?? null, event_time: raw?.event_time ?? null, kind: raw?.kind, things: r.interpretation.things?.length } });
  console.log(`${ok ? "PASS" : "FAIL"}  [${group}] ${text}${ok ? "" : `  — ${miss.join("; ")} | model action=${JSON.stringify(raw?.action_time ?? null)} event=${JSON.stringify(raw?.event_time ?? null)} | checks=${ids.join(",") || "-"}`}`);
}
console.log(`\n${pass}/${cases.length} matched.`);
mkdirSync("output/coey-spec-sweep", { recursive: true });
writeFileSync(`output/coey-spec-sweep/run-${new Date().toISOString().replace(/[:.]/g, "-")}.json`, JSON.stringify({ model: process.env.SARVAM_MODEL ?? "sarvam-105b", pass, total: cases.length, results }, null, 2));
