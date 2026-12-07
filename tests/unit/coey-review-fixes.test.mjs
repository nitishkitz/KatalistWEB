// Regressions for review findings 6 (one structured Ask path) and 7 (viewer-local date windows).
import assert from "node:assert/strict";
import { test } from "node:test";
import { runCoeyTurn } from "../../server/lib/assistant-stream.ts";
import { localWindows, structuredAnswer } from "../../server/lib/coey/ask.ts";
import { zonedInstant } from "../../src/domain/coey/calendar.ts";
import { buildMessages } from "../../server/lib/coey/interpret.ts";

const IST = "Asia/Kolkata";
const iso = (date, minutes) => new Date(zonedInstant(date, minutes, IST)).toISOString();
const thing = (id, due) => ({ id, title: id, list_id: null, status: "not_started", acknowledgement: "none", due_at: due, is_overdue: false,
  assignee_actor_id: "me", assignee_name: "Me", owner_actor_id: "me", updated_at: due ?? "2026-10-01T00:00:00Z", citation_label: id });

test("7: 'today' and 'this week' are the viewer's local day and Monday–Sunday week, independent of the server timezone", () => {
  // Wednesday 14 Oct 2026, 00:30 IST — still Tuesday 19:00 in UTC.
  const now = zonedInstant("2026-10-14", 30, IST);
  const w = localWindows(now, IST);
  assert.equal(new Date(w.today[0]).toISOString(), iso("2026-10-14", 0));
  assert.equal(new Date(w.week[0]).toISOString(), iso("2026-10-12", 0), "week starts Monday");
  assert.equal(new Date(w.week[1]).toISOString(), iso("2026-10-19", 0), "and ends before next Monday");
  const facts = {
    generated_at: new Date(now).toISOString(), freshness: { source_max_updated_at: null, timezone: IST, is_partial: false },
    viewer: { profile_id: "p", actor_id: "me", display_name: "Me", context: "work" }, people: [],
    things: [
      thing("tue-evening-ist", iso("2026-10-13", 21 * 60)),
      thing("wed-morning-ist", iso("2026-10-14", 9 * 60)),
      thing("monday-this-week", iso("2026-10-12", 10 * 60)),
      thing("next-monday", iso("2026-10-19", 10 * 60)),
      thing("sunday-this-week", iso("2026-10-18", 20 * 60)),
    ],
  };
  const ids = (window) => structuredAnswer(facts, { about_person: null, exclude_self: false, state: "any", window }, new Map(), undefined, now).groups.flatMap((g) => g.thing_ids).sort();
  assert.deepEqual(ids("today"), ["wed-morning-ist"]);
  assert.deepEqual(ids("this_week"), ["monday-this-week", "sunday-this-week", "tue-evening-ist", "wed-morning-ist"]);
});

const facts = {
  generated_at: "2026-10-14T05:00:00.000Z", freshness: { source_max_updated_at: null, timezone: IST, is_partial: false },
  viewer: { profile_id: "p", actor_id: "me", display_name: "Me", context: "work" }, scope: { type: "work", id: null, label: "Work", context: "work" },
  summary: {}, workload: [], lists: [], nudge_recommendations: [],
  people: [{ actor_id: "a-priya", display_name: "Priya Shah" }],
  things: [{ ...thing("for-priya", null), assignee_actor_id: "a-priya", assignee_name: "Priya Shah" }, thing("mine", null)],
};
function deps(interpretQuestion) {
  const calls = { model: 0, interpret: [] };
  return {
    calls,
    deps: {
      client: {}, userId: "u1",
      resolveScope: async () => ({ kind: "none" }), verifyChoice: async () => null, buildFacts: async () => facts,
      answer: async () => { calls.model += 1; return { schema_version: "katalist.assistant.answer.v1", intent: "scope_summary", answer_markdown: "model", confidence: "high", citations: [], actions: [], freshness: facts.freshness }; },
      interpretQuestion: async (q, history) => { calls.interpret.push({ q, earlier: history.filter((h) => h.role === "user").at(-1)?.content }); return interpretQuestion(q); },
      log: () => {},
    },
  };
}
const answerOf = async (question, d, history = []) => {
  const events = [];
  await runCoeyTurn({ question, context: "work", history }, d, "t", (e) => events.push(e), new AbortController().signal);
  return events.find((e) => e.type === "answer")?.answer;
};

test("6: direct Ask and a follow-up use the same structured answer as a question redirected from Toss", async () => {
  const priya = { about_person: "Priya", exclude_self: false, state: "any", window: "any" };
  const { deps: d, calls } = deps((q) => (/priya/i.test(q) ? priya : null));
  const direct = await answerOf("what's with Priya?", d);
  const followUp = await answerOf("and Priya?", d, [{ role: "user", content: "what's pending with Ravi?" }, { role: "assistant", content: "…" }]);
  const { deps: d2 } = deps(() => null);
  const redirected = [];
  await runCoeyTurn({ question: "what's with Priya?", context: "work", history: [], query: priya }, d2, "t", (e) => redirected.push(e), new AbortController().signal);
  const fromToss = redirected.find((e) => e.type === "answer").answer;
  for (const a of [direct, followUp]) {
    assert.equal(a.intent, "person_items");
    assert.deepEqual(a.groups, fromToss.groups);
  }
  assert.equal(calls.model, 0, "no model prose for structured questions");
  assert.equal(calls.interpret[1].earlier, "what's pending with Ravi?", "follow-ups are interpreted with the earlier question as context");
});

