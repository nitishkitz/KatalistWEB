// Catalogue 04 · section 5 (Actions Coey can take). Engine-level tests for
// server/lib/assistant-actions.ts with a fake user-scoped client.
import assert from "node:assert/strict";
import { test, beforeEach } from "node:test";
import { fakeSupabase, inValue } from "../support/fake-supabase-client.mjs";

process.env.ASSISTANT_ACTION_SECRET = "catalogue-04-action-secret";
const engine = await import("../../server/lib/assistant-actions.ts");
const { ActionError, confirmAssistantAction, parseActionRequest, previewAssistantAction } = engine;

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const ME = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const BUCKET = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const LIST = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const row = (id, extra = {}) => ({ id, title: `T-${id.slice(0, 2)}`, context: "work", work_status: "not_started", acknowledgement: "caught", due_at: null, current_assignee_actor_id: ME, ...extra });

let rpcResult = () => ({ data: { ok: true }, error: null });
function world({ things = [row(A)], myActor = ME, assignable = [ME], bucket = { id: BUCKET, name: "Q4", context: "work" }, bucketItems = [], lists = [] } = {}) {
  const state = { things: new Map(things.map((t) => [t.id, t])) };
  const db = fakeSupabase({
    tables: {
      things: (q) => ({ data: (inValue(q, "id") ?? []).map((id) => state.things.get(id)).filter(Boolean) }),
      actors: () => ({ data: myActor ? [{ id: myActor }] : [] }),
      buckets: () => ({ data: bucket ? [bucket] : [] }),
      bucket_items: () => ({ data: bucketItems.map((thing_id) => ({ thing_id })) }),
      lists: (q) => ({ data: lists.filter((l) => (inValue(q, "id") ?? []).includes(l.id)) }),
      thing_comments: () => ({ data: null, error: null }),
    },
    rpc: new Proxy({}, {
      get: (_, fn) => (args) => {
        if (fn === "list_assignable_people") return { data: assignable.map((actor_id) => ({ actor_id })) };
        if (fn === "list_nudgeable_things") return { data: [] };
        return rpcResult(fn, args);
      },
    }),
  });
  db.state = state;
  return db;
}
const writes = (db) => db.rpcCalls.filter((c) => !["list_assignable_people", "list_nudgeable_things"].includes(c.fn));
const req = (type, ids, params) => parseActionRequest({ type, targetIds: ids, params });
let keyCounter = 0;
const key = () => `catalogue-key-${(keyCounter += 1)}`;

beforeEach(() => { rpcResult = () => ({ data: { ok: true }, error: null }); });

test("ACT-003: invalid parameters are refused with the specific message", () => {
  const cases = [
    [{ actorId: "x" }, "Invalid actorId."],
    [{ assigneeActorId: "x" }, "Invalid assigneeActorId."],
    [{ bucketId: 7 }, "Invalid bucketId."],
    [{ status: "sorted" }, "Unsupported status."],
    [{ dueAt: "tomorrow-ish" }, "Invalid due date."],
  ];
  for (const [params, message] of cases) {
    assert.throws(() => req("set_status", [A], params), (e) => e instanceof ActionError && e.status === 400 && e.message === message);
  }
});

test("ACT-004: a past snooze time, an unknown lane or an unknown pace is refused with 400", () => {
  const past = new Date(Date.now() - 61_000).toISOString();
  assert.throws(() => req("snooze_thing", [A], { until: past }), /That time has already passed\./);
  assert.doesNotThrow(() => req("snooze_thing", [A], { until: new Date(Date.now() - 30_000).toISOString() }));
  assert.throws(() => req("snooze_thing", [A], { until: "not a time" }), /Invalid time\./);
  assert.throws(() => req("set_court_lane", [A], { lane: "someday" }), /Unsupported Court lane\./);
  assert.throws(() => req("set_pace", [A], { pace: "asap" }), /Unsupported pace\./);
});

