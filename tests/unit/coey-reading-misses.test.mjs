// Regression cases from the 8 Dec spec sweep (scripts/coey-spec-sweep.mjs). Each feeds the planner
// a reading the model really returned, so a misspelt, merged or mis-slotted time can never again
// be dropped silently. Tuesday 13 Oct 2026, 14:30 IST: tomorrow = 10-14, Friday = 10-16.
import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultCalendar, zonedInstant } from "../../src/domain/coey/calendar.ts";
import { buildDraftPlan, groundedSpan } from "../../src/domain/coey/draft.ts";
import { weekdayDateConflict } from "../../src/domain/coey/time.ts";

const IST = "Asia/Kolkata";
const now = zonedInstant("2026-10-13", 14 * 60 + 30, IST);
const viewer = { profileId: "me", actorId: "a-me", name: "Deva Rao" };
const RAVI = { profileId: "ravi", actorId: "a-ravi", name: "Ravi Kumar", connected: true };
const expr = (phrase, day, time = null) => ({ phrase, day, time, boundary: null, offset_days: null, said_weekday: null });
const thing = (over) => ({
  kind: "task", action: "", participants: [], assign_shape: "none", action_time: null, event_time: null, recurrence: null,
  pace: null, pace_phrase: null, activity_type: null, mode: null, waits_on: null, tone_harsh: false, addresses_group: false,
  question: null, confidence: 0.9, ...over,
});
const plan = (text, things) => buildDraftPlan({
  text, mode: "home", interpretation: { things, forwarded: false, gibberish: false }, selections: {},
  candidates: [RAVI], viewer, now, cal: defaultCalendar(IST),
});
const ids = (p) => [p.response.interrupt, ...p.response.chips, ...p.response.hints].filter(Boolean).map((c) => c.id.split(":")[0]);

test("grounding keeps the words as typed when the model tidies them", () => {
  assert.equal(groundedSpan("book todays movie tickets tommorow", "tomorrow"), "tommorow");
  assert.equal(groundedSpan("book todays movie tickets tommorow", "today's"), "todays");
  assert.equal(groundedSpan("send the report tmrw", "tomorrow"), "tmrw");
  assert.equal(groundedSpan("call the CA on the 14th", "15th"), null, "numbers never match loosely");
  assert.equal(groundedSpan("Ravi call me", "monday"), null, "a phrase not in the text is still refused");
});

const USER_LINE = "book todays movie tickets tommorow";
for (const [label, model] of [
  ["model tidied both phrases", { action_time: expr("tomorrow", "tomorrow"), event_time: expr("today's", "today") }],
  ["model dropped the event", { action_time: expr("tommorow", "tomorrow"), event_time: null }],
  ["model put the event in the action slot", { action_time: expr("todays", "today"), event_time: null }],
]) {
  test(`8 Dec report, ${label}: Toss pauses on V2.1 (D26) and highlights the typed words`, () => {
    const p = plan(USER_LINE, [thing({ action: "book movie tickets", activity_type: "entertainment.movie", ...model })]);
    assert.equal(p.response.interrupt?.id, "V2.1");
    assert.equal(p.response.interrupt.level, 3, "an impossible Thing pauses Toss even when it is only mine");
    const d = p.things[0].draft;
    assert.deepEqual([d.actionTime.phrase, d.actionTime.date, d.eventTime.phrase, d.eventTime.date], ["tommorow", "2026-10-14", "todays", "2026-10-13"]);
  });
}

test("'for <day>' and '<day>'s' name the event, not the action", () => {
  const p = plan("book tomorrow's movie tickets", [thing({ action: "book movie tickets", action_time: expr("tomorrow's", "tomorrow") })]);
  assert.equal(p.things[0].draft.actionTime, null);
  assert.equal(p.things[0].draft.eventTime.date, "2026-10-14");
  const q = plan("book tickets tomorrow for todays show", [thing({ action: "book tickets", event_time: expr("tomorrow", "tomorrow") })]);
  assert.ok(ids(q).includes("V2.1"));
});

