// Catalogue 07 §1 (EDIT): editing and deleting your own content, and what others see afterwards.
// In-memory PGlite with every migration (tests/support/supabase-rls-harness.mjs); never a hosted database.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";

let h, owner, collab, viewer, leaver;
let L;

const errorOf = (r) => (r.ok ? "" : String(r.error?.message ?? r.error));

async function addMember(listId, person, role) {
  await h.asAdmin((s) =>
    s.query(
      "INSERT INTO public.list_members (list_id, profile_id, role, added_by_profile_id) VALUES ($1, $2, $3::list_role, $4) ON CONFLICT (list_id, profile_id) DO UPDATE SET role = EXCLUDED.role",
      [listId, person.id, role, owner.id],
    ),
  );
}
const removeMember = (listId, person) =>
  h.asAdmin((s) => s.query("DELETE FROM public.list_members WHERE list_id = $1 AND profile_id = $2", [listId, person.id]));
const seedMessage = (author, body, extra = {}) =>
  h.asAdmin((s) =>
    s.value(
      "INSERT INTO public.list_messages (list_id, author_profile_id, body, reply_to_message_id) VALUES ($1, $2, $3, $4) RETURNING id",
      [L, author.id, body, extra.replyTo ?? null],
    ),
  );
const seedThing = (title = "Shared Thing") =>
  h.asAdmin((s) =>
    s.value(
      "INSERT INTO public.things (title, creator_actor_id, owner_actor_id, current_assignee_actor_id, list_id, context) VALUES ($1, $2, $2, $2, $3, 'work') RETURNING id",
      [title, owner.actorId, L],
    ),
  );
const seedComment = (thingId, author, body) =>
  h.asAdmin((s) =>
    s.value("INSERT INTO public.thing_comments (thing_id, author_actor_id, body) VALUES ($1, $2, $3) RETURNING id", [thingId, author.actorId, body]),
  );

before(async () => {
  h = await createHarness();
  owner = await h.createUser("Olga Owner");
  collab = await h.createUser("Cyrus Collab");
  viewer = await h.createUser("Vera Viewer");
  leaver = await h.createUser("Lena Leaver");
  L = await h.asUser(owner.id, (s) => s.value("SELECT (public.create_list('Clinic rollout', 'work'::context_kind, NULL, NULL)).id"));
  await addMember(L, collab, "collaborator");
  await addMember(L, viewer, "view_only");
});
after(async () => {
  await h?.close();
});

// ── Chat messages ───────────────────────────────────────────────────────────
test("XC-EDIT-002: the author's body edit is what other members read; id, author and creation time stay", async () => {
  const id = await seedMessage(collab, "Meet at 3");
  const beforeRow = await h.asAdmin((s) => s.one("SELECT created_at, updated_at FROM public.list_messages WHERE id = $1", [id]));
  await new Promise((r) => setTimeout(r, 5));
  const edit = await h.asUser(collab.id, (s) => s.run("UPDATE public.list_messages SET body = 'Meet at 4' WHERE id = $1", [id]));
  assert.equal(edit.affectedRows, 1);
  const seen = await h.asUser(viewer.id, (s) => s.one("SELECT id, body, author_profile_id, created_at, updated_at FROM public.list_messages WHERE id = $1", [id]));
  assert.equal(seen.body, "Meet at 4");
  assert.equal(seen.author_profile_id, collab.id);
  assert.equal(String(seen.created_at), String(beforeRow.created_at));
  assert.ok(new Date(seen.updated_at) > new Date(beforeRow.updated_at), "XC-EDIT-015: updated_at moves forward on edit");
});

test("XC-EDIT-003: a member removed from the List cannot edit their old message", async () => {
  await addMember(L, leaver, "collaborator");
  const id = await seedMessage(leaver, "I was here");
  await removeMember(L, leaver);
  const r = await h.probe({ user: leaver.id }, (s) => s.run("UPDATE public.list_messages SET body = 'rewritten after leaving' WHERE id = $1", [id]));
  assert.ok(!r.ok || r.result.affectedRows === 0, "someone who can no longer see the List rewrote its history");
});

test("XC-EDIT-003: a member removed from the List cannot delete their old message", async () => {
  await addMember(L, leaver, "collaborator");
  const id = await seedMessage(leaver, "Keep this decision");
  await removeMember(L, leaver);
  const r = await h.probe({ user: leaver.id }, (s) => s.run("DELETE FROM public.list_messages WHERE id = $1", [id]));
  assert.ok(!r.ok || r.result.affectedRows === 0, "someone who can no longer see the List deleted its history");
});

test("XC-EDIT-004: other members (owner, collaborator, view-only) cannot edit or delete someone else's message", async () => {
  const id = await seedMessage(collab, "Mine");
  for (const who of [owner, viewer]) {
    const upd = await h.probe({ user: who.id }, (s) => s.run("UPDATE public.list_messages SET body = 'hijacked' WHERE id = $1", [id]));
    assert.ok(!upd.ok || upd.result.affectedRows === 0, `${who.name} edited someone else's message`);
    const del = await h.probe({ user: who.id }, (s) => s.run("DELETE FROM public.list_messages WHERE id = $1", [id]));
    assert.ok(!del.ok || del.result.affectedRows === 0, `${who.name} deleted someone else's message`);
  }
  const body = await h.asAdmin((s) => s.value("SELECT body FROM public.list_messages WHERE id = $1", [id]));
  assert.equal(body, "Mine");
});