test("ACT-005: a write type without its required detail is refused with 'This action is missing required details.'", async () => {
  const db = world();
  for (const [type, params] of [["set_due", {}], ["add_comment", { comment: "   " }], ["snooze_thing", {}], ["set_pace", {}], ["add_to_bucket", {}], ["assign_person", {}], ["prepare_nudge", {}]]) {
    await assert.rejects(previewAssistantAction(db, "u1", req(type, [A], params)), (e) => e instanceof ActionError && e.status === 400 && e.message === "This action is missing required details.", type);
  }
});

test("ACT-006: open_list needs no confirmation and an archived or invisible List is reported as unavailable", async () => {
  const db = world({ lists: [{ id: LIST, name: "Launch" }] });
  const visible = await previewAssistantAction(db, "u1", req("open_list", [LIST]));
  assert.equal(visible.token, null);
  assert.equal(visible.action.requiresConfirmation, false);
  assert.equal(visible.action.label, "Open Launch");
  const hidden = await previewAssistantAction(world({ lists: [] }), "u1", req("open_list", [LIST]));
  assert.deepEqual(hidden.targets[0], { id: LIST, title: "Unavailable", state: "rejected", message: "No longer available." });
  const archivedFilter = db.calls.find((c) => c.table === "lists").filters.find(([n, c]) => n === "is" && c === "archived_at");
  assert.ok(archivedFilter);
});

test("ACT-009: catch and sort on a Thing someone else holds are refused; caught or sorted Things are already applied", async () => {
  const theirs = world({ things: [row(A, { current_assignee_actor_id: OTHER, acknowledgement: "pending" })] });
  assert.equal((await previewAssistantAction(theirs, "u1", req("catch_thing", [A]))).targets[0].message, "Only the person holding it can catch it.");
  assert.equal((await previewAssistantAction(theirs, "u1", req("sort_thing", [A]))).targets[0].message, "Only the person holding it can mark it sorted.");
  const caught = await previewAssistantAction(world(), "u1", req("catch_thing", [A]));
  assert.equal(caught.targets[0].state, "already_applied");
  const sorted = await previewAssistantAction(world({ things: [row(A, { work_status: "sorted" })] }), "u1", req("sort_thing", [A]));
  assert.equal(sorted.targets[0].state, "already_applied");
  assert.equal(sorted.token, null);
});

test("ACT-010: snooze, promise and lane changes only apply to Things in the viewer's court", async () => {
  const until = new Date(Date.now() + 3600_000).toISOString();
  const theirs = world({ things: [row(A, { current_assignee_actor_id: OTHER })] });
  for (const [type, params] of [["snooze_thing", { until }], ["promise_date", { until }], ["set_court_lane", { lane: "now" }]]) {
    const preview = await previewAssistantAction(theirs, "u1", req(type, [A], params));
    assert.equal(preview.targets[0].message, "Only Things in your court.", type);
    assert.equal(preview.token, null);
  }
  const noActor = world({ myActor: null });
  assert.equal((await previewAssistantAction(noActor, "u1", req("snooze_thing", [A], { until }))).targets[0].message, "Only Things in your court.");
});

test("ACT-011: reassigning to someone outside list_assignable_people is refused; the same assignee is already applied", async () => {
  const preview = await previewAssistantAction(world({ things: [row(A, { current_assignee_actor_id: OTHER })], assignable: [ME] }), "u1", req("assign_person", [A], { assigneeActorId: B }));
  assert.equal(preview.targets[0].message, "That person is not assignable.");
  const same = await previewAssistantAction(world(), "u1", req("assign_person", [A], { assigneeActorId: ME }));
  assert.equal(same.targets[0].state, "already_applied");
});

