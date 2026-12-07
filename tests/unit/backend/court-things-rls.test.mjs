import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";

/**
 * Catalogue 02, Things RLS and function hardening: things SELECT through can_view_thing, no direct
 * writes, anon EXECUTE revoked (20261013230000_narrow_anon_execute.sql), fixed search_path on
 * SECURITY DEFINER functions, thing_activity logging and visibility, and the description guard on
 * terminal Things (20261014140000_thing_description.sql).
 */
let h;
let owner;
let holder;
let collaborator;
let viewer;
let creatorOnly;
let outsider;
let listId;

const connect = async (a, b) => {
  const id = await h.asUser(a.id, (s) => s.value("SELECT (public.send_contact_request($1)).id", [b.id]));
  await h.asUser(b.id, (s) => s.query("SELECT public.respond_contact_request($1, true)", [id]));
};
const toss = (by, title, assignee = null, list = null) =>
  h.asUser(by.id, (s) =>
    s.value("SELECT (public.create_thing($1, $2, NULL, 'work', NULL, NULL, NULL, false, $3)).id", [title, assignee?.actorId ?? null, list]));
const call = (user, sql, params = []) => h.asUser(user.id, (s) => s.query(sql, params));
const refused = async (user, sql, params, pattern) => {
  const r = await h.probe({ user: user.id }, (s) => s.query(sql, params));
  assert.equal(r.ok, false, `expected a refusal matching ${pattern}, but the call succeeded`);
  assert.match(r.error.message, pattern);
};
const sees = (user, id) => h.asUser(user.id, (s) => s.value("SELECT count(*)::int FROM public.things WHERE id = $1", [id]));
const events = (id) => h.asAdmin(async (s) => (await s.query("SELECT event::text AS e FROM public.thing_activity WHERE thing_id = $1", [id])).map((r) => r.e));
const DOC = JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Notes" }] }] });
const revision = (id) => h.asAdmin((s) => s.value("SELECT description_revision FROM public.things WHERE id = $1", [id]));

/** RPCs in this area: Things, Snooze, Catch Up, references and personal Court state. */
const AREA_RPCS = [
  "create_thing", "catch_thing", "catch_and_start", "set_personal_pace", "set_owner_importance", "set_work_status",
  "sort_thing", "cancel_thing", "reopen_thing", "reassign_thing", "set_due", "set_thing_description", "nudge_thing",
  "list_nudgeable_things", "snooze_thing", "unsnooze_thing", "list_catchup_moments", "surface_catchup_moment",
  "add_thing_references", "get_thing_references", "shred_for_me", "restore_for_me", "set_my_court_lane",
];

before(async () => {
  h = await createHarness();
  owner = await h.createUser("Owner");
  holder = await h.createUser("Holder");
  collaborator = await h.createUser("Collaborator");
  viewer = await h.createUser("Viewer");
  creatorOnly = await h.createUser("Creator");
  outsider = await h.createUser("Outsider");
  await connect(owner, holder);
  // add_list_member needs a connection between the owner and each new member (decision T-12).
  await connect(owner, collaborator);
  await connect(owner, viewer);
  listId = await h.asUser(owner.id, (s) => s.value("SELECT (public.create_list('RLS list', 'work', NULL, NULL)).id"));
  await h.asUser(owner.id, async (s) => {
    await s.query("SELECT public.add_list_member($1, $2, 'collaborator')", [listId, collaborator.id]);
    await s.query("SELECT public.add_list_member($1, $2, 'view_only')", [listId, viewer.id]);
  });
});
after(async () => { await h?.close(); });

test("SQL-001: owner, holder and List members see a Thing; an outsider does not", async () => {
  const id = await toss(owner, "Visible to the List", holder, listId);
  for (const [user, expected] of [[owner, 1], [holder, 1], [collaborator, 1], [viewer, 1], [outsider, 0]]) {
    assert.equal(await sees(user, id), expected, user.name);
  }
  const anon = await h.probe("anon", (s) => s.query("SELECT id FROM public.things WHERE id = $1", [id]));
  assert.ok(!anon.ok || anon.result.length === 0, "anon reads nothing");
});

