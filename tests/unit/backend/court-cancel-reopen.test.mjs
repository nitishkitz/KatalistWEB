import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";

/**
 * Catalogue 02, Cancel, Reopen and Shred: cancel_thing (20260818143455), reopen_thing
 * (20260903161000_reopen_thing.sql) and shred_for_me / restore_for_me.
 */
let h;
let owner;
let holder;
let outsider;

const connect = async (a, b) => {
  const id = await h.asUser(a.id, (s) => s.value("SELECT (public.send_contact_request($1)).id", [b.id]));
  await h.asUser(b.id, (s) => s.query("SELECT public.respond_contact_request($1, true)", [id]));
};
const toss = (by, title, assignee = null) =>
  h.asUser(by.id, (s) => s.value("SELECT (public.create_thing($1, $2, NULL, 'work', NULL, NULL, NULL, false, NULL)).id", [title, assignee?.actorId ?? null]));
const row = (id) =>
  h.asAdmin((s) =>
    s.one(
      "SELECT acknowledgement::text AS ack, work_status::text AS ws, current_assignee_actor_id AS holder, cancelled_at, current_assignment_id AS assignment FROM public.things WHERE id = $1",
      [id],
    ));
const call = (user, sql, params = []) => h.asUser(user.id, (s) => s.query(sql, params));
const refused = async (user, sql, params, pattern) => {
  const r = await h.probe({ user: user.id }, (s) => s.query(sql, params));
  assert.equal(r.ok, false, `expected a refusal matching ${pattern}, but the call succeeded`);
  assert.match(r.error.message, pattern);
  return r.error;
};
const sees = (user, id) => h.asUser(user.id, (s) => s.value("SELECT count(*)::int FROM public.things WHERE id = $1", [id]));

before(async () => {
  h = await createHarness();
  owner = await h.createUser("Owner");
  holder = await h.createUser("Holder");
  outsider = await h.createUser("Outsider");
  await connect(owner, holder);
});
after(async () => { await h?.close(); });

test("ACT-003: cancel_thing refuses the holder and an outsider", async () => {
  const id = await toss(owner, "Cancel permissions", holder);
  await refused(holder, "SELECT public.cancel_thing($1, NULL)", [id], /only the Thing Owner can cancel this Thing/);
  await refused(outsider, "SELECT public.cancel_thing($1, NULL)", [id], /Thing not found/);
  assert.equal((await row(id)).ws, "not_started");
});

test("ACT-003: cancel_thing refuses a Thing that is already sorted or cancelled", async () => {
  const sorted = await toss(owner, "Cancel sorted", holder);
  await call(holder, "SELECT public.catch_thing($1, NULL)", [sorted]);
  await call(holder, "SELECT public.sort_thing($1)", [sorted]);
  await refused(owner, "SELECT public.cancel_thing($1, NULL)", [sorted], /this Thing is already sorted/);
  const cancelled = await toss(owner, "Cancel twice", holder);
  await call(owner, "SELECT public.cancel_thing($1, NULL)", [cancelled]);
  await refused(owner, "SELECT public.cancel_thing($1, NULL)", [cancelled], /this Thing is already cancelled/);
});

test("ACT-003: cancel_thing ends the current assignment, revokes its Bridge grant and logs cancelled", async () => {
  const id = await toss(owner, "Cancel side effects", holder);
  const { assignment } = await row(id);
  await h.asAdmin((s) =>
    s.query(
      "INSERT INTO public.bridge_grants (thing_id, assignment_id, actor_id, issued_by_actor_id, token_hash, expires_at) VALUES ($1, $2, $3, $4, 'test-hash-act-003', now() + interval '1 day')",
      [id, assignment, holder.actorId, owner.actorId],
    ));
  await call(owner, "SELECT public.cancel_thing($1, '  changed plans  ')", [id]);
  const t = await row(id);
  assert.equal(t.ws, "cancelled");
  assert.ok(t.cancelled_at instanceof Date);
  const a = await h.asAdmin((s) => s.one("SELECT ended_at, ended_reason FROM public.thing_assignments WHERE id = $1", [assignment]));
  assert.ok(a.ended_at instanceof Date, "assignment ended");
  assert.equal(a.ended_reason, "cancelled");
  const g = await h.asAdmin((s) => s.one("SELECT revoked_at, revoked_reason FROM public.bridge_grants WHERE assignment_id = $1", [assignment]));
  assert.ok(g.revoked_at instanceof Date, "Bridge grant revoked");
  assert.equal(g.revoked_reason, "cancelled");
  const log = await h.asAdmin((s) => s.one("SELECT actor_id, detail FROM public.thing_activity WHERE thing_id = $1 AND event = 'cancelled'", [id]));
  assert.equal(log.actor_id, owner.actorId);
  assert.equal(log.detail.reason, "changed plans");
});

test("ACT-004: the owner reopens a cancelled Thing; it returns not started and waiting for Catch for the same assignee", async () => {
  const id = await toss(owner, "Reopen me", holder);
  await call(holder, "SELECT public.catch_thing($1, 'next')", [id]);
  await call(owner, "SELECT public.cancel_thing($1, NULL)", [id]);
  await call(owner, "SELECT public.reopen_thing($1)", [id]);
  const t = await row(id);
  assert.equal(t.ws, "not_started");
  assert.equal(t.ack, "waiting_for_catch");
  assert.equal(t.holder, holder.actorId);
  assert.equal(t.cancelled_at, null);
});

