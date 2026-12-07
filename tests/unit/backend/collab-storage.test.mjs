// Catalogue 03 storage-policy rows (list-covers, list-chat, hub-files, bucket-note-files) and the
// anon / search_path hardening row, run against the migrated PGlite harness.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness, randomUuid } from "../../support/supabase-rls-harness.mjs";
import { addMember, connect, createList } from "../../support/collab-seed.mjs";

let h, owner, collab, viewer, outsider, removed;
let L, group;

before(async () => {
  h = await createHarness();
  owner = await h.createUser("Olga Storage");
  collab = await h.createUser("Cyrus Storage");
  viewer = await h.createUser("Vera Storage");
  outsider = await h.createUser("Otto Storage");
  removed = await h.createUser("Rita Storage");
  L = await createList(h, owner, "Covers and chat");
  await addMember(h, L, collab, "collaborator", owner.id);
  await addMember(h, L, viewer, "view_only", owner.id);
  await addMember(h, L, removed, "collaborator", owner.id);
  await h.asUser(owner.id, (s) => s.query("SELECT remove_list_member($1, $2)", [L, removed.id]));
  await connect(h, owner, collab);
  await connect(h, owner, viewer);
  group = await h.asUser(owner.id, (s) => s.value("SELECT (create_group('Files group', ARRAY[$1, $2]::uuid[], 'work')).id", [collab.id, viewer.id]));
  await h.asAdmin((s) => s.query("UPDATE public.list_members SET role = 'view_only' WHERE list_id = $1 AND profile_id = $2", [group, viewer.id]));
});
after(async () => {
  await h?.close();
});

const cover = () => `${L}/cover-${randomUuid()}.png`;
const chat = (author) => `${L}/${author.id}/${randomUuid()}-brief.pdf`;
const hubKey = () => `${group}/${randomUuid()}-plan.pdf`;

// ── list-covers ─────────────────────────────────────────────────────────────
test("STOR-001: a person who cannot view the List cannot read its cover objects", async () => {
  const a = await h.storage.access({ user: outsider.id }, "list-covers", cover(), { owner: owner.id });
  assert.equal(a.read, false, "list-covers SELECT should be limited to List viewers");
});

test("STOR-001: a List member can read the cover", async () => {
  const a = await h.storage.access({ user: viewer.id }, "list-covers", cover(), { owner: owner.id });
  assert.equal(a.read, true);
});

test("STOR-002: a person who does not own the List cannot upload a cover under its folder", async () => {
  for (const who of [outsider, collab]) {
    const a = await h.storage.access({ user: who.id }, "list-covers", cover(), { owner: owner.id });
    assert.equal(a.insert, false, `${who.name} should not upload a cover for someone else's List`);
  }
});

test("STOR-002: the List owner can upload, replace and delete the cover", async () => {
  const a = await h.storage.access({ user: owner.id }, "list-covers", cover());
  assert.deepEqual(a, { read: true, insert: true, update: true, delete: true });
});

// ── list-chat ───────────────────────────────────────────────────────────────
test("STOR-004: a person who is not a viewer of the List cannot download its chat attachments", async () => {
  const a = await h.storage.access({ user: outsider.id }, "list-chat", chat(collab), { owner: collab.id });
  assert.equal(a.read, false, "list-chat SELECT should be limited to List viewers");
});

test("STOR-004: a List member can download a chat attachment", async () => {
  const a = await h.storage.access({ user: viewer.id }, "list-chat", chat(collab), { owner: collab.id });
  assert.equal(a.read, true);
});

test("MEM-016: a removed member can no longer read the List's chat attachments or cover", async () => {
  const c = await h.storage.access({ user: removed.id }, "list-chat", chat(collab), { owner: collab.id });
  assert.equal(c.read, false, "list-chat object readable after removal");
  const v = await h.storage.access({ user: removed.id }, "list-covers", cover(), { owner: owner.id });
  assert.equal(v.read, false, "list-covers object readable after removal");
});

test("MEM-016: a removed member's own earlier upload in that List is not readable through storage", async () => {
  const a = await h.storage.access({ user: removed.id }, "list-chat", chat(removed), { owner: removed.id });
  assert.equal(a.read, false);
});

test("STOR-005: nobody can upload under another person's folder in list-chat", async () => {
  const a = await h.storage.access({ user: collab.id }, "list-chat", chat(owner), { owner: owner.id });
  assert.equal(a.insert, false, "the path's author segment should match the uploader");
});

test("STOR-005: a person who cannot post in the List cannot upload chat files for it", async () => {
  const outsiderUpload = await h.storage.access({ user: outsider.id }, "list-chat", chat(outsider));
  assert.equal(outsiderUpload.insert, false, "a non-member uploaded into the List's chat folder");
});

test("CHAT-029: a view-only member cannot upload chat attachments", async () => {
  const a = await h.storage.access({ user: viewer.id }, "list-chat", chat(viewer));
  assert.equal(a.insert, false);
});

test("STOR-005: a collaborator can upload, and delete, their own chat attachment", async () => {
  const a = await h.storage.access({ user: collab.id }, "list-chat", chat(collab));
  assert.equal(a.insert, true);
  assert.equal(a.delete, true);
});

