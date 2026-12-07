import assert from "node:assert/strict";
import { mock, test, beforeEach } from "node:test";
import { pathToFileURL } from "node:url";
import path from "node:path";

/**
 * Catalogue 03 (Lists, Buckets, Team): the server handlers behind
 * /api/lists/{add-member,change-role,remove-member,resolve-names},
 * /api/buckets/add-item and /api/people/directory, with a scripted
 * Supabase client. The real require-user runs, so token checks are real.
 */
const root = path.resolve(import.meta.dirname, "..", "..");
const href = (p) => pathToFileURL(path.join(root, p)).href;

process.env.SUPABASE_URL = "https://db.example.test";
process.env.SUPABASE_PUBLISHABLE_KEY = "anon";

let world;
const reset = () => {
  world = {
    validToken: "good",
    rpcs: [],
    rpcResult: { data: { id: "m1" }, error: null },
    rpcResults: {},
    actors: [],
    profiles: [],
    listsVisible: [],
    listsError: null,
    adminCalls: [],
    adminProfiles: [],
  };
};
reset();

mock.module("h3", {
  namedExports: {
    defineEventHandler: (fn) => fn,
    readBody: async (e) => e.body,
    getHeader: (e, n) => e.headers?.[n],
    createError: (o) => Object.assign(new Error(o.message), o),
  },
});

function userClient(token) {
  const from = (table) => {
    const q = { filters: [] };
    q.select = () => q;
    q.eq = (c, v) => (q.filters.push(["eq", c, v]), q);
    q.ilike = (c, v) => (q.filters.push(["ilike", c, v]), q);
    q.in = async (c, ids) => {
      if (table === "lists") return { data: world.listsError ? null : world.listsVisible.filter((l) => ids.includes(l.id)), error: world.listsError };
      return { data: [], error: null };
    };
    const rows = () => {
      const src = table === "actors" ? world.actors : table === "profiles" ? world.profiles : [];
      return src.filter((r) => q.filters.every(([op, c, v]) => op === "eq" ? r[c] === v : op === "ilike" ? String(r[c] ?? "").toLowerCase().includes(String(v).replaceAll("%", "").toLowerCase()) : true));
    };
    q.maybeSingle = async () => ({ data: rows()[0] ?? null, error: null });
    q.limit = async (n) => ({ data: rows().slice(0, n), error: null });
    return q;
  };
  return {
    auth: { getUser: async (t) => (t === world.validToken ? { data: { user: { id: "owner-1" } }, error: null } : { data: { user: null }, error: { message: "bad jwt" } }) },
    rpc: async (name, args) => {
      world.rpcs.push([name, args, token]);
      return world.rpcResults[name] ?? world.rpcResult;
    },
    from,
  };
}

mock.module("@supabase/supabase-js", {
  namedExports: {
    createClient: (_url, _key, opts) => userClient(opts?.global?.headers?.Authorization?.slice(7)),
  },
});

mock.module(href("server/lib/supabase-admin.ts"), {
  namedExports: {
    getSupabaseAdmin: () => {
      world.adminCalls.push("getSupabaseAdmin");
      return {
        from: () => {
          const q = {};
          q.select = () => q;
          q.ilike = () => q;
          q.maybeSingle = async () => ({ data: world.adminProfiles[0] ?? null, error: null });
          return q;
        },
        auth: { admin: { createUser: async (input) => (world.adminCalls.push(["createUser", input.email]), { data: { user: { id: "created-demo" } }, error: null }) } },
      };
    },
  },
});

const addMember = (await import("../../server/handlers/lists/add-member.post.ts")).default;
const changeRole = (await import("../../server/handlers/lists/change-role.post.ts")).default;
const removeMember = (await import("../../server/handlers/lists/remove-member.post.ts")).default;
const resolveNames = (await import("../../server/handlers/lists/resolve-names.post.ts")).default;
const addItem = (await import("../../server/handlers/buckets/add-item.post.ts")).default;
const directory = (await import("../../server/handlers/people/directory.get.ts")).default;

const auth = { authorization: "Bearer good" };
const call = async (h, body, headers = auth) => {
  try {
    return { ok: await h({ body, headers }) };
  } catch (e) {
    return { err: e };
  }
};
beforeEach(reset);

const LIST = "11111111-1111-4111-8111-111111111111";
const PERSON = "22222222-2222-4222-8222-222222222222";

