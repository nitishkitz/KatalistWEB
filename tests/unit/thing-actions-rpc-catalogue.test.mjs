import assert from "node:assert/strict";
import { mock, test, beforeEach } from "node:test";

/**
 * Catalogue 02 (Court and Things), web client rpc layer behind the Thing
 * detail actions: ACT-009 (Nudge + best-effort push), ACT-010 (Bucket
 * toggle writes), ACT-011 (Assign outside Katalist validation and link),
 * CATCH-019 (an expired session surfaces as an error, not a silent local
 * write). Supabase and fetch are scripted; nothing leaves the process.
 */
const THING = "11111111-1111-4111-8111-111111111111";
const BUCKET = "22222222-2222-4222-8222-222222222222";

let world;
const reset = () => {
  world = {
    rpcCalls: [],
    rpcResult: {},
    fetchCalls: [],
    fetchResult: { ok: true, status: 200, json: async () => ({ ok: true }) },
    fetchThrows: false,
    order: [],
  };
};
reset();

const rpc = async (name, args) => {
  world.rpcCalls.push([name, args]);
  world.order.push(`rpc:${name}`);
  return world.rpcResult[name] ?? { data: null, error: null };
};

mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      rpc,
      from: () => {
        const q = {};
        q.select = () => q;
        q.eq = () => q;
        q.maybeSingle = async () => ({ data: null, error: null });
        return q;
      },
      auth: { getUser: async () => ({ data: { user: { id: "profile-me" } }, error: null }), getSession: async () => ({ data: { session: null } }) },
    },
  },
});
mock.module("@/integrations/supabase/rpcs", { namedExports: { callUngeneratedRpc: rpc } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewMode: () => false, isPreviewSession: () => false } });
mock.module("@/lib/authed-fetch", {
  namedExports: {
    authedFetch: async (url, init) => {
      world.fetchCalls.push([url, init]);
      world.order.push(`fetch:${url}`);
      if (world.fetchThrows) throw new TypeError("Failed to fetch");
      return world.fetchResult;
    },
  },
});
// Local demo writes must never run against a live backend; record any that do.
const localWrites = [];
const realLocal = await import("@/features/things/local-state");
const spied = {};
for (const [name, value] of Object.entries(realLocal)) {
  spied[name] = typeof value === "function" && /Local$/.test(name)
    ? (...args) => { localWrites.push(name); return value(...args); }
    : value;
}
mock.module("@/features/things/local-state", { namedExports: spied });

// rpcNudgeThing only sends the push from a browser.
globalThis.window ??= globalThis;

const {
  rpcNudgeThing, rpcAssignOutsideKatalist, rpcAddToBucket, rpcRemoveFromBucket, rpcCatchAndStart, rpcSortThing,
} = await import("@/features/things/rpc");

const flush = () => new Promise((r) => setTimeout(r, 5));

beforeEach(() => { reset(); localWrites.length = 0; });

/* ACT-009 */

test("ACT-009: Nudge calls nudge_thing, then posts the push to /api/nudges/notify for the same Thing", async () => {
  await rpcNudgeThing(THING);
  await flush();
  assert.deepEqual(world.rpcCalls, [["nudge_thing_v2", { p_thing_id: THING }]]);
  assert.equal(world.fetchCalls.length, 1);
  assert.equal(world.fetchCalls[0][0], "/api/nudges/notify");
  assert.equal(world.fetchCalls[0][1].method, "POST");
  assert.deepEqual(JSON.parse(world.fetchCalls[0][1].body), { thingId: THING });
  assert.deepEqual(world.order, ["rpc:nudge_thing_v2", "fetch:/api/nudges/notify"], "push only after the nudge is recorded");
});

test("ACT-009: a failing push neither fails the nudge nor escapes as an unhandled rejection (best effort)", async () => {
  // The node test runner fails this test by itself if the push's rejection is left unhandled.
  world.fetchThrows = true;
  await assert.doesNotReject(rpcNudgeThing(THING));
  await flush();
  assert.deepEqual(world.rpcCalls.map((c) => c[0]), ["nudge_thing_v2"]);
});