test("6: a line that is not a structured question (or interpretation unavailable) keeps the existing answer path", async () => {
  const { deps: d, calls } = deps(() => null);
  const a = await answerOf("draft a nudge for the deck", d);
  assert.equal(a.answer_markdown, "model");
  assert.equal(calls.model, 1);
});

test("re-review: a chain of follow-ups carries the previous resolved query to the interpreter", async () => {
  const seen = [];
  const { deps: d } = deps(() => null);
  d.interpretQuestion = async (q, history, _ctx, _signal, previous) => {
    seen.push({ q, questions: history.filter((h) => h.role === "user").map((h) => h.content), previous });
    if (/^show Ravi/.test(q)) return { about_person: "Ravi", exclude_self: false, state: "any", window: "overdue" };
    return { ...previous, about_person: q.replace(/^and |\?$/g, "") };
  };
  const turn = async (question, history, previousQuery) => {
    const events = [];
    await runCoeyTurn({ question, context: "work", history, previousQuery }, d, "t", (e) => events.push(e), new AbortController().signal);
    return events.find((e) => e.type === "answer").answer;
  };
  const first = await turn("show Ravi's overdue Things", [], null);
  const h1 = [{ role: "user", content: "show Ravi's overdue Things" }, { role: "assistant", content: first.answer_markdown }];
  const second = await turn("and Priya?", h1, first.structured_query);
  const h2 = [...h1, { role: "user", content: "and Priya?" }, { role: "assistant", content: second.answer_markdown }];
  await turn("and Ajjju?", h2, second.structured_query);
  assert.equal(seen[2].previous.window, "overdue", "the third turn still knows the original filter");
  assert.equal(second.structured_query.about_person, "Priya Shah");
  assert.deepEqual(seen[2].questions, ["show Ravi's overdue Things", "and Priya?"]);
});

test("re-review: the interpreter prompt for a follow-up includes earlier questions and the previous query", () => {
  const m = buildMessages("and Ajjju?", Date.now(), IST, "work", { earlierQuestions: ["show Ravi's overdue Things", "and Priya?"], previousQuery: { about_person: "Priya", exclude_self: false, state: "any", window: "overdue" } });
  assert.match(m[1].content, /"window":"overdue"/);
  assert.match(m[1].content, /show Ravi's overdue Things/);
  assert.match(m[1].content, /keep every other field exactly/);
});

test("production regression: nudge, progress and off-topic questions get their own answers, not “N open Things”", async () => {
  const base = { about_person: null, exclude_self: false, state: "any", window: "any" };
  const topics = { "who need the nudge the most": "nudge", "whats this weeks progress": "progress", "whats my age": "off_topic" };
  const { deps: d, calls } = deps((q) => ({ ...base, topic: topics[q], window: topics[q] === "progress" ? "this_week" : "any" }));
  const nudge = await answerOf("who need the nudge the most", d);
  assert.equal(nudge.intent, "nudge_recommendation");
  assert.equal(nudge.answer_markdown, "Nothing you sent is past its follow-up time, so no nudge is needed yet.");
  const progress = await answerOf("whats this weeks progress", d);
  assert.match(progress.answer_markdown, /^This week: .* sorted, .* new .*Open now: /);
  const age = await answerOf("whats my age", d);
  assert.equal(age.intent, "unsupported");
  assert.doesNotMatch(age.answer_markdown, /open Thing/);
  assert.equal(calls.model, 0, "all three are answered in code from facts");
});

test("Ask runs as an agent first; when the agent cannot answer, the older path still does", async () => {
  const agentAnswer = { schema_version: "katalist.assistant.answer.v1", intent: "agent_answer", answer_markdown: "From the agent.", confidence: "high", citations: [], actions: [], freshness: facts.freshness, groups: [] };
  const { deps: d, calls } = deps(() => null);
  const statuses = [];
  d.agent = async (_input, onStatus) => { onStatus("Looking through your Things"); return agentAnswer; };
  const events = [];
  await runCoeyTurn({ question: "anything", context: "work", history: [] }, d, "t", (e) => events.push(e), new AbortController().signal);
  for (const e of events) if (e.type === "status") statuses.push(e.text);
  assert.equal(events.find((e) => e.type === "answer").answer.answer_markdown, "From the agent.");
  assert.deepEqual(statuses, ["Thinking", "Looking through your Things"]);
  assert.equal(events.at(-1).timings.route, "agent");
  assert.equal(calls.interpret.length, 0);
  d.agent = async () => null;
  assert.equal((await answerOf("draft a nudge for the deck", d)).answer_markdown, "model");
  d.agent = async () => { throw new Error("model_500"); };
  assert.equal((await answerOf("draft a nudge for the deck", d)).answer_markdown, "model", "an agent failure falls back, never errors the turn");
});