test("UNDO-005: Cancel Undo runs reopen and the Thing is active again for owner and assignee", async () => {
  const id = await toss(owner, "Undo cancel", holder);
  await call(owner, "SELECT public.cancel_thing($1, NULL)", [id]);
  await call(owner, "SELECT public.reopen_thing($1)", [id]);
  assert.equal((await row(id)).ws, "not_started");
  for (const user of [owner, holder]) {
    const active = await h.asUser(user.id, (s) =>
      s.value("SELECT count(*)::int FROM public.things WHERE id = $1 AND work_status NOT IN ('sorted','cancelled')", [id]));
    assert.equal(active, 1, `${user.name} sees the Thing active`);
  }
});

test("ACT-006: reopen_thing refuses the holder and an outsider", async () => {
  const id = await toss(owner, "Reopen permissions", holder);
  await call(owner, "SELECT public.cancel_thing($1, NULL)", [id]);
  await refused(holder, "SELECT public.reopen_thing($1)", [id], /only the Thing Owner can reopen this Thing/);
  await refused(outsider, "SELECT public.reopen_thing($1)", [id], /Thing not found/);
  assert.equal((await row(id)).ws, "cancelled");
});

test("ACT-006: reopen_thing deliberately refuses a Thing that is not cancelled", async () => {
  const waiting = await toss(owner, "Reopen active waiting", holder);
  const caught = await toss(owner, "Reopen active caught", holder);
  await call(holder, "SELECT public.catch_and_start($1)", [caught]);
  for (const id of [waiting, caught]) {
    const before = await row(id);
    const error = await refused(owner, "SELECT public.reopen_thing($1)", [id], /./);
    // The refusal must be a deliberate "not cancelled" check, not a side effect of another failure.
    assert.doesNotMatch(error.message, /invalid input value for enum|acknowledgement cannot be undone/);
    assert.deepEqual(await row(id), before);
  }
});

test("ACT-008: shred_for_me changes only the caller's profile_object_state", async () => {
  const id = await toss(owner, "Shred after sort", holder);
  await call(holder, "SELECT public.catch_thing($1, NULL)", [id]);
  await call(holder, "SELECT public.sort_thing($1)", [id]);
  const thingBefore = await h.asAdmin((s) => s.one("SELECT * FROM public.things WHERE id = $1", [id]));
  await call(holder, "SELECT public.shred_for_me('thing', $1)", [id]);
  const states = await h.asAdmin((s) =>
    s.query("SELECT profile_id, shredded_at FROM public.profile_object_state WHERE object_type = 'thing' AND object_id = $1", [id]));
  assert.equal(states.length, 1);
  assert.equal(states[0].profile_id, holder.id);
  assert.ok(states[0].shredded_at instanceof Date);
  assert.deepEqual(await h.asAdmin((s) => s.one("SELECT * FROM public.things WHERE id = $1", [id])), thingBefore);
  assert.equal(await sees(owner, id), 1, "the owner still sees the Thing");
  // The owner reads no state row (RLS: own rows only) and has nothing to restore.
  assert.equal(await h.asUser(owner.id, (s) => s.value("SELECT count(*)::int FROM public.profile_object_state WHERE object_id = $1", [id])), 0);
  await refused(owner, "SELECT public.restore_for_me('thing', $1)", [id], /nothing to restore/);
});

test("ACT-008: restore_for_me clears only the caller's shred, and shredding an active held Thing is refused", async () => {
  const id = await toss(owner, "Shred and restore", holder);
  await refused(holder, "SELECT public.shred_for_me('thing', $1)", [id], /you still hold or own this Thing/);
  await call(owner, "SELECT public.cancel_thing($1, NULL)", [id]);
  await call(holder, "SELECT public.shred_for_me('thing', $1)", [id]);
  await call(owner, "SELECT public.shred_for_me('thing', $1)", [id]);
  await call(holder, "SELECT public.restore_for_me('thing', $1)", [id]);
  const states = await h.asAdmin((s) =>
    s.query("SELECT profile_id, shredded_at FROM public.profile_object_state WHERE object_type = 'thing' AND object_id = $1 ORDER BY profile_id = $2 DESC", [id, holder.id]));
  assert.equal(states.length, 2);
  assert.equal(states[0].profile_id, holder.id);
  assert.equal(states[0].shredded_at, null, "the holder's shred is cleared");
  assert.ok(states[1].shredded_at instanceof Date, "the owner's shred is untouched");
  // Direct writes to the table are refused; RLS hides other people's rows from UPDATE/DELETE.
  const upd = await h.probe({ user: holder.id }, (s) => s.run("UPDATE public.profile_object_state SET shredded_at = NULL WHERE profile_id = $1", [owner.id]));
  assert.ok(!upd.ok || upd.result.affectedRows === 0, "another person's shred state cannot be changed directly");
});