test("ACT-009: a nudge refused by the server (cooldown) rejects and sends no push", async () => {
  world.rpcResult.nudge_thing_v2 = { data: null, error: { message: "nudge cooldown: recently nudged" } };
  await assert.rejects(rpcNudgeThing(THING), (err) => /cooldown/.test(err.message));
  await flush();
  assert.equal(world.fetchCalls.length, 0);
  assert.deepEqual(localWrites, [], "no local demo nudge against a live backend");
});

/* ACT-010 */

test("ACT-010: adding a Thing to a Bucket posts bucket and Thing to the add-item route", async () => {
  await rpcAddToBucket(BUCKET, THING);
  assert.equal(world.fetchCalls.length, 1);
  assert.equal(world.fetchCalls[0][0], "/api/buckets/add-item");
  assert.deepEqual(JSON.parse(world.fetchCalls[0][1].body), { bucketId: BUCKET, thingId: THING });
});

test("ACT-010: a refused add surfaces the server's message", async () => {
  world.fetchResult = { ok: false, status: 403, json: async () => ({ error: "Not your Bucket." }) };
  await assert.rejects(rpcAddToBucket(BUCKET, THING), /Not your Bucket\./);
});

test("ACT-010: removing a Thing from a Bucket calls remove_from_bucket", async () => {
  await rpcRemoveFromBucket(BUCKET, THING);
  assert.deepEqual(world.rpcCalls, [["remove_from_bucket", { p_bucket_id: BUCKET, p_thing_id: THING, p_list_id: undefined }]]);
});

/* ACT-011 */

test("ACT-011: Assign outside Katalist requires a display name and calls nothing without one", async () => {
  await assert.rejects(
    rpcAssignOutsideKatalist({ thingId: THING, displayName: "   ", email: "rao@example.test" }),
    { message: "A display name is required." },
  );
  assert.deepEqual(world.rpcCalls, []);
});

test("ACT-011: Assign outside Katalist requires an email or a phone (blank values do not count)", async () => {
  await assert.rejects(
    rpcAssignOutsideKatalist({ thingId: THING, displayName: "Dr Rao", email: "  ", phone: "" }),
    { message: "An email or phone number is required." },
  );
  assert.deepEqual(world.rpcCalls, []);
});

test("ACT-011: a valid outside assignment issues a Bridge and returns its /bridge/<token> path", async () => {
  world.rpcResult.assign_outside_katalist = {
    data: [{ token: "tok-9", actor_id: "actor-out", expires_at: "2026-12-14T00:00:00Z" }],
    error: null,
  };
  const out = await rpcAssignOutsideKatalist({ thingId: THING, displayName: "  Dr Rao ", phone: " +919000000009 " });
  assert.deepEqual(world.rpcCalls, [["assign_outside_katalist", {
    p_thing_id: THING, p_display_name: "Dr Rao", p_email: undefined, p_phone_e164: "+919000000009",
  }]]);
  assert.deepEqual(out, { actorId: "actor-out", token: "tok-9", expiresAt: "2026-12-14T00:00:00Z", path: "/bridge/tok-9" });
});

/* CATCH-019 (web) */

test("CATCH-019: Catch with an expired session rejects with the not-authenticated error and writes nothing locally", async () => {
  world.rpcResult.catch_and_start = { data: null, error: { message: "not authenticated", code: "28000" } };
  await assert.rejects(rpcCatchAndStart(THING), (err) => /not authenticated/.test(err.message));
  assert.deepEqual(world.rpcCalls.map((c) => c[0]), ["catch_and_start"], "no catch_thing fallback");
  assert.deepEqual(localWrites, [], "no local demo catch against a live backend");
});

test("CATCH-019: Sort with an expired session rejects with the not-authenticated error and writes nothing locally", async () => {
  world.rpcResult.sort_thing = { data: null, error: { message: "not authenticated" } };
  await assert.rejects(rpcSortThing(THING), (err) => /not authenticated/.test(err.message));
  assert.deepEqual(localWrites, []);
});