test("a phrase spanning both days is split by the typed words", () => {
  const p = plan("book movie tickets today for tommorow", [thing({ action: "book movie tickets", event_time: expr("today for tommorow", "today") })]);
  assert.equal(p.things[0].draft.actionTime.date, "2026-10-13");
  assert.equal(p.things[0].draft.eventTime.date, "2026-10-14");
  assert.ok(!ids(p).includes("V2.1"));
});

test("a deadline tail is one Thing with an event day, not a split offer", () => {
  const p = plan("renew insurance next week, it expires tomorrow", [
    thing({ action: "renew insurance", action_time: expr("next week", "nextweekday:mon") }),
    thing({ action: "it expires", event_time: expr("tomorrow", "tomorrow") }),
  ]);
  assert.ok(ids(p).includes("V2.1"));
  assert.ok(!ids(p).includes("V0.1"));
});

test("V2.7 from the typed words even when the model fixed the date", () => {
  assert.deepEqual(weekdayDateConflict("Meet the dealer on Friday 14th", "2026-10-13"), { check: "V2.7", said: "fri", date: "2026-10-14", alt: "2026-10-16", phrase: "friday 14th" });
  assert.equal(weekdayDateConflict("Friday 16th call", "2026-10-13"), null);
  assert.equal(weekdayDateConflict("call friday 5 pm", "2026-10-13"), null, "a clock time is not a day number");
  const p = plan("Meet the dealer on Friday 14th", [thing({ action: "Meet the dealer", action_time: expr("Friday 14th", "date:2026-10-16") })]);
  const v27 = [p.response.interrupt, ...p.response.chips].find((c) => c?.id === "V2.7");
  assert.ok(v27);
  assert.deepEqual(v27.fixes.filter((f) => f.fix.type === "set_day").map((f) => f.fix.date), ["2026-10-16", "2026-10-14"]);
});

test("V2.5: every Monday on the 14th", () => {
  const p = plan("Every Monday on the 14th send the invoice", [thing({ action: "send the invoice" })]);
  assert.ok(ids(p).includes("V2.5"));
});

test("V2.4: my breakfast @Ravi looks personal even when Ravi was read as mentioned", () => {
  const p = plan("My breakfast @Ravi", [thing({ action: "breakfast", participants: [{ mention: "Ravi", role: "mentioned" }] })]);
  assert.ok(ids(p).includes("V2.4"));
});

test("V3.1: a meal far outside its window", () => {
  const p = plan("Breakfast at 22:00", [thing({ action: "Breakfast", activity_type: "meal.breakfast", action_time: expr("at 22:00", null, "22:00") })]);
  assert.ok(ids(p).includes("V3.1"));
  const ok = plan("Breakfast at 9", [thing({ action: "Breakfast", activity_type: "meal.breakfast", action_time: expr("at 9", null, "09:00") })]);
  assert.ok(!ids(ok).includes("V3.1"));
});

test("V1.5: 25 o'clock raises the impossible-time question even when the model left the time empty", () => {
  const p = plan("call the CA at 25 o'clock", [thing({ action: "call the CA", action_time: expr("25 o'clock", null) })]);
  assert.ok(ids(p).includes("V1.5"));
  const q = plan("call the CA at 25 o'clock", [thing({ action: "call the CA" })]);
  assert.ok(ids(q).includes("V1.5"));
});

// ---- Magic Box tags (@person, #List, /Bucket) never leak into the title -------------------
const titleOf = (text, t, tags = ["Home Reno Tasks", "Q3 Budget"], people = {}) => buildDraftPlan({
  text, mode: "work", interpretation: { things: [t], forwarded: false, gibberish: false }, selections: { people },
  candidates: [RAVI, { profileId: "priya", actorId: "a-p", name: "Priya Shah", connected: true }], viewer, now, cal: defaultCalendar(IST), tags,
}).things[0].draft.action;
const doer = (mention) => ({ participants: [{ mention, role: "doer" }], assign_shape: "single" });