// ── hub-files ───────────────────────────────────────────────────────────────
test("STOR-006: hub-files objects are not readable by people outside the conversation", async () => {
  const a = await h.storage.access({ user: outsider.id }, "hub-files", hubKey(), { owner: collab.id });
  assert.equal(a.read, false);
});

test("STOR-006: hub-files uploads are limited to the conversation's owner and collaborators", async () => {
  const outsiderUpload = await h.storage.access({ user: outsider.id }, "hub-files", hubKey());
  assert.equal(outsiderUpload.insert, false, "a non-party uploaded into the conversation folder");
  const viewerUpload = await h.storage.access({ user: viewer.id }, "hub-files", hubKey());
  assert.equal(viewerUpload.insert, false, "a view-only member uploaded a hub file");
  const collabUpload = await h.storage.access({ user: collab.id }, "hub-files", hubKey());
  assert.equal(collabUpload.insert, true);
});

test("STOR-006: a conversation member can read a hub file", async () => {
  const a = await h.storage.access({ user: viewer.id }, "hub-files", hubKey(), { owner: collab.id });
  assert.equal(a.read, true);
});

// ── bucket-note-files ───────────────────────────────────────────────────────
const noteKey = (who) => `${who.id}/${randomUuid()}/${randomUuid()}-sketch.png`;

test("STOR-007: only the folder owner can read, write or delete bucket-note-files objects", async () => {
  const other = await h.storage.access({ user: outsider.id }, "bucket-note-files", noteKey(owner), { owner: owner.id });
  assert.deepEqual(other, { read: false, insert: false, update: false, delete: false });
  const own = await h.storage.access({ user: owner.id }, "bucket-note-files", noteKey(owner));
  assert.equal(own.read, true);
  assert.equal(own.insert, true);
  assert.equal(own.delete, true);
});

test("NOTE-013: another user cannot read or delete an object under my bucket-note-files folder", async () => {
  const a = await h.storage.access({ user: collab.id }, "bucket-note-files", noteKey(owner), { owner: owner.id });
  assert.equal(a.read, false);
  assert.equal(a.delete, false);
});

test("NOTE-013: the owner can replace (upsert/UPDATE) their own note file", async () => {
  const a = await h.storage.access({ user: owner.id }, "bucket-note-files", noteKey(owner));
  // Decision T-1: bucket-note-files has no UPDATE policy (RLS-147 wins), so an upsert is refused.
  assert.equal(a.update, false, "bucket-note-files has no UPDATE policy, so an upsert fails");
});

// ── Hardening ───────────────────────────────────────────────────────────────
const FEATURE_FUNCTIONS = [
  "create_list", "set_list_description", "set_list_cover", "update_list_metadata", "add_list_member", "add_connected_list_member",
  "change_list_role", "remove_list_member", "list_list_roster", "promote_thing_person_to_list", "list_pending_list_invitations",
  "revoke_list_invitation", "pin_list_message", "create_list_meeting", "cancel_list_meeting", "get_my_upcoming_meetings",
  "mark_list_read", "my_list_read_state", "get_list_overview_counts", "resolve_list_names", "create_bucket", "rename_bucket",
  "delete_bucket", "add_to_bucket", "remove_from_bucket", "set_bucket_pinned", "get_bucket_progress", "get_or_create_dm",
  "create_group", "get_hub_conversation_page", "get_hub_unread_counts", "ring_call", "block_contact", "unblock_contact",
  "list_my_blocks", "list_team_directory", "list_visible_identities", "resolve_profile_identities", "send_contact_request",
  "respond_contact_request", "claim_list_message_push",
];

test("STOR-008: signed-out (anon) callers cannot execute any Lists, Buckets, Team or Calls function", async () => {
  const rows = await h.asAdmin((s) =>
    s.query(
      "SELECT p.oid::regprocedure::text AS fn FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = ANY($1) AND has_function_privilege('anon', p.oid, 'EXECUTE')",
      [FEATURE_FUNCTIONS],
    ),
  );
  assert.deepEqual(rows.map((r) => r.fn), []);
});

test("STOR-008: signed-out (anon) callers cannot execute katalist_priv helpers", async () => {
  // A function is reachable only with USAGE on its schema and EXECUTE on the function.
  const r = await h.asAdmin(async (s) => ({
    usage: await s.value("SELECT has_schema_privilege('anon', 'katalist_priv', 'USAGE')"),
    fns: (await s.query("SELECT p.oid::regprocedure::text AS fn FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'katalist_priv' AND has_function_privilege('anon', p.oid, 'EXECUTE')")).map((x) => x.fn),
  }));
  assert.ok(r.usage === false || r.fns.length === 0, `anon can execute: ${r.fns.join(", ")}`);
  const call = await h.probe("anon", (s) => s.value("SELECT katalist_priv.can_view_list(gen_random_uuid())"));
  assert.match(String(call.error?.message), /permission denied/);
});

test("STOR-008: every SECURITY DEFINER function in public and katalist_priv pins search_path", async () => {
  const rows = await h.asAdmin((s) =>
    s.query(
      "SELECT p.oid::regprocedure::text AS fn FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('public', 'katalist_priv') AND p.prosecdef AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig, '{}')) c WHERE c LIKE 'search_path=%') ORDER BY 1",
    ),
  );
  assert.deepEqual(rows.map((r) => r.fn), []);
});