// ── MEM-008: token and body validation ─────────────────────────────────────
for (const [name, handler] of [["add-member", addMember], ["change-role", changeRole], ["remove-member", removeMember]]) {
  test(`MEM-008: ${name} without a Bearer token is 401 "Authentication required."`, async () => {
    const r = await call(handler, { listId: LIST, personId: PERSON }, {});
    assert.equal(r.err?.statusCode, 401);
    assert.equal(r.err?.message, "Authentication required.");
    assert.equal(world.rpcs.length, 0);
  });

  test(`MEM-008: ${name} with an invalid token is 401 "Invalid or expired session."`, async () => {
    const r = await call(handler, { listId: LIST, personId: PERSON }, { authorization: "Bearer stale" });
    assert.equal(r.err?.statusCode, 401);
    assert.equal(r.err?.message, "Invalid or expired session.");
  });

  test(`MEM-008: ${name} without listId or personId is 400`, async () => {
    for (const body of [{ personId: PERSON }, { listId: LIST }, null]) {
      const r = await call(handler, body);
      assert.equal(r.err?.statusCode, 400, JSON.stringify(body));
      assert.equal(r.err?.message, "listId and personId are required.");
    }
    assert.equal(world.rpcs.length, 0);
  });
}

// ── MEM-005 / MEM-006: the RPC decides, and its message reaches the caller ──
test("MEM-005: add-member resolves a visible profile and calls add_list_member as the caller with the role", async () => {
  world.profiles = [{ id: PERSON, display_name: "Meera" }];
  const r = await call(addMember, { listId: LIST, personId: PERSON, role: "view_only" });
  assert.ok(r.ok, r.err?.message);
  assert.deepEqual(world.rpcs[0].slice(0, 2), ["add_list_member", { p_list_id: LIST, p_profile_id: PERSON, p_role: "view_only" }]);
  assert.equal(world.rpcs[0][2], "good", "the RPC runs with the caller's own token");
  assert.equal(r.ok.profileId, PERSON);
});

test("MEM-006: a non-owner add is refused with the RPC's own message", async () => {
  world.profiles = [{ id: PERSON, display_name: "Meera" }];
  world.rpcResult = { data: null, error: { message: "only the List Owner can add members" } };
  const r = await call(addMember, { listId: LIST, personId: PERSON });
  assert.equal(r.err?.statusCode, 403);
  assert.equal(r.err?.message, "only the List Owner can add members");
});

test("MEM-007: an unresolvable person is 404 and never touches the service-role client or creates an account", async () => {
  // Nothing visible to the caller: no actor, no profile.
  for (const personId of ["a", "p-priya", "Sai", "nobody-at-all"]) {
    world.adminCalls = [];
    world.rpcs = [];
    const r = await call(addMember, { listId: LIST, personId });
    assert.equal(r.err?.statusCode, 404, `personId ${personId} should not resolve`);
    assert.deepEqual(world.adminCalls, [], `personId ${personId} must not use the admin client`);
    assert.equal(world.rpcs.length, 0, `personId ${personId} must not add anyone`);
  }
});

test("MEM-007: a real user whose display name matches a demo persona is never added through the admin lookup", async () => {
  world.adminProfiles = [{ id: "stranger-named-sai" }];
  const r = await call(addMember, { listId: LIST, personId: "sai" });
  assert.equal(r.err?.statusCode, 404);
  assert.ok(!world.rpcs.some(([, args]) => args?.p_profile_id === "stranger-named-sai"), "a stranger was added to the List");
});

test("MEM-011: change-role calls change_list_role with the new role", async () => {
  world.profiles = [{ id: PERSON }];
  const r = await call(changeRole, { listId: LIST, personId: PERSON, role: "view_only" });
  assert.ok(r.ok);
  assert.deepEqual(world.rpcs[0].slice(0, 2), ["change_list_role", { p_list_id: LIST, p_profile_id: PERSON, p_role: "view_only" }]);
});

test("MEM-013: change-role surfaces the RPC refusal message", async () => {
  world.profiles = [{ id: PERSON }];
  world.rpcResult = { data: null, error: { message: "only the List Owner can change roles" } };
  const r = await call(changeRole, { listId: LIST, personId: PERSON, role: "collaborator" });
  assert.equal(r.err?.statusCode, 403);
  assert.equal(r.err?.message, "only the List Owner can change roles");
});

test("MEM-014: remove-member calls remove_list_member and returns removed", async () => {
  world.profiles = [{ id: PERSON }];
  world.rpcResult = { data: true, error: null };
  const r = await call(removeMember, { listId: LIST, personId: PERSON });
  assert.deepEqual(r.ok, { ok: true, removed: true });
  assert.deepEqual(world.rpcs[0].slice(0, 2), ["remove_list_member", { p_list_id: LIST, p_profile_id: PERSON }]);
});