test("SQL-001: a creator who is neither owner nor holder, and is not in the List, gets no row", async () => {
  // No RPC separates creator from owner, so the row is seeded directly as postgres.
  const id = await h.asAdmin((s) =>
    s.value(
      "INSERT INTO public.things (title, creator_actor_id, owner_actor_id, current_assignee_actor_id, context) VALUES ('Creator only', $1, $2, $2, 'work') RETURNING id",
      [creatorOnly.actorId, owner.actorId],
    ));
  assert.equal(await sees(owner, id), 1);
  assert.equal(await sees(creatorOnly, id), 0);
  assert.equal(await sees(outsider, id), 0);
});

test("SQL-002: authenticated cannot insert, update or delete things directly", async () => {
  const id = await toss(owner, "No direct writes", holder);
  const ins = await h.probe({ user: owner.id }, (s) =>
    s.run("INSERT INTO public.things (title, creator_actor_id, owner_actor_id, current_assignee_actor_id, context) VALUES ('Direct', $1, $1, $1, 'work')", [owner.actorId]));
  assert.equal(ins.ok, false, "direct insert is refused");
  for (const user of [owner, holder]) {
    const upd = await h.probe({ user: user.id }, (s) => s.run("UPDATE public.things SET title = 'Hijacked' WHERE id = $1", [id]));
    assert.ok(!upd.ok || upd.result.affectedRows === 0, `${user.name} direct update is refused`);
    const del = await h.probe({ user: user.id }, (s) => s.run("DELETE FROM public.things WHERE id = $1", [id]));
    assert.ok(!del.ok || del.result.affectedRows === 0, `${user.name} direct delete is refused`);
  }
  assert.equal(await h.asAdmin((s) => s.value("SELECT title FROM public.things WHERE id = $1", [id])), "No direct writes");
});

test("SQL-003: anon cannot execute any Thing, Snooze, Catch Up or reference RPC", async () => {
  const rows = await h.asAdmin((s) =>
    s.query(
      "SELECT p.oid::regprocedure::text AS fn, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY($1)",
      [AREA_RPCS],
    ));
  const found = new Set(rows.map((r) => r.fn.split("(")[0].replace(/^public\./, "")));
  assert.deepEqual(AREA_RPCS.filter((n) => !found.has(n)), [], "every RPC in the list exists");
  assert.deepEqual(rows.filter((r) => r.anon).map((r) => r.fn), [], "anon EXECUTE is revoked");
});

test("SQL-004: every SECURITY DEFINER function in this area sets a fixed search_path", async () => {
  const rows = await h.asAdmin((s) =>
    s.query(
      `SELECT p.oid::regprocedure::text AS fn, p.proconfig
         FROM pg_proc p
        WHERE p.prosecdef
          AND p.pronamespace IN ('public'::regnamespace, 'katalist_priv'::regnamespace)
          AND (p.proname = ANY($1) OR p.proname ~ '(thing|snooze|catchup|reference|court|mention)')`,
      [AREA_RPCS],
    ));
  assert.ok(rows.length >= 20, `found ${rows.length} SECURITY DEFINER functions`);
  const missing = rows.filter((r) => !(r.proconfig ?? []).some((c) => c.startsWith("search_path=")));
  assert.deepEqual(missing.map((r) => r.fn), []);
  const mutable = rows.filter((r) => (r.proconfig ?? []).some((c) => c.startsWith("search_path=") && c.includes("$user")));
  assert.deepEqual(mutable.map((r) => r.fn), [], "no search_path relies on $user");
});

