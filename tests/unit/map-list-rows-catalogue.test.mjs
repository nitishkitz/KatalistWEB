import assert from "node:assert/strict";
import { test, mock, beforeEach } from "node:test";

/**
 * Catalogue 03 rows on the web List-row mapping (src/features/lists/map-list-rows.ts):
 * unread counts, role for a non-member viewer, same-name members and cover
 * signing failures. Supabase reads are scripted per table and per RPC.
 */

let tables;
let rpcs;
let signing;

const chain = (table) => {
  const filters = [];
  const node = {
    select: () => node,
    in: (col, vals) => (filters.push((r) => vals.includes(r[col])), node),
    eq: (col, val) => (filters.push((r) => r[col] === val), node),
    neq: (col, val) => (filters.push((r) => r[col] !== val), node),
    gt: (col, val) => (filters.push((r) => r[col] > val), node),
    gte: (col, val) => (filters.push((r) => r[col] >= val), node),
    is: () => node,
    order: () => node,
    limit: () => node,
    then: (resolve) => resolve({ data: (tables[table] ?? []).filter((r) => filters.every((f) => f(r))), error: null }),
  };
  return node;
};

mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      storage: { from: () => ({ createSignedUrls: async (paths) => signing(paths) }) },
      from: (table) => chain(table),
      rpc: async (name, args) => rpcs[name]?.(args) ?? { data: [], error: null },
    },
  },
});
mock.module("@/integrations/supabase/rpcs", {
  namedExports: {
    callUngeneratedRpc: async (name, args) => rpcs[name]?.(args) ?? { data: [], error: null },
  },
});
mock.module("@/features/people/directory", {
  namedExports: {
    fetchProfileIdentitiesByIds: async (ids) => (tables.profiles ?? []).filter((p) => ids.includes(p.id)),
    matchAvatarByName: () => null,
  },
});

const { mapDbListRows } = await import("@/features/lists/map-list-rows");

const list = (id, extra = {}) => ({
  id, name: `List ${id}`, context: "work", owner_profile_id: "owner", updated_at: "2026-12-06T09:00:00Z",
  description: null, cover_storage_path: null, ...extra,
});

beforeEach(() => {
  tables = {
    profiles: [
      { id: "owner", display_name: "Riya Shah", avatar_url: null },
      { id: "me", display_name: "Arun Rao", avatar_url: null },
    ],
    list_members: [{ list_id: "l1", profile_id: "owner", role: "owner" }],
  };
  rpcs = {
    get_list_overview_counts: ({ p_list_ids }) => ({
      data: p_list_ids.map((id) => ({ list_id: id, thing_count: 2, done_count: 1, in_progress_count: 1 })),
      error: null,
    }),
  };
  signing = async (paths) => ({ data: paths.map((p) => ({ path: p, signedUrl: `https://signed/${p}` })) });
});

test("LIST-015: the web List row counts chat messages from others since my last read", async () => {
  tables.list_members.push({ list_id: "l1", profile_id: "me", role: "collaborator" });
  // Two messages from Riya after my server read mark, one before it, one of my own.
  tables.list_messages = [
    { id: "m1", list_id: "l1", author_profile_id: "owner", sender_profile_id: "owner", created_at: "2026-12-06T08:00:00Z", kind: "text" },
    { id: "m2", list_id: "l1", author_profile_id: "owner", sender_profile_id: "owner", created_at: "2026-12-06T09:30:00Z", kind: "text" },
    { id: "m3", list_id: "l1", author_profile_id: "owner", sender_profile_id: "owner", created_at: "2026-12-06T09:40:00Z", kind: "text" },
    { id: "m4", list_id: "l1", author_profile_id: "me", sender_profile_id: "me", created_at: "2026-12-06T09:45:00Z", kind: "text" },
  ];
  rpcs.my_list_read_state = () => ({ data: [{ list_id: "l1", last_read_at: "2026-12-06T09:00:00Z" }], error: null });
  const [row] = await mapDbListRows({}, "me", [list("l1")]);
  assert.equal(row.unread, 2, "unread should not be hard-coded to 0");
});

test("LIST-058: a viewer who is neither the owner nor a member row is view only on web", async () => {
  const [row] = await mapDbListRows({}, "me", [list("l1")]);
  assert.equal(row.role, "view_only");
});

test("LIST-059: two different members who share a display name are both counted and listed", async () => {
  tables.profiles.push({ id: "p1", display_name: "Priya", avatar_url: null }, { id: "p2", display_name: "Priya", avatar_url: null });
  tables.list_members.push(
    { list_id: "l1", profile_id: "p1", role: "collaborator" },
    { list_id: "l1", profile_id: "p2", role: "view_only" },
  );
  const [row] = await mapDbListRows({}, "owner", [list("l1")]);
  assert.equal(row.memberCount, 3);
  assert.deepEqual(row.members.map((m) => m.profileId).sort(), ["owner", "p1", "p2"]);
});

test("LIST-059: the owner listed again as a member row is still shown once", async () => {
  const [row] = await mapDbListRows({}, "owner", [list("l1")]);
  assert.equal(row.memberCount, 1);
  assert.equal(row.members[0].role, "owner");
});

test("LIST-061: a cover that cannot be signed falls back to no cover and the List still maps", async () => {
  signing = async () => { throw new Error("storage down"); };
  const [row] = await mapDbListRows({}, "owner", [list("l1", { cover_storage_path: "l1/c.png" })]);
  assert.equal(row.coverUrl, null);
  assert.equal(row.name, "List l1");
});

test("LIST-061: a cover path that the signer skips is null, and a signed one is used", async () => {
  signing = async (paths) => ({ data: paths.filter((p) => p !== "l2/missing.png").map((p) => ({ path: p, signedUrl: `https://signed/${p}` })) });
  tables.list_members.push({ list_id: "l2", profile_id: "owner", role: "owner" });
  const rows = await mapDbListRows({}, "owner", [list("l1", { cover_storage_path: "l1/c.png" }), list("l2", { cover_storage_path: "l2/missing.png" })]);
  assert.equal(rows[0].coverUrl, "https://signed/l1/c.png");
  assert.equal(rows[1].coverUrl, null);
});