test("MEM-013: a person who is not a member of the List is reported as not found (404), not forbidden", async () => {
  world.profiles = [{ id: PERSON }];
  world.rpcResult = { data: null, error: { message: "that person is not a member of this List" } };
  const r = await call(changeRole, { listId: LIST, personId: PERSON, role: "collaborator" });
  assert.equal(r.err?.statusCode, 404);
});

// ── LIST-060: resolve-names ─────────────────────────────────────────────────
test("LIST-060: resolve-names needs a token", async () => {
  const r = await call(resolveNames, { listIds: [LIST] }, {});
  assert.equal(r.err?.statusCode, 401);
});

test("LIST-060: resolve-names with no ids answers an empty list without querying", async () => {
  const r = await call(resolveNames, { listIds: [] });
  assert.deepEqual(r.ok, { ok: true, lists: [] });
});

test("LIST-060: resolve-names names only Lists visible to the caller", async () => {
  world.listsVisible = [{ id: LIST, name: "Clinic rollout" }];
  const r = await call(resolveNames, { listIds: [LIST, "33333333-3333-4333-8333-333333333333"] });
  assert.deepEqual(r.ok, { ok: true, lists: [{ id: LIST, name: "Clinic rollout" }] });
});

test("LIST-060: resolve-names reports a read failure as ok:false", async () => {
  world.listsError = { message: "boom" };
  const r = await call(resolveNames, { listIds: [LIST] });
  assert.equal(r.ok.ok, false);
  assert.deepEqual(r.ok.lists, []);
});

// ── BUCKET-021: add-item ────────────────────────────────────────────────────
const BUCKET = "44444444-4444-4444-8444-444444444444";
test("BUCKET-021: add-item without a token is 401", async () => {
  const r = await call(addItem, { bucketId: BUCKET, thingId: "t" }, {});
  assert.equal(r.err?.statusCode, 401);
});

test("BUCKET-021: add-item without a bucket or a target is 400", async () => {
  for (const body of [{ thingId: "t" }, { bucketId: BUCKET }, null]) {
    const r = await call(addItem, body);
    assert.equal(r.err?.statusCode, 400);
    assert.equal(r.err?.message, "bucketId and either thingId or listId are required.");
  }
});

test("BUCKET-021: add-item passes exactly the given reference to add_to_bucket", async () => {
  world.rpcResult = { data: true, error: null };
  await call(addItem, { bucketId: BUCKET, listId: LIST });
  assert.deepEqual(world.rpcs[0].slice(0, 2), ["add_to_bucket", { p_bucket_id: BUCKET, p_thing_id: null, p_list_id: LIST }]);
});

test("BUCKET-021: someone else's Bucket is reported as 404 Bucket not found, not 403", async () => {
  world.rpcResult = { data: null, error: { message: "Bucket not found" } };
  const r = await call(addItem, { bucketId: BUCKET, thingId: "t" });
  assert.equal(r.err?.statusCode, 404);
  assert.equal(r.err?.message, "Bucket not found");
});

test("BUCKET-021: passing both a Thing and a List is a 400 validation error, not 403", async () => {
  world.rpcResult = { data: null, error: { message: "add exactly one Thing or one List" } };
  const r = await call(addItem, { bucketId: BUCKET, thingId: "t", listId: LIST });
  assert.equal(r.err?.statusCode, 400);
});

// ── TEAM-028: /api/people/directory ─────────────────────────────────────────
test("TEAM-028: the directory needs a session", async () => {
  const r = await call(directory, undefined, {});
  assert.equal(r.err?.statusCode, 401);
});

test("TEAM-028: the directory maps list_visible_identities and keeps the connected flag", async () => {
  world.rpcResults.list_visible_identities = {
    data: [
      { profile_id: "me", actor_id: null, display_name: "Riya", avatar_url: null, email: "riya@example.test", connected: false },
      { profile_id: "p2", actor_id: "a2", display_name: "Ravi", avatar_url: "https://x/a.png", email: null, connected: true },
    ],
    error: null,
  };
  const r = await call(directory);
  assert.equal(r.ok.ok, true);
  assert.deepEqual(r.ok.people[0], { id: "me", profile_id: "me", actor_id: "me", email: "riya@example.test", display_name: "Riya", avatar_url: null, connected: false });
  assert.equal(r.ok.people[1].actor_id, "a2");
  assert.equal(r.ok.people[1].connected, true);
});

test("TEAM-028: a failed directory read is an error status, not a 200 that looks like an empty directory", async () => {
  world.rpcResults.list_visible_identities = { data: null, error: { message: "permission denied" } };
  const r = await call(directory);
  assert.ok(r.err, `expected the handler to fail, got ${JSON.stringify(r.ok)}`);
  assert.ok((r.err.statusCode ?? 500) >= 500);
});