test("ACTV-004: create, catch, reassign, sort and description edits each log their event", async () => {
  const id = await toss(owner, "Activity trail", holder);
  await call(owner, "SELECT public.set_thing_description($1, $2::jsonb, $3)", [id, DOC, await revision(id)]);
  await call(holder, "SELECT public.catch_thing($1, NULL)", [id]);
  await call(holder, "SELECT public.reassign_thing($1, $2)", [id, owner.actorId]);
  await call(owner, "SELECT public.catch_thing($1, NULL)", [id]);
  await call(owner, "SELECT public.sort_thing($1)", [id]);
  const got = await events(id);
  for (const e of ["created", "caught", "reassigned", "sorted", "description_updated"]) assert.ok(got.includes(e), `${e} logged (got ${got.join(", ")})`);
});

test("ACTV-004: cancel and reopen each log their event", async () => {
  const id = await toss(owner, "Activity cancel reopen", holder);
  await call(owner, "SELECT public.cancel_thing($1, NULL)", [id]);
  assert.ok((await events(id)).includes("cancelled"));
  await call(owner, "SELECT public.reopen_thing($1)", [id]);
  assert.ok((await events(id)).includes("reopened"));
});

test("ACTV-004: thing_activity is append-only", async () => {
  const id = await toss(owner, "Append only", holder);
  for (const sql of ["UPDATE public.thing_activity SET detail = '{}'::jsonb WHERE thing_id = $1", "DELETE FROM public.thing_activity WHERE thing_id = $1"]) {
    const asPostgres = await h.probe("admin", (s) => s.run(sql, [id]));
    assert.equal(asPostgres.ok, false, `${sql.split(" ")[0]} as postgres`);
    assert.match(asPostgres.error.message, /append-only/);
    const asOwner = await h.probe({ user: owner.id }, (s) => s.run(sql, [id]));
    assert.ok(!asOwner.ok || asOwner.result.affectedRows === 0, `${sql.split(" ")[0]} as the owner`);
  }
  const forged = await h.probe({ user: owner.id }, (s) => s.run("INSERT INTO public.thing_activity (thing_id, actor_id, event) VALUES ($1, $2, 'sorted')", [id, owner.actorId]));
  assert.equal(forged.ok, false, "a forged activity row is refused");
});

test("ACTV-006: outsiders cannot read thing_activity", async () => {
  const id = await toss(owner, "Activity privacy", holder, listId);
  const count = (user) => h.asUser(user.id, (s) => s.value("SELECT count(*)::int FROM public.thing_activity WHERE thing_id = $1", [id]));
  assert.ok((await count(holder)) > 0);
  assert.ok((await count(viewer)) > 0);
  assert.equal(await count(outsider), 0);
  assert.equal(await count(creatorOnly), 0);
});

test("DESC-010: the owner can edit the description of an active Thing", async () => {
  const id = await toss(owner, "Describe me", holder);
  await call(owner, "SELECT public.set_thing_description($1, $2::jsonb, $3)", [id, DOC, await revision(id)]);
  assert.equal(await revision(id), 1);
  await refused(holder, "SELECT public.set_thing_description($1, $2::jsonb, $3)", [id, DOC, 1], /Only the current Thing owner can edit the description/);
});

test("DESC-010: the owner cannot edit the description of a sorted or cancelled Thing", async () => {
  const sorted = await toss(owner, "Describe sorted", holder);
  await call(holder, "SELECT public.catch_thing($1, NULL)", [sorted]);
  await call(holder, "SELECT public.sort_thing($1)", [sorted]);
  const cancelled = await toss(owner, "Describe cancelled", holder);
  await call(owner, "SELECT public.cancel_thing($1, NULL)", [cancelled]);
  for (const id of [sorted, cancelled]) {
    const rev = await revision(id);
    await refused(owner, "SELECT public.set_thing_description($1, $2::jsonb, $3)", [id, DOC, rev], /./);
    assert.equal(await revision(id), rev);
  }
});
