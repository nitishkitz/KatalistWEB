// Catalogue 04 · COEY-047, COEY-048, COEY-049, COEY-058, COEY-059, PRIV-006.
// answerAssistantQuestion runs without a model key (data-only path) and with
// fetch disabled, so no request leaves the process.
import assert from "node:assert/strict";
import { test, after } from "node:test";

for (const k of ["SARVAM_API_KEY", "CODE_ACTIVITY_SARVAM_API_KEY"]) delete process.env[k];
const realFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("network disabled in tests"); };
after(() => { globalThis.fetch = realFetch; });

const { answerAssistantQuestion, buildAnswerGroups } = await import("../../server/lib/assistant.ts");
const limits = await import("../../server/lib/assistant-limits.ts");

const LIST = "11111111-1111-4111-8111-111111111111";
const thing = (id, over = {}) => ({
  id, title: `Thing ${id}`, list_id: LIST, status: "not_started", acknowledgement: "none", due_at: null, is_overdue: false,
  assignee_actor_id: null, assignee_name: null, owner_actor_id: "me", updated_at: "2026-12-01T00:00:00Z", citation_label: `Thing ${id}`, ...over,
});
const summary = (o = {}) => ({ active_count: 0, completed_count: 0, cancelled_count: 0, not_started_count: 0, in_progress_count: 0, overdue_count: 0, due_today_count: 0, waiting_for_catch_count: 0, unassigned_count: 0, ...o });
const facts = (things, extra = {}) => ({
  schema_version: "katalist.assistant.facts.v1", generated_at: "x",
  freshness: { source_max_updated_at: null, timezone: "Asia/Kolkata", is_partial: false },
  viewer: { profile_id: "p", actor_id: "me", display_name: "Nithesh Kumar", context: "work" },
  scope: { type: "list", id: LIST, label: "Launch", context: "work" },
  summary: summary({ active_count: things.length }),
  people: [], workload: [], lists: [], nudge_recommendations: [], things, ...extra,
});

test("COEY-047: a List whose Things are all completed ends the answer with 'Every Thing here is already completed.'", async () => {
  const f = facts([thing("a", { status: "sorted" })], { summary: summary({ active_count: 0, completed_count: 1 }) });
  const answer = await answerAssistantQuestion(f, "what is going on in Launch");
  assert.match(answer.answer_markdown, /Every Thing here is already completed\.$/);
});

test("COEY-048: a Bucket answer appends the direct-items note", async () => {
  const f = facts([thing("a")], { scope: { type: "bucket", id: LIST, label: "Q4", context: "work" } });
  const answer = await answerAssistantQuestion(f, "what is in Q4");
  assert.match(answer.answer_markdown, /This answer covers direct Bucket items only; Things from related Lists are not included\.$/);
});

test("COEY-049: 'open' with a List scope puts an open_list action first and it needs no confirmation", async () => {
  const answer = await answerAssistantQuestion(facts([thing("a")]), "open launch");
  assert.equal(answer.actions[0]?.type, "open_list");
  assert.deepEqual(answer.actions[0].target_ids, [LIST]);
  assert.equal(answer.actions[0].requires_confirmation, false);
});

test("COEY-058: the facts cache evicts the oldest entry once it holds more than 200", () => {
  for (let i = 0; i <= 200; i += 1) limits.setCachedFacts(`evict-${i}`, "u-evict", { i }, 1_000 + i);
  assert.equal(limits.getCachedFacts("evict-0", 1_500), undefined, "the oldest entry survived");
  assert.deepEqual(limits.getCachedFacts("evict-200", 1_500), { i: 200 });
  limits.invalidateAssistantFacts("u-evict");
});

test("COEY-059: Coey answer groups never use the word 'Overdue' (D18)", () => {
  const f = facts([thing("late", { is_overdue: true, due_at: "2026-12-01T05:00:00Z", assignee_actor_id: "me" }), thing("wait", { acknowledgement: "waiting_for_catch" })]);
  for (const intent of ["attention_items", "overdue_items"]) {
    for (const group of buildAnswerGroups(intent, f, "what needs attention")) {
      assert.doesNotMatch(group.title, /overdue/i, `${intent} group titled "${group.title}"`);
    }
  }
});

test("PRIV-006: asking who is overloaded never reports another person's workload", async () => {
  const f = facts([thing("a", { assignee_actor_id: "ravi", assignee_name: "Ravi" })], {
    scope: { type: "work", id: null, label: "Work", context: "work" },
    people: [{ actor_id: "ravi", display_name: "Ravi" }],
    workload: [{ actor_id: "ravi", display_name: "Ravi", active_count: 9, overdue_count: 4 }],
  });
  const answer = await answerAssistantQuestion(f, "who is overloaded");
  assert.ok(!(answer.sources ?? []).some((s) => s.kind === "workload"), "the answer cites 'Assigned Things by person'");
  assert.doesNotMatch(answer.answer_markdown, /\b9\b.*Ravi|Ravi.*\b9\b/, "the answer states Ravi's Thing count");
});
