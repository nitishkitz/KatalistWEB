import assert from "node:assert/strict";
import { mock, test, beforeEach } from "node:test";

/** Review 7 Dec 2026 (D1/D2): Catch is one transaction, the lane follows the owner's importance,
 *  and a database without the migration still works through the two separate calls. */
const calls = [];
let atomicError = null;
const rpc = async (name, args) => {
  calls.push([name, args]);
  if (name === "catch_and_start") return { data: null, error: atomicError };
  return { data: null, error: null };
};
mock.module("@/integrations/supabase/client", { namedExports: { supabase: { rpc } } });
mock.module("@/integrations/supabase/rpcs", { namedExports: { callUngeneratedRpc: rpc } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewMode: () => false, isPreviewSession: () => false } });
const { rpcCatchAndStart } = await import("@/features/things/rpc");
const ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => { calls.length = 0; atomicError = null; });

test("one call, no pace: the server applies the owner's importance", async () => {
  await rpcCatchAndStart(ID);
  assert.deepEqual(calls, [["catch_and_start", { p_thing_id: ID, p_personal_pace: null }]]);
});

test("an explicit pace is passed through", async () => {
  await rpcCatchAndStart(ID, "now");
  assert.deepEqual(calls, [["catch_and_start", { p_thing_id: ID, p_personal_pace: "now" }]]);
});

test("without the migration it falls back to catch_thing then set_work_status", async () => {
  atomicError = { code: "PGRST202", message: "Could not find the function public.catch_and_start" };
  await rpcCatchAndStart(ID);
  assert.deepEqual(calls.map((c) => c[0]), ["catch_and_start", "catch_thing", "set_work_status"]);
  assert.equal(calls[1][1].p_personal_pace, null);
  assert.equal(calls[2][1].p_work_status, "under_progress");
});

test("a real refusal is reported, never retried as two calls", async () => {
  atomicError = { code: "P0001", message: "only the assignee can catch" };
  await assert.rejects(rpcCatchAndStart(ID), (e) => /only the assignee can catch/.test(e.message));
  assert.deepEqual(calls.map((c) => c[0]), ["catch_and_start"]);
});
