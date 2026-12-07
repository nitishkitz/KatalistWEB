import assert from "node:assert/strict";
import { mock, test, beforeEach } from "node:test";

/**
 * MEM-006 / MEM-012 / MEM-028 (web client): rpcAddListMember,
 * rpcChangeListRole and rpcRemoveListMember go through /api/lists/*.
 * When the server refuses (for example "only the List Owner can add
 * members"), the owner must see that reason, and the client must not try
 * to write list_members directly behind the server's back.
 */
const LIST = "11111111-1111-4111-8111-111111111111";
const PERSON = "22222222-2222-4222-8222-222222222222";
let world;
const reset = () => {
  world = { fetches: [], api: { status: 403, body: { statusCode: 403, message: "only the List Owner can add members" } }, rpcs: [], writes: [], fetchThrows: false };
};
reset();

mock.module("@/lib/authed-fetch", {
  namedExports: {
    authedFetch: async (url, init) => {
      world.fetches.push([url, JSON.parse(init.body)]);
      if (world.fetchThrows) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify(world.api.body), { status: world.api.status, headers: { "content-type": "application/json" } });
    },
  },
});
const table = (name) => {
  const q = {};
  q.select = () => q;
  q.eq = () => q;
  q.maybeSingle = async () => ({ data: name === "profiles" ? { id: PERSON } : null, error: null });
  q.upsert = async (v) => (world.writes.push(["upsert", name, v]), { error: { message: "permission denied for table list_members" } });
  q.update = (v) => ({ match: async (m) => (world.writes.push(["update", name, v, m]), { error: { message: "permission denied for table list_members" } }) });
  q.delete = () => ({ match: async (m) => (world.writes.push(["delete", name, m]), { error: { message: "permission denied for table list_members" } }) });
  return q;
};
const supabase = {
  from: table,
  rpc: async (name, args) => (world.rpcs.push([name, args]), { data: null, error: { message: "only the List Owner can add members" } }),
};
mock.module("@/integrations/supabase/client", { namedExports: { supabase } });
mock.module("@/integrations/supabase/rpcs", { namedExports: { callUngeneratedRpc: supabase.rpc } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewMode: () => false, isPreviewSession: () => false, demoEnabled: false } });
mock.module("sonner", { namedExports: { toast: Object.assign(() => {}, { success: () => {}, error: () => {} }) } });

const { rpcAddListMember, rpcChangeListRole, rpcRemoveListMember } = await import("@/features/things/rpc");
beforeEach(reset);

test("MEM-005: a successful add goes through /api/lists/add-member once with the role", async () => {
  world.api = { status: 200, body: { ok: true, member: { list_id: LIST, profile_id: PERSON, role: "view_only" } } };
  const member = await rpcAddListMember(LIST, PERSON, "view_only");
  assert.deepEqual(world.fetches, [["/api/lists/add-member", { listId: LIST, personId: PERSON, role: "view_only" }]]);
  assert.equal(member.role, "view_only");
  assert.equal(world.rpcs.length, 0);
});

test("MEM-006: a refused add shows the server's reason, not a generic message", async () => {
  await assert.rejects(rpcAddListMember(LIST, PERSON), (e) => {
    assert.match(e.message, /only the List Owner can add members/);
    return true;
  });
});

test("MEM-006: a refused add never writes list_members directly or retries the RPC behind the server", async () => {
  await rpcAddListMember(LIST, PERSON).catch(() => {});
  assert.deepEqual(world.writes, [], "no direct list_members upsert");
  assert.deepEqual(world.rpcs, [], "the server's refusal is final");
});

test("MEM-012: a refused role change shows the server's reason and writes nothing directly", async () => {
  world.api = { status: 403, body: { statusCode: 403, message: "only the List Owner can change roles" } };
  await assert.rejects(rpcChangeListRole(LIST, PERSON, "view_only"), /only the List Owner can change roles/);
  assert.deepEqual(world.writes, []);
});

test("MEM-012: a refused removal shows the server's reason and deletes nothing directly", async () => {
  world.api = { status: 403, body: { statusCode: 403, message: "only the List Owner can remove other members" } };
  await assert.rejects(rpcRemoveListMember(LIST, PERSON), /only the List Owner can remove other members/);
  assert.deepEqual(world.writes, []);
});

test("MEM-028: an expired session (401) is reported as a sign-in problem, not retried", async () => {
  world.api = { status: 401, body: { statusCode: 401, message: "Invalid or expired session." } };
  await assert.rejects(rpcAddListMember(LIST, PERSON), /expired|sign in/i);
  assert.deepEqual(world.rpcs, []);
  assert.deepEqual(world.writes, []);
});

test("MEM-006: when the API cannot be reached the client falls back to the secured RPC only", async () => {
  world.fetchThrows = true;
  await rpcAddListMember(LIST, PERSON).catch(() => {});
  assert.equal(world.rpcs[0]?.[0], "add_list_member");
  assert.deepEqual(world.writes, [], "never a direct table write");
});
