import assert from "node:assert/strict";
import { mock, test, beforeEach } from "node:test";

/**
 * Catalogue 02 (Court and Things): the web client side of reopen (ACT-006),
 * comment idempotency (CMT-004) and comment preconditions (CMT-012).
 * Supabase and fetch are scripted; nothing leaves the process.
 */
const THING = "11111111-1111-4111-8111-111111111111";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let world;
const reset = () => {
  world = {
    user: { id: "user-" + Math.random().toString(36).slice(2) },
    actor: { id: "actor-me" },
    actorError: null,
    insertError: null,
    inserts: [],
    rpcCalls: [],
    fetchCalls: [],
    fetchResult: { ok: false, status: 500 },
    fetchThrows: false,
  };
};
reset();

const rpc = async (name, args) => {
  world.rpcCalls.push([name, args]);
  return { data: null, error: null };
};

const from = (table) => {
  const q = {};
  q.select = () => q;
  q.eq = () => q;
  q.maybeSingle = async () => {
    if (table === "actors") return { data: world.actor, error: world.actorError };
    return { data: null, error: null };
  };
  q.insert = (row) => {
    world.inserts.push([table, row]);
    const i = {};
    i.select = () => i;
    i.single = async () => (world.insertError ? { data: null, error: world.insertError } : { data: { id: "comment-1" }, error: null });
    return i;
  };
  q.update = () => q;
  return q;
};

mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      rpc,
      from,
      auth: { getUser: async () => ({ data: { user: world.user }, error: null }) },
    },
  },
});
mock.module("@/integrations/supabase/rpcs", { namedExports: { callUngeneratedRpc: rpc } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewMode: () => false, isPreviewSession: () => false } });
mock.module("@/lib/authed-fetch", {
  namedExports: {
    authedFetch: async (url, init) => {
      world.fetchCalls.push([url, init]);
      if (world.fetchThrows) throw new TypeError("Failed to fetch");
      return world.fetchResult;
    },
  },
});

// The reopen path only tries the server route in a browser.
globalThis.window ??= globalThis;

const { rpcReopenThing, rpcComment } = await import("@/features/things/rpc");

beforeEach(reset);

/* ACT-006 (client fallback part) */

test("ACT-006: when /api/things/reopen answers non-OK the client falls back to reopen_thing", async () => {
  world.fetchResult = { ok: false, status: 503 };
  await rpcReopenThing(THING);
  assert.equal(world.fetchCalls.length, 1);
  assert.equal(world.fetchCalls[0][0], "/api/things/reopen");
  assert.deepEqual(JSON.parse(world.fetchCalls[0][1].body), { thingId: THING });
  assert.deepEqual(world.rpcCalls, [["reopen_thing", { p_thing_id: THING }]]);
});

test("ACT-006: when /api/things/reopen cannot be reached the client falls back to reopen_thing", async () => {
  world.fetchThrows = true;
  await rpcReopenThing(THING);
  assert.deepEqual(world.rpcCalls, [["reopen_thing", { p_thing_id: THING }]]);
});

test("ACT-006: when /api/things/reopen succeeds the client does not also call reopen_thing", async () => {
  world.fetchResult = { ok: true, status: 200 };
  await rpcReopenThing(THING);
  assert.equal(world.fetchCalls.length, 1);
  assert.deepEqual(world.rpcCalls, []);
});

/* CMT-004 (web) */

test("CMT-004: a web comment insert carries a client_token so a retry after a lost response cannot duplicate it", async () => {
  await rpcComment(THING, "Looks good");
  assert.equal(world.inserts.length, 1);
  const [table, row] = world.inserts[0];
  assert.equal(table, "thing_comments");
  assert.match(String(row.client_token ?? ""), UUID_RE, "thing_comments insert must include a uuid client_token (unique on thing, author, token)");
});

test("CMT-004: a duplicate client_token (23505) on retry is treated as already applied, not as an error", async () => {
  world.insertError = {
    code: "23505",
    message: 'duplicate key value violates unique constraint "thing_comments_client_token_key"',
  };
  await assert.doesNotReject(rpcComment(THING, "Looks good"));
});

/* CMT-012 */

test("CMT-012: posting without a session says \"Sign in to comment.\"", async () => {
  world.user = null;
  await assert.rejects(rpcComment(THING, "Hello"), (error) => error.message === "Sign in to comment.");
  assert.deepEqual(world.inserts, []);
});

test("CMT-012: posting when the actor cannot be resolved says \"Couldn’t resolve your actor.\"", async () => {
  world.actor = null;
  await assert.rejects(rpcComment(THING, "Hello"), (error) => error.message === "Couldn’t resolve your actor.");
  assert.deepEqual(world.inserts, []);
});