test("XC-EDIT-005: when the author hard-deletes a message, a reply to it survives", async () => {
  const parent = await seedMessage(collab, "Original question");
  const reply = await seedMessage(owner, "An answer", { replyTo: parent });
  const r = await h.probe({ user: collab.id }, async (s) => {
    const del = await s.run("DELETE FROM public.list_messages WHERE id = $1", [parent]);
    const left = await s.query("SELECT id FROM public.list_messages WHERE id = $1", [reply]);
    return { deleted: del.affectedRows, replyLeft: left.length };
  });
  assert.equal(r.ok, true, errorOf(r));
  assert.equal(r.result.deleted, 1, "the author can delete their own message");
  assert.equal(r.result.replyLeft, 1, "deleting a message must not delete or block the replies to it");
});

// ── Thing comments ──────────────────────────────────────────────────────────
test("XC-EDIT-007: the author's comment edit is what other viewers read; Thing, author and time are fixed", async () => {
  const thingId = await seedThing();
  const c = await seedComment(thingId, collab, "Draft is ready");
  const edit = await h.asUser(collab.id, (s) => s.run("UPDATE public.thing_comments SET body = 'Draft v2 is ready' WHERE id = $1", [c]));
  assert.equal(edit.affectedRows, 1);
  const seen = await h.asUser(viewer.id, (s) => s.one("SELECT body FROM public.thing_comments WHERE id = $1", [c]));
  assert.equal(seen.body, "Draft v2 is ready");
  const other = await seedThing("Another");
  const move = await h.probe({ user: collab.id }, (s) => s.run("UPDATE public.thing_comments SET thing_id = $2 WHERE id = $1", [c, other]));
  assert.equal(move.ok, false, "a comment cannot move to another Thing");
});

test("XC-EDIT-008: a comment author who lost access to the Thing cannot edit the comment", async () => {
  await addMember(L, leaver, "collaborator");
  const thingId = await seedThing("Budget review");
  const c = await seedComment(thingId, leaver, "Approved");
  await removeMember(L, leaver);
  const visible = await h.asUser(leaver.id, (s) => s.query("SELECT id FROM public.things WHERE id = $1", [thingId]));
  assert.equal(visible.length, 0, "control: the leaver can no longer see the Thing");
  const r = await h.probe({ user: leaver.id }, (s) => s.run("UPDATE public.thing_comments SET body = 'Rejected' WHERE id = $1", [c]));
  assert.ok(!r.ok || r.result.affectedRows === 0, "someone who cannot see the Thing rewrote its discussion");
});

test("XC-EDIT-009: a comment soft-deleted by its author is not readable by other viewers", async () => {
  const thingId = await seedThing();
  const c = await seedComment(thingId, collab, "Password is hunter2");
  const del = await h.asUser(collab.id, (s) => s.run("UPDATE public.thing_comments SET deleted_at = now() WHERE id = $1", [c]));
  assert.equal(del.affectedRows, 1, "the author can soft-delete");
  const rows = await h.asUser(viewer.id, (s) => s.query("SELECT body FROM public.thing_comments WHERE id = $1", [c]));
  assert.ok(rows.length === 0 || rows[0].body === "", `deleted comment body is still readable: ${JSON.stringify(rows)}`);
});

test("XC-EDIT-010: nobody can hard-delete a comment, not even its author", async () => {
  const thingId = await seedThing();
  const c = await seedComment(thingId, collab, "Stays in history");
  for (const who of [collab, owner]) {
    const r = await h.probe({ user: who.id }, (s) => s.run("DELETE FROM public.thing_comments WHERE id = $1", [c]));
    assert.ok(!r.ok || r.result.affectedRows === 0, `${who.name} hard-deleted a comment`);
  }
});

test("XC-EDIT-011: another viewer cannot edit someone else's comment", async () => {
  const thingId = await seedThing();
  const c = await seedComment(thingId, collab, "Original");
  for (const who of [owner, viewer]) {
    const r = await h.probe({ user: who.id }, (s) => s.run("UPDATE public.thing_comments SET body = 'Changed' WHERE id = $1", [c]));
    assert.ok(!r.ok || r.result.affectedRows === 0, `${who.name} edited someone else's comment`);
  }
});

// ── Things ─────────────────────────────────────────────────────────────────
test("XC-EDIT-012: a Thing's title cannot be changed directly, even by its owner (no UPDATE policy, no rename RPC)", async () => {
  const thingId = await seedThing("Original title");
  const r = await h.probe({ user: owner.id }, (s) => s.run("UPDATE public.things SET title = 'Renamed' WHERE id = $1", [thingId]));
  assert.ok(!r.ok || r.result.affectedRows === 0);
  const title = await h.asAdmin((s) => s.value("SELECT title FROM public.things WHERE id = $1", [thingId]));
  assert.equal(title, "Original title");
});

test("XC-EDIT-013: a Thing's reference number never changes, even for postgres", async () => {
  const thingId = await seedThing();
  const r = await h.probe("admin", (s) => s.run("UPDATE public.things SET reference_number = reference_number + 1000 WHERE id = $1", [thingId]));
  assert.equal(r.ok, false);
  assert.match(errorOf(r), /reference number is immutable/);
});

test("XC-EDIT-014: Thing activity, nudges and private activity are append-only for every role", async () => {
  const thingId = await seedThing("Has history");
  // Create some history through the real RPC path.
  await h.asUser(owner.id, (s) => s.query("SELECT public.set_due($1, now() + interval '2 days', false)", [thingId]));
  for (const table of ["thing_activity", "nudges", "private_activity"]) {
    for (const sql of [`UPDATE public.${table} SET created_at = created_at`, `DELETE FROM public.${table}`]) {
      const r = await h.probe("admin", (s) => s.run(sql));
      const rows = r.ok ? r.result.affectedRows : 0;
      assert.ok(!r.ok || rows === 0, `${sql} succeeded on ${rows} rows`);
    }
  }
  const count = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.thing_activity WHERE thing_id = $1", [thingId]));
  assert.ok(count >= 1, "control: the set_due call wrote at least one activity row");
});