test("ACT-012: add_to_bucket refuses an archived Bucket (409), a Thing from the other context, and treats members as already applied", async () => {
  await assert.rejects(previewAssistantAction(world({ bucket: null }), "u1", req("add_to_bucket", [A], { bucketId: BUCKET })), (e) => e.status === 409 && e.message === "That Bucket is no longer available.");
  const mixed = world({ things: [row(A), row(B, { context: "home" })], bucketItems: [A] });
  const preview = await previewAssistantAction(mixed, "u1", req("add_to_bucket", [A, B], { bucketId: BUCKET }));
  assert.equal(preview.targets.find((t) => t.id === A).state, "already_applied");
  assert.equal(preview.targets.find((t) => t.id === B).message, "Different context from the Bucket.");
});

test("ACT-020: a confirm retried on another server instance does not write twice for a status change", async () => {
  const db = world({ things: [row(A)] });
  const preview = await previewAssistantAction(db, "u1", req("set_status", [A], { status: "under_progress" }));
  const k = key();
  await confirmAssistantAction(db, "u1", { token: preview.token, idempotencyKey: k });
  db.state.things.set(A, row(A, { work_status: "under_progress" }));
  const other = await import(`../../server/lib/assistant-actions.ts?instance=${Date.now()}`);
  const replay = await other.confirmAssistantAction(db, "u1", { token: preview.token, idempotencyKey: k });
  assert.equal(writes(db).filter((c) => c.fn === "set_work_status").length, 1);
  assert.notEqual(replay.results[0].state, "applied");
});

test("ACT-020: a comment confirmed again on another server instance is not inserted twice", async () => {
  const db = world();
  const preview = await previewAssistantAction(db, "u1", req("add_comment", [A], { comment: "On it" }));
  const k = key();
  await confirmAssistantAction(db, "u1", { token: preview.token, idempotencyKey: k });
  const other = await import(`../../server/lib/assistant-actions.ts?instance=c${Date.now()}`);
  await other.confirmAssistantAction(db, "u1", { token: preview.token, idempotencyKey: k });
  const inserts = db.calls.filter((c) => c.table === "thing_comments" && c.op === "insert");
  assert.equal(inserts.length, 1, `comment inserted ${inserts.length} times`);
});

test("ACT-024: in production with neither ASSISTANT_ACTION_SECRET nor CRON_SECRET, preview answers 503 'Assistant actions are not configured.'", async () => {
  const saved = { a: process.env.ASSISTANT_ACTION_SECRET, c: process.env.CRON_SECRET, n: process.env.NODE_ENV };
  delete process.env.ASSISTANT_ACTION_SECRET;
  delete process.env.CRON_SECRET;
  process.env.NODE_ENV = "production";
  try {
    const fresh = await import(`../../server/lib/assistant-actions.ts?prod=${Date.now()}`);
    await assert.rejects(fresh.previewAssistantAction(world(), "u1", fresh.parseActionRequest({ type: "set_due", targetIds: [A], params: { dueAt: "2026-12-20T00:00:00Z" } })), (e) => e.status === 503 && e.message === "Assistant actions are not configured.");
  } finally {
    process.env.ASSISTANT_ACTION_SECRET = saved.a;
    saved.c === undefined ? delete process.env.CRON_SECRET : (process.env.CRON_SECRET = saved.c);
    saved.n === undefined ? delete process.env.NODE_ENV : (process.env.NODE_ENV = saved.n);
  }
});

test("ACT-027: catch_thing confirms through catch_and_start in one call, and falls back to catch_thing + set_work_status when that RPC is missing", async () => {
  const pending = () => world({ things: [row(A, { acknowledgement: "pending" })] });
  const db = pending();
  const preview = await previewAssistantAction(db, "u1", req("catch_thing", [A]));
  const result = await confirmAssistantAction(db, "u1", { token: preview.token, idempotencyKey: key() });
  assert.equal(result.results[0].state, "applied");
  assert.deepEqual(writes(db).map((c) => [c.fn, c.args]), [["catch_and_start", { p_thing_id: A, p_personal_pace: null }]]);

  const old = pending();
  rpcResult = (fn) => (fn === "catch_and_start" ? { data: null, error: { code: "PGRST202", message: "missing" } } : { data: {}, error: null });
  const p2 = await previewAssistantAction(old, "u1", req("catch_thing", [A]));
  await confirmAssistantAction(old, "u1", { token: p2.token, idempotencyKey: key() });
  assert.deepEqual(writes(old).map((c) => c.fn), ["catch_and_start", "catch_thing", "set_work_status"]);
  assert.equal(writes(old)[2].args.p_work_status, "under_progress");
});