test("multi-word #List and /Bucket names leave the title whole", () => {
  assert.equal(titleOf("@Priya send the deck #Home Reno Tasks", thing({ action: "send the deck", ...doer("Priya") })), "Send the deck");
  assert.equal(titleOf("@Priya send the deck /Q3 Budget", thing({ action: "send the deck", ...doer("Priya") })), "Send the deck");
  assert.equal(titleOf("#Home Reno Tasks call the plumber", thing({ action: "call the plumber" })), "Call the plumber");
});

test("the doer's name never lands in the title", () => {
  assert.equal(titleOf("ask Priya to send the deck", thing({ action: "send the deck", ...doer("Priya") })), "Send the deck");
  assert.equal(titleOf("Priya, send the deck", thing({ action: "Priya, send the deck", ...doer("Priya") })), "Send the deck");
  assert.equal(titleOf("@Priya send the deck", thing({ action: "send the deck", ...doer("Priya") })), "Send the deck");
  assert.equal(titleOf("send the deck to @Priya", thing({ action: "send the deck to Priya", participants: [{ mention: "Priya", role: "mentioned" }] })), "Send the deck to Priya", "a recipient named in the task stays");
  assert.equal(titleOf("call Ravi about the GST", thing({ action: "call Ravi about the GST", participants: [{ mention: "Ravi", role: "mentioned" }] })), "Call Ravi about the GST");
});

test("a month and day that has passed this year asks before moving it a year ahead", () => {
  const dec8 = zonedInstant("2026-12-08", 14 * 60 + 30, IST);
  const run = (text, phrase, day) => buildDraftPlan({
    text, mode: "work", interpretation: { things: [thing({ action: "visit mumbai", action_time: expr(phrase, day) })], forwarded: false, gibberish: false },
    selections: {}, candidates: [], viewer, now: dec8, cal: defaultCalendar(IST),
  });
  const p = run("i have to visit mumbai on dec 3rd", "on dec 3rd", "date:2027-12-03");
  assert.equal(p.things[0].draft.actionTime.date, "2027-12-03");
  assert.equal(p.response.interrupt?.id, "V4.1y:action");
  assert.equal(p.response.interrupt.message, "3 Dec has already passed this year.");
  assert.equal(p.response.interrupt.fixes[0].label, "Fri, 3 Dec 2027");
  assert.ok(!ids(run("visit mumbai on dec 13th", "on dec 13th", "date:2026-12-13")).some((i) => i.startsWith("V4.1")), "a date still ahead this year asks nothing");
  assert.ok(!ids(run("visit mumbai on 3 dec 2027", "on 3 dec 2027", "date:2027-12-03")).some((i) => i.startsWith("V4.1")), "a typed year asks nothing");
});

test("yesterday is read, so Coey says it has passed instead of dropping it", () => {
  const p = plan("book todays ticket yesterday", [thing({ action: "book today's ticket", action_time: expr("yesterday", null), event_time: expr("todays", "today") })]);
  assert.equal(p.things[0].draft.actionTime.date, "2026-10-12");
  assert.equal(p.response.interrupt?.id, "V4.1:action");
  assert.equal(p.response.interrupt.message, "Yesterday has already passed.");
});

test("a List name is never read as meaning: '#Katalist Q/A' does not turn a task into a question", async () => {
  const { withoutTags } = await import("../../src/domain/coey/task-title.ts");
  assert.equal(withoutTags("#Katalist Q/A make changes in figma @Sudheer", ["Katalist Q/A"]).trim(), "make changes in figma @Sudheer");
  assert.equal(withoutTags("ask about Q/A tests", ["Katalist Q/A"]), "ask about Q/A tests", "only the #-tagged name is removed");
});

test("yesterday wins even when the model labelled it today", () => {
  const p = plan("book todays ticket yesterday", [thing({ action: "book today's ticket", action_time: expr("yesterday", "today"), event_time: expr("todays", "today") })]);
  assert.equal(p.things[0].draft.actionTime.date, "2026-10-12");
  assert.equal(p.response.interrupt?.id, "V4.1:action");
});
