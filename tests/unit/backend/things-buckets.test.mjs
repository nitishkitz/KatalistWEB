// Catalogue 05, sections A4/A5 and A10/A12 (Things, Court, attachments, Buckets, notes, snooze).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { connect, createHarness, errorOf, makeList, makeThing, userWithoutActor } from "./_fixtures.mjs";
import { randomUuid } from "../../support/supabase-rls-harness.mjs";

let h;
before(async () => {
  h = await createHarness();
});
after(async () => h?.close());

/** Stages an uploaded file the way the Storage API would before reserve_thing_attachment runs. */
async function staged(owner, thingClient, name = "a.pdf") {
  const key = `staging/${owner.id}/${thingClient}/${name}`;
  await h.storage.putObject("thing-attachments", key, { owner: owner.id, metadata: { size: 10, mimetype: "application/pdf" } });
  return key;
}

async function sortedThing(owner, opts = {}) {
  const id = await caughtThing(owner, opts);
  await h.asUser(owner.id, (s) => s.query("SELECT sort_thing($1)", [id]));
  return id;
}

async function caughtThing(owner, opts = {}) {
  const id = await makeThing(h, owner, opts);
  await h.asUser(owner.id, (s) => s.query("SELECT catch_thing($1, 'now')", [id]));
  return id;
}

// ---------------- A5 Things tables ----------------

test("RLS-060: owner, assignee and List member see a Thing; an outsider does not", async () => {
  const o = await h.createUser("T60 Owner");
  const a = await h.createUser("T60 Assignee");
  const m = await h.createUser("T60 Member");
  const x = await h.createUser("T60 Outsider");
  await connect(h, o, a);
  const list = await makeList(h, o, [[m, "view_only"]]);
  const t = await makeThing(h, o, { listId: list, assignee: a });
  for (const u of [o, a, m]) assert.equal((await h.asUser(u.id, (s) => s.query("SELECT id FROM public.things WHERE id = $1", [t]))).length, 1, u.name);
  assert.equal((await h.asUser(x.id, (s) => s.query("SELECT id FROM public.things WHERE id = $1", [t]))).length, 0);
});

test("RLS-061: clients cannot INSERT, UPDATE or DELETE things directly", async () => {
  const o = await h.createUser("T61 Owner");
  const t = await makeThing(h, o);
  for (const sql of [
    ["INSERT INTO public.things (title, creator_actor_id, owner_actor_id, current_assignee_actor_id, context) VALUES ('x', $1, $1, $1, 'work')", [o.actorId]],
    ["UPDATE public.things SET title = 'direct' WHERE id = $1", [t]],
    ["DELETE FROM public.things WHERE id = $1", [t]],
  ]) {
    const r = await h.probe({ user: o.id }, (s) => s.run(...sql));
    // Refusal may surface as a privilege error, an RLS error, or (for UPDATE/DELETE under RLS) zero rows touched.
    const refused = !r.ok ? /permission denied|row-level security/.test(r.error.message) : r.result.affectedRows === 0;
    assert.ok(refused, `${sql[0]} -> ${r.ok ? `${r.result.affectedRows} rows` : r.error.message}`);
  }
  assert.equal(await h.asAdmin((s) => s.value("SELECT title FROM public.things WHERE id = $1", [t])), "Test Thing");
});

test("RLS-062: a cancelled Thing is frozen for every role, service_role included", async () => {
  const o = await h.createUser("T62 Owner");
  const t = await makeThing(h, o);
  await h.asUser(o.id, (s) => s.query("SELECT cancel_thing($1, 'done')", [t]));
  const r = await h.probe("service", (s) => s.run("UPDATE public.things SET title = 'changed' WHERE id = $1", [t]));
  assert.equal(r.ok, false);
  assert.match(r.error.message, /can no longer change/);
});

test("RLS-063: id, creator, owner and created_at of a Thing are immutable", async () => {
  const o = await h.createUser("T63 Owner");
  const b = await h.createUser("T63 B");
  const t = await makeThing(h, o);
  for (const [col, val] of [["owner_actor_id", b.actorId], ["creator_actor_id", b.actorId], ["created_at", "2000-01-01"]]) {
    const r = await h.probe("admin", (s) => s.run(`UPDATE public.things SET ${col} = $1 WHERE id = $2`, [val, t]));
    assert.equal(r.ok, false, col);
  }
});