test("ACT-028: promise_date on an uncaught Thing catches then promises; if the promise fails the Thing is not left caught", async () => {
  const until = new Date(Date.now() + 86400_000).toISOString();
  const db = world({ things: [row(A, { acknowledgement: "pending" })] });
  const preview = await previewAssistantAction(db, "u1", req("promise_date", [A], { until }));
  const ok = await confirmAssistantAction(db, "u1", { token: preview.token, idempotencyKey: key() });
  assert.equal(ok.results[0].state, "applied");
  assert.deepEqual(writes(db).map((c) => c.fn), ["catch_thing", "coey_promise"]);
  assert.equal(writes(db)[1].args.p_promise_at, until);

  const failing = world({ things: [row(A, { acknowledgement: "pending" })] });
  rpcResult = (fn) => (fn === "coey_promise" ? { data: null, error: { message: "promise refused" } } : { data: {}, error: null });
  const p2 = await previewAssistantAction(failing, "u1", req("promise_date", [A], { until }));
  const failed = await confirmAssistantAction(failing, "u1", { token: p2.token, idempotencyKey: key() });
  assert.equal(failed.results[0].state, "failed");
  // A separate catch_thing that was not undone leaves the Thing caught although the promise failed.
  const fns = writes(failing).map((c) => c.fn);
  const committedCatch = fns.includes("catch_thing") && !fns.some((fn) => /uncatch|reopen|undo/.test(fn));
  assert.ok(!committedCatch, `catch_thing was committed although coey_promise failed (${fns.join(", ")})`);
});

test("ACT-030: set_pace chill confirms through coey_set_pace and is labelled 'no rush'", async () => {
  const db = world();
  const preview = await previewAssistantAction(db, "u1", req("set_pace", [A], { pace: "chill" }));
  assert.equal(preview.action.label, "Set the pace on 1 Thing to no rush");
  await confirmAssistantAction(db, "u1", { token: preview.token, idempotencyKey: key() });
  assert.deepEqual(writes(db).map((c) => [c.fn, c.args]), [["coey_set_pace", { p_thing_id: A, p_pace: "chill" }]]);
  rpcResult = () => ({ data: null, error: { message: "Only the sender can set the pace." } });
  const refused = world();
  const p2 = await previewAssistantAction(refused, "u1", req("set_pace", [A], { pace: "urgent" }));
  const result = await confirmAssistantAction(refused, "u1", { token: p2.token, idempotencyKey: key() });
  assert.equal(result.results[0].state, "failed");
  assert.equal(result.results[0].message, "Only the sender can set the pace.");
});

test("ACT-031: add_comment inserts one comment by the viewer's actor, trimmed to 1,000 characters", async () => {
  const db = world();
  const preview = await previewAssistantAction(db, "u1", req("add_comment", [A], { comment: `  ${"x".repeat(1200)}  ` }));
  await confirmAssistantAction(db, "u1", { token: preview.token, idempotencyKey: key() });
  const insert = db.calls.find((c) => c.table === "thing_comments" && c.op === "insert");
  assert.equal(insert.values.author_actor_id, ME);
  assert.equal(insert.values.body.length, 1000);
  assert.equal(insert.values.thing_id, A);
});

test("ACT-031: a viewer with no actor row is refused before any comment is written", async () => {
  const db = world({ myActor: null });
  const preview = await previewAssistantAction(db, "u1", req("add_comment", [A], { comment: "Hello" }));
  assert.equal(preview.token, null, "a token was issued for a comment with no author");
});