test("RLS-064: thing_assignments identity fields are immutable and rows cannot be deleted", async () => {
  const o = await h.createUser("T64 Owner");
  const a = await h.createUser("T64 Assignee");
  const b = await h.createUser("T64 Other");
  await connect(h, o, a);
  const t = await makeThing(h, o, { assignee: a });
  assert.ok((await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.thing_assignments WHERE thing_id = $1", [t]))) >= 1, "an assignment row exists");
  const upd = await h.probe("admin", (s) => s.run("UPDATE public.thing_assignments SET assignee_actor_id = $2 WHERE thing_id = $1", [t, b.actorId]));
  assert.match(errorOf(upd) ?? "", /immutable/);
  const del = await h.probe("admin", (s) => s.run("DELETE FROM public.thing_assignments WHERE thing_id = $1", [t]));
  assert.match(errorOf(del) ?? "", /cannot be deleted/);
  const client = await h.probe({ user: o.id }, (s) => s.run("UPDATE public.thing_assignments SET ended_reason = 'x' WHERE thing_id = $1", [t]));
  assert.ok(!client.ok || client.result.affectedRows === 0, "clients cannot write assignment rows");
});

test("RLS-065: thing_activity and nudges are append-only", async () => {
  const o = await h.createUser("T65 Owner");
  const a = await h.createUser("T65 A");
  await connect(h, o, a);
  const t = await makeThing(h, o, { assignee: a });
  await h.asUser(o.id, (s) => s.query("SELECT nudge_thing($1)", [t]));
  for (const table of ["thing_activity", "nudges"]) {
    const upd = await h.probe("admin", (s) => s.run(`UPDATE public.${table} SET created_at = now() WHERE thing_id = $1`, [t]));
    assert.equal(upd.ok, false, `${table} update`);
    const del = await h.probe("admin", (s) => s.run(`DELETE FROM public.${table} WHERE thing_id = $1`, [t]));
    assert.equal(del.ok, false, `${table} delete`);
  }
});

test("RLS-066: a viewer cannot insert a comment as another actor", async () => {
  const o = await h.createUser("T66 Owner");
  const m = await h.createUser("T66 Member");
  const list = await makeList(h, o, [[m, "collaborator"]]);
  const t = await makeThing(h, o, { listId: list });
  const r = await h.probe({ user: m.id }, (s) => s.query("INSERT INTO public.thing_comments (thing_id, author_actor_id, body) VALUES ($1, $2, 'forged')", [t, o.actorId]));
  assert.equal(r.ok, false);
  assert.match(r.error.message, /row-level security/);
});

test("RLS-067: a comment author cannot move the comment or re-point mentions/references after insert (B-08)", async () => {
  const o = await h.createUser("T67 Owner");
  const x = await h.createUser("T67 Outsider");
  const t = await makeThing(h, o);
  const other = await makeThing(h, o, { title: "Other" });
  const xThing = await makeThing(h, x, { title: "Outsider private" });
  const c = await h.asUser(o.id, (s) => s.value("INSERT INTO public.thing_comments (thing_id, author_actor_id, body) VALUES ($1, $2, 'hello') RETURNING id", [t, o.actorId]));
  const move = await h.probe({ user: o.id }, (s) => s.run("UPDATE public.thing_comments SET thing_id = $1 WHERE id = $2", [other, c]));
  assert.equal(move.ok, false, "thing_id is immutable");
  const mention = await h.probe({ user: o.id }, (s) => s.run("UPDATE public.thing_comments SET mention_ids = $1::uuid[] WHERE id = $2", [[x.id], c]));
  assert.ok(!mention.ok || mention.result.affectedRows === 0, "mentions of someone without access must be rejected on update");
  const ref = await h.probe({ user: o.id }, (s) => s.run("UPDATE public.thing_comments SET thing_reference_ids = $1::uuid[] WHERE id = $2", [[xThing], c]));
  assert.ok(!ref.ok || ref.result.affectedRows === 0, "references to an invisible Thing must be rejected on update");
});

test("RLS-069: pending attachments are hidden from other viewers and attachments are not client-writable", async () => {
  const o = await h.createUser("T69 Owner");
  const m = await h.createUser("T69 Member");
  const list = await makeList(h, o, [[m, "collaborator"]]);
  const t = await makeThing(h, o, { listId: list });
  await h.asAdmin((s) =>
    s.query("INSERT INTO public.thing_attachments (thing_id, uploaded_by_actor_id, client_id, staging_key, file_name, mime_type, byte_size, status) VALUES ($1, $2, gen_random_uuid(), 'staging/x', 'a.pdf', 'application/pdf', 10, 'pending')", [t, o.actorId]),
  );
  assert.equal((await h.asUser(m.id, (s) => s.query("SELECT 1 FROM public.thing_attachments WHERE thing_id = $1", [t]))).length, 0);
  const ins = await h.probe({ user: o.id }, (s) => s.query("INSERT INTO public.thing_attachments (thing_id, uploaded_by_actor_id, client_id, staging_key, file_name, mime_type, byte_size, status) VALUES ($1, $2, gen_random_uuid(), 'staging/y', 'b.pdf', 'application/pdf', 1, 'ready')", [t, o.actorId]));
  assert.equal(ins.ok, false);
});

test("RLS-073: thing_references are hidden from non-viewers", async () => {
  const o = await h.createUser("T73 Owner");
  const x = await h.createUser("T73 X");
  const t = await makeThing(h, o);
  const src = await makeThing(h, o, { title: "Source" });
  await h.asUser(o.id, (s) => s.query("SELECT add_thing_references($1, $2::uuid[])", [t, [src]]));
  assert.equal((await h.asUser(x.id, (s) => s.query("SELECT 1 FROM public.thing_references"))).length, 0);
});

// ---------------- A10 Thing RPCs ----------------

test("RPC-001: create_thing refuses a caller without an actor and a blank title", async () => {
  const ghost = await userWithoutActor(h, "R01 Ghost");
  const r = await h.probe({ user: ghost.id }, (s) => s.query("SELECT create_thing('x')"));
  assert.match(errorOf(r), /not authenticated/);
  const o = await h.createUser("R01 Owner");
  const blank = await h.probe({ user: o.id }, (s) => s.query("SELECT create_thing('   ')"));
  assert.match(errorOf(blank), /needs a title/);
});

test("RPC-002: create_thing in a List where the caller is view_only, or in an archived List, is refused", async () => {
  const o = await h.createUser("R02 Owner");
  const v = await h.createUser("R02 Viewer");
  const list = await makeList(h, o, [[v, "view_only"]]);
  const r = await h.probe({ user: v.id }, (s) => s.query("SELECT create_thing('x', null, null, null, null, 'now', null, false, $1)", [list]));
  assert.match(errorOf(r), /cannot create a Thing in that List/);
  await h.asAdmin((s) => s.query("UPDATE public.lists SET archived_at = now() WHERE id = $1", [list]));
  const archived = await h.probe({ user: o.id }, (s) => s.query("SELECT create_thing('x', null, null, null, null, 'now', null, false, $1)", [list]));
  assert.match(errorOf(archived), /cannot create a Thing in that List/);
});

test("RPC-004: a List collaborator without an actor row cannot change the owner's Thing through any status RPC (B-04)", async () => {
  const o = await h.createUser("R04 Owner");
  const ghost = await h.createUser("R04 Ghost");
  const list = await makeList(h, o, [[ghost, "collaborator"]]);
  await h.asAdmin((s) => s.exec(`ALTER TABLE public.actors DISABLE TRIGGER USER; DELETE FROM public.actors WHERE profile_id = '${ghost.id}'; ALTER TABLE public.actors ENABLE TRIGGER USER;`));
  const t = await caughtThing(o, { listId: list });
  const calls = {
    cancel_thing: "SELECT cancel_thing($1, 'x')",
    set_due: "SELECT set_due($1, now() + interval '2 days', false)",
    set_owner_importance: "SELECT set_owner_importance($1, 'later')",
    sort_thing: "SELECT sort_thing($1)",
    set_personal_pace: "SELECT set_personal_pace($1, 'later')",
    set_work_status: "SELECT set_work_status($1, 'under_progress')",
    reopen_thing: "SELECT reopen_thing($1)",
  };
  const allowed = [];
  for (const [name, sql] of Object.entries(calls)) {
    const r = await h.probe({ user: ghost.id }, (s) => s.query(sql, [t]));
    if (r.ok) allowed.push(name);
  }
  assert.deepEqual(allowed, [], "every RPC must refuse a caller with no actor");
});

test("RPC-007: set_work_status before Catch is refused; repeating the same status is idempotent", async () => {
  const o = await h.createUser("R07 Owner");
  const t = await makeThing(h, o);
  const r = await h.probe({ user: o.id }, (s) => s.query("SELECT set_work_status($1, 'under_progress')", [t]));
  assert.match(errorOf(r), /Catch the Thing before/);
  await h.asUser(o.id, (s) => s.query("SELECT catch_thing($1, 'now')", [t]));
  await h.asUser(o.id, (s) => s.query("SELECT set_work_status($1, 'under_progress')", [t]));
  const again = await h.probe({ user: o.id }, (s) => s.value("SELECT (set_work_status($1, 'under_progress')).work_status::text", [t]));
  assert.equal(again.ok, true);
  assert.equal(again.result, "under_progress");
});

test("RPC-008: sort_thing on an already sorted Thing raises 'already sorted'", async () => {
  const o = await h.createUser("R08 Owner");
  const t = await caughtThing(o);
  await h.asUser(o.id, (s) => s.query("SELECT sort_thing($1)", [t]));
  const r = await h.probe({ user: o.id }, (s) => s.query("SELECT sort_thing($1)", [t]));
  assert.match(errorOf(r), /already sorted/i);
});

test("RPC-009: Personal Pace cannot be cleared once caught", async () => {
  const o = await h.createUser("R09 Owner");
  const t = await caughtThing(o);
  const r = await h.probe({ user: o.id }, (s) => s.query("SELECT set_personal_pace($1, NULL)", [t]));
  assert.match(errorOf(r), /cannot be cleared/);
});

test("RPC-011: the owner can reopen a cancelled Thing (B-11)", async () => {
  const o = await h.createUser("R11 Owner");
  const t = await makeThing(h, o);
  await h.asUser(o.id, (s) => s.query("SELECT cancel_thing($1, 'x')", [t]));
  const r = await h.probe({ user: o.id }, (s) => s.value("SELECT (reopen_thing($1)).work_status::text", [t]));
  assert.equal(errorOf(r), null);
  assert.equal(r.result, "not_started");
});

test("RPC-015: get_thing_references returns nothing to a non-viewer", async () => {
  const o = await h.createUser("R15 Owner");
  const x = await h.createUser("R15 X");
  const t = await makeThing(h, o);
  const src = await makeThing(h, o, { title: "src" });
  await h.asUser(o.id, (s) => s.query("SELECT add_thing_references($1, $2::uuid[])", [t, [src]]));
  const r = await h.probe({ user: x.id }, (s) => s.query("SELECT * FROM get_thing_references($1)", [t]));
  assert.ok(!r.ok || r.result.length === 0);
});

test("RPC-016: reserve_thing_attachment enforces the caller's staging prefix, the 5-file limit, and is idempotent per client id", async () => {
  const o = await h.createUser("R16 Owner");
  const b = await h.createUser("R16 B");
  const t = await makeThing(h, o);
  const client = randomUuid();
  const bad = await h.probe({ user: o.id }, (s) => s.query("SELECT reserve_thing_attachment($1, $2, $3, 'a.pdf')", [t, client, `staging/${b.id}/${client}/a.pdf`]));
  assert.match(errorOf(bad), /invalid staging key/);
  const dots = await h.probe({ user: o.id }, (s) => s.query("SELECT reserve_thing_attachment($1, $2, $3, 'a.pdf')", [t, client, `staging/${o.id}/${client}/../a.pdf`]));
  assert.match(errorOf(dots), /invalid staging key/);
  const key = await staged(o, client);
  const first = await h.asUser(o.id, (s) => s.value("SELECT (reserve_thing_attachment($1, $2, $3, 'a.pdf')).id", [t, client, key]));
  const again = await h.asUser(o.id, (s) => s.value("SELECT (reserve_thing_attachment($1, $2, $3, 'a.pdf')).id", [t, client, key]));
  assert.equal(again, first, "same client id returns the same reservation");
  for (let i = 0; i < 4; i++) {
    const c = randomUuid();
    const k = await staged(o, c, "f.pdf");
    await h.asUser(o.id, (s) => s.query("SELECT reserve_thing_attachment($1, $2, $3, 'f.pdf')", [t, c, k]));
  }
  const c6 = randomUuid();
  const k6 = await staged(o, c6, "f.pdf");
  const sixth = await h.probe({ user: o.id }, (s) => s.query("SELECT reserve_thing_attachment($1, $2, $3, 'f.pdf')", [t, c6, k6]));
  assert.match(errorOf(sixth), /attachment limit/);
});

test("RPC-017: complete_thing_attachment requires the stored object, then the file is ready and visible to viewers", async () => {
  const o = await h.createUser("R17 Owner");
  const m = await h.createUser("R17 Member");
  const list = await makeList(h, o, [[m, "collaborator"]]);
  const t = await makeThing(h, o, { listId: list });
  const client = randomUuid();
  const key = await staged(o, client);
  const row = await h.asUser(o.id, (s) => s.one("SELECT (reserve_thing_attachment($1, $2, $3, 'a.pdf')).*", [t, client, key]));
  const missing = await h.probe({ user: o.id }, (s) => s.query("SELECT complete_thing_attachment($1, $2)", [row.id, row.storage_key]));
  assert.match(errorOf(missing), /attachment missing/);
  await h.storage.putObject("thing-attachments", row.storage_key, { owner: o.id });
  const done = await h.asUser(o.id, (s) => s.value("SELECT (complete_thing_attachment($1, $2)).status::text", [row.id, row.storage_key]));
  assert.equal(done, "ready");
  assert.equal((await h.asUser(m.id, (s) => s.query("SELECT 1 FROM public.thing_attachments WHERE id = $1", [row.id]))).length, 1);
});

test("RPC-018: abandon_pending_attachment by someone who did not reserve it affects nothing", async () => {
  const o = await h.createUser("R18 Owner");
  const m = await h.createUser("R18 Member");
  const list = await makeList(h, o, [[m, "collaborator"]]);
  const t = await makeThing(h, o, { listId: list });
  const client = randomUuid();
  const key = await staged(o, client);
  await h.asUser(o.id, (s) => s.query("SELECT reserve_thing_attachment($1, $2, $3, 'a.pdf')", [t, client, key]));
  await h.probe({ user: m.id }, (s) => s.query("SELECT abandon_pending_attachment($1, $2, $3)", [t, client, key]));
  assert.equal(await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.thing_attachments WHERE client_id = $1", [client])), 1);
});

test("RPC-021: doorman_mark_presented and dismiss_breakthrough refuse non-viewers and are idempotent", async () => {
  const o = await h.createUser("R21 Owner");
  const x = await h.createUser("R21 X");
  const t = await makeThing(h, o);
  for (const sql of ["SELECT doorman_mark_presented($1)", "SELECT dismiss_breakthrough($1)"]) {
    assert.equal((await h.probe({ user: x.id }, (s) => s.query(sql, [t]))).ok, false, sql);
    await h.asUser(o.id, (s) => s.query(sql, [t]));
    await h.asUser(o.id, (s) => s.query(sql, [t]));
  }
  assert.equal(await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.doorman_state WHERE thing_id = $1", [t])), 1);
});

test("RPC-022: assign_thing behaves like reassign_thing (owner hands to a connected user)", async () => {
  const o = await h.createUser("R22 Owner");
  const a = await h.createUser("R22 A");
  await connect(h, o, a);
  const t = await makeThing(h, o);
  const assignee = await h.asUser(o.id, (s) => s.value("SELECT (assign_thing($1, $2)).current_assignee_actor_id", [t, a.actorId]));
  assert.equal(assignee, a.actorId);
  const x = await h.createUser("R22 X");
  const r = await h.probe({ user: x.id }, (s) => s.query("SELECT assign_thing($1, $2)", [t, x.actorId]));
  assert.equal(r.ok, false);
});

// ---------------- A4 Buckets / notes ----------------

async function bucket(owner, name = "B") {
  return h.asUser(owner.id, (s) => s.value("SELECT (create_bucket($1, 'work')).id", [name]));
}
async function note(owner, bucketId) {
  return h.asUser(owner.id, (s) => s.value("INSERT INTO public.bucket_notes (bucket_id, author_profile_id, title) VALUES ($1, $2, 'n') RETURNING id", [bucketId, owner.id]));
}

test("RLS-040: another user cannot see or change someone's Bucket", async () => {
  const a = await h.createUser("B40 A");
  const b = await h.createUser("B40 B");
  const id = await bucket(a);
  assert.equal((await h.asUser(b.id, (s) => s.query("SELECT 1 FROM public.buckets WHERE id = $1", [id]))).length, 0);
  assert.equal((await h.asUser(b.id, (s) => s.run("UPDATE public.buckets SET name = 'x' WHERE id = $1", [id]))).affectedRows, 0);
  assert.equal((await h.asUser(b.id, (s) => s.run("DELETE FROM public.buckets WHERE id = $1", [id]))).affectedRows, 0);
});

test("RLS-041: bucket_items are hidden from other users", async () => {
  const a = await h.createUser("B41 A");
  const b = await h.createUser("B41 B");
  const id = await bucket(a);
  const t = await makeThing(h, a);
  await h.asUser(a.id, (s) => s.query("SELECT add_to_bucket($1, $2)", [id, t]));
  assert.equal((await h.asUser(b.id, (s) => s.query("SELECT 1 FROM public.bucket_items WHERE bucket_id = $1", [id]))).length, 0);
});

test("RLS-042: a note cannot be inserted into someone else's Bucket", async () => {
  const a = await h.createUser("B42 A");
  const b = await h.createUser("B42 B");
  const theirs = await bucket(b);
  const r = await h.probe({ user: a.id }, (s) => s.query("INSERT INTO public.bucket_notes (bucket_id, author_profile_id, title) VALUES ($1, $2, 'x')", [theirs, a.id]));
  assert.equal(r.ok, false);
});

test("RLS-043: a note cannot be moved into a Bucket the author does not own (B-15)", async () => {
  const a = await h.createUser("B43 A");
  const b = await h.createUser("B43 B");
  const mine = await bucket(a);
  const theirs = await bucket(b);
  const n = await note(a, mine);
  const r = await h.probe({ user: a.id }, (s) => s.run("UPDATE public.bucket_notes SET bucket_id = $1 WHERE id = $2", [theirs, n]));
  assert.ok(!r.ok || r.result.affectedRows === 0);
});

test("RLS-044: a note cannot link a Thing the author cannot see", async () => {
  const a = await h.createUser("B44 A");
  const x = await h.createUser("B44 X");
  const n = await note(a, await bucket(a));
  const hidden = await makeThing(h, x);
  const r = await h.probe({ user: a.id }, (s) => s.query("INSERT INTO public.bucket_note_links (note_id, thing_id, target_kind, target_id) VALUES ($1, $2, 'thing', $2)", [n, hidden]));
  assert.equal(r.ok, false);
});

test("RLS-045 CONTRACT-005: re-upserting an existing bucket_note_links row (client onConflict) succeeds as a no-op (B-16)", async () => {
  const a = await h.createUser("B45 A");
  const n = await note(a, await bucket(a));
  const t = await makeThing(h, a);
  const upsert = "INSERT INTO public.bucket_note_links (note_id, thing_id, list_id, target_kind, target_id, relation) VALUES ($1, $2, null, 'thing', $2, 'reference') ON CONFLICT (note_id, target_kind, target_id, relation) DO UPDATE SET thing_id = EXCLUDED.thing_id, list_id = EXCLUDED.list_id";
  await h.asUser(a.id, (s) => s.query(upsert, [n, t]));
  const again = await h.probe({ user: a.id }, (s) => s.query(upsert, [n, t]));
  assert.equal(errorOf(again), null);
});

test("RLS-046: a note attachment cannot be re-pointed to another note (B-15)", async () => {
  const a = await h.createUser("B46 A");
  const b = await h.createUser("B46 B");
  const mine = await note(a, await bucket(a));
  const theirs = await note(b, await bucket(b));
  const att = await h.asUser(a.id, (s) =>
    s.value("INSERT INTO public.bucket_note_attachments (note_id, owner_profile_id, storage_path, file_name, byte_size) VALUES ($1, $2, $3, 'a.png', 1) RETURNING id", [mine, a.id, `${a.id}/${mine}/a.png`]),
  );
  const r = await h.probe({ user: a.id }, (s) => s.run("UPDATE public.bucket_note_attachments SET note_id = $1 WHERE id = $2", [theirs, att]));
  assert.ok(!r.ok || r.result.affectedRows === 0);
});

test("RLS-047: private_activity is append-only", async () => {
  const a = await h.createUser("B47 A");
  const t = await sortedThing(a);
  await h.asUser(a.id, (s) => s.query("SELECT shred_for_me('thing', $1)", [t]));
  const n = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.private_activity WHERE profile_id = $1", [a.id]));
  assert.ok(n >= 1, "shred wrote private activity");
  assert.equal((await h.probe("admin", (s) => s.run("UPDATE public.private_activity SET detail = 'x' WHERE profile_id = $1", [a.id]))).ok, false);
  assert.equal((await h.probe("admin", (s) => s.run("DELETE FROM public.private_activity WHERE profile_id = $1", [a.id]))).ok, false);
});

test("RLS-048: profile_object_state and doorman_state rows are private to their profile", async () => {
  const a = await h.createUser("B48 A");
  const b = await h.createUser("B48 B");
  const t = await sortedThing(a);
  await h.asUser(a.id, (s) => s.query("SELECT shred_for_me('thing', $1)", [t]));
  await h.asUser(a.id, (s) => s.query("SELECT doorman_mark_presented($1)", [t]));
  assert.equal((await h.asUser(b.id, (s) => s.query("SELECT 1 FROM public.profile_object_state"))).length, 0);
  assert.equal((await h.asUser(b.id, (s) => s.query("SELECT 1 FROM public.doorman_state"))).length, 0);
});

// ---------------- A12 Bucket / snooze RPCs ----------------

test("RPC-060: create_bucket needs a session; rename, delete and pin by a non-owner change nothing", async () => {
  assert.equal((await h.probe("anon", (s) => s.query("SELECT create_bucket('x', 'work')"))).ok, false);
  const a = await h.createUser("R60 A");
  const b = await h.createUser("R60 B");
  const id = await bucket(a, "Original");
  await h.probe({ user: b.id }, (s) => s.query("SELECT rename_bucket($1, 'Hijacked')", [id]));
  await h.probe({ user: b.id }, (s) => s.query("SELECT set_bucket_pinned($1, true)", [id]));
  await h.probe({ user: b.id }, (s) => s.query("SELECT delete_bucket($1)", [id]));
  const row = await h.asAdmin((s) => s.one("SELECT name, pinned_at, archived_at FROM public.buckets WHERE id = $1", [id]));
  assert.deepEqual(row, { name: "Original", pinned_at: null, archived_at: null });
});

test("RPC-061: add_to_bucket refuses two targets, no target, someone else's Bucket and an invisible target", async () => {
  const a = await h.createUser("R61 A");
  const x = await h.createUser("R61 X");
  const mine = await bucket(a);
  const theirs = await bucket(x);
  const t = await makeThing(h, a);
  const list = await makeList(h, a);
  const hidden = await makeThing(h, x);
  for (const [sql, params, label] of [
    ["SELECT add_to_bucket($1, $2, $3)", [mine, t, list], "both"],
    ["SELECT add_to_bucket($1)", [mine], "none"],
    ["SELECT add_to_bucket($1, $2)", [theirs, t], "not my bucket"],
    ["SELECT add_to_bucket($1, $2)", [mine, hidden], "invisible Thing"],
  ]) {
    assert.equal((await h.probe({ user: a.id }, (s) => s.query(sql, params))).ok, false, label);
  }
});

test("RPC-062: remove_from_bucket by a non-owner is refused", async () => {
  const a = await h.createUser("R62 A");
  const b = await h.createUser("R62 B");
  const id = await bucket(a);
  const t = await makeThing(h, a);
  await h.asUser(a.id, (s) => s.query("SELECT add_to_bucket($1, $2)", [id, t]));
  const r = await h.probe({ user: b.id }, (s) => s.value("SELECT remove_from_bucket($1, $2)", [id, t]));
  assert.ok(!r.ok || r.result === false);
  assert.equal(await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.bucket_items WHERE bucket_id = $1", [id])), 1);
});

test("RPC-064: shred_for_me and restore_for_me are personal and idempotent", async () => {
  const o = await h.createUser("R64 Owner");
  const m = await h.createUser("R64 Member");
  const list = await makeList(h, o, [[m, "collaborator"]]);
  const t = await makeThing(h, o, { listId: list });
  const held = await h.probe({ user: o.id }, (s) => s.query("SELECT shred_for_me('thing', $1)", [t]));
  assert.match(errorOf(held) ?? "", /still hold or own/, "the holder cannot shred an open Thing");
  await h.asUser(m.id, (s) => s.query("SELECT shred_for_me('thing', $1)", [t]));
  await h.asUser(m.id, (s) => s.query("SELECT shred_for_me('thing', $1)", [t]));
  assert.equal(await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.profile_object_state WHERE object_id = $1", [t])), 1);
  assert.equal(await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.profile_object_state WHERE object_id = $1 AND profile_id = $2", [t, o.id])), 0);
  await h.asUser(m.id, (s) => s.query("SELECT restore_for_me('thing', $1)", [t]));
  await h.asUser(m.id, (s) => s.query("SELECT restore_for_me('thing', $1)", [t]));
  assert.equal(await h.asAdmin((s) => s.value("SELECT shredded_at FROM public.profile_object_state WHERE object_id = $1", [t])), null);
});

test("RPC-065: snooze_thing refuses the past and invisible Things; a second snooze updates the same row", async () => {
  const a = await h.createUser("R65 A");
  const x = await h.createUser("R65 X");
  const t = await makeThing(h, a);
  assert.equal((await h.probe({ user: a.id }, (s) => s.query("SELECT snooze_thing($1, now() - interval '1 hour')", [t]))).ok, false);
  assert.equal((await h.probe({ user: x.id }, (s) => s.query("SELECT snooze_thing($1, now() + interval '1 hour')", [t]))).ok, false);
  await h.asUser(a.id, (s) => s.query("SELECT snooze_thing($1, now() + interval '1 hour')", [t]));
  await h.asUser(a.id, (s) => s.query("SELECT snooze_thing($1, now() + interval '6 hours')", [t]));
  assert.equal(await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.thing_snooze WHERE thing_id = $1", [t])), 1);
});

test("RPC-066: unsnooze_thing deletes only the caller's own snooze", async () => {
  const o = await h.createUser("R66 Owner");
  const m = await h.createUser("R66 Member");
  const list = await makeList(h, o, [[m, "collaborator"]]);
  const t = await makeThing(h, o, { listId: list });
  await h.asUser(o.id, (s) => s.query("SELECT snooze_thing($1, now() + interval '1 hour')", [t]));
  await h.asUser(m.id, (s) => s.query("SELECT snooze_thing($1, now() + interval '1 hour')", [t]));
  await h.asUser(m.id, (s) => s.query("SELECT unsnooze_thing($1)", [t]));
  const left = await h.asAdmin((s) => s.query("SELECT profile_id FROM public.thing_snooze WHERE thing_id = $1", [t]));
  assert.deepEqual(left.map((r) => r.profile_id), [o.id]);
});

test("RPC-067: snooze_breakthrough refuses a Thing the caller cannot view", async () => {
  const a = await h.createUser("R67 A");
  const x = await h.createUser("R67 X");
  const t = await makeThing(h, a);
  assert.equal((await h.probe({ user: x.id }, (s) => s.query("SELECT snooze_breakthrough($1, now() + interval '1 hour')", [t]))).ok, false);
});
