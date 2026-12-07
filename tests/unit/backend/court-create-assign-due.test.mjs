import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";

/**
 * Catalogue 02, create_thing (20260820133000), reassign_thing and set_due (20260818143455), the
 * personal Court placement cleanup on handoff (20261014120000) and the date-only due window in
 * list_catchup_moments (20261207120200).
 */
let h;
let owner;
let holder;
let next;
let viewer;
let outsider;
let listId;
let outsiderList;

const connect = async (a, b) => {
  const id = await h.asUser(a.id, (s) => s.value("SELECT (public.send_contact_request($1)).id", [b.id]));
  await h.asUser(b.id, (s) => s.query("SELECT public.respond_contact_request($1, true)", [id]));
};
const toss = (by, title, assignee = null, { list = null, due = null, dueHasTime = false } = {}) =>
  h.asUser(by.id, (s) =>
    s.value("SELECT (public.create_thing($1, $2, NULL, 'work', NULL, NULL, $3::timestamptz, $4, $5)).id", [title, assignee?.actorId ?? null, due, dueHasTime, list]));
const row = (id) =>
  h.asAdmin((s) =>
    s.one(
      "SELECT acknowledgement::text AS ack, work_status::text AS ws, assignee_personal_pace::text AS pace, current_assignee_actor_id AS holder, due_at, due_has_time FROM public.things WHERE id = $1",
      [id],
    ));
const call = (user, sql, params = []) => h.asUser(user.id, (s) => s.query(sql, params));
const refused = async (user, sql, params, pattern) => {
  const r = await h.probe({ user: user.id }, (s) => s.query(sql, params));
  assert.equal(r.ok, false, `expected a refusal matching ${pattern}, but the call succeeded`);
  assert.match(r.error.message, pattern);
};

before(async () => {
  h = await createHarness();
  owner = await h.createUser("Owner");
  holder = await h.createUser("Holder");
  next = await h.createUser("Next");
  viewer = await h.createUser("Viewer");
  outsider = await h.createUser("Outsider");
  await connect(owner, holder);
  await connect(owner, next);
  await connect(holder, next);
  await connect(owner, viewer);
  await connect(viewer, next);
  listId = await h.asUser(owner.id, (s) => s.value("SELECT (public.create_list('Assign list', 'work', NULL, NULL)).id"));
  await h.asUser(owner.id, async (s) => {
    await s.query("SELECT public.add_list_member($1, $2, 'collaborator')", [listId, holder.id]);
    await s.query("SELECT public.add_list_member($1, $2, 'view_only')", [listId, viewer.id]);
  });
  outsiderList = await h.asUser(outsider.id, (s) => s.value("SELECT (public.create_list('Not yours', 'work', NULL, NULL)).id"));
});
after(async () => { await h?.close(); });

test("TOSS-032: create_thing refuses an empty or blank title", async () => {
  for (const title of ["", "   ", null]) {
    await refused(owner, "SELECT public.create_thing($1)", [title], /a Thing needs a title/);
  }
});

test("TOSS-032: create_thing refuses a List the caller cannot create in (someone else's, or view-only)", async () => {
  await refused(owner, "SELECT public.create_thing('In a foreign List', NULL, NULL, 'work', NULL, NULL, NULL, false, $1)", [outsiderList], /you cannot create a Thing in that List/);
  await refused(viewer, "SELECT public.create_thing('As a viewer', NULL, NULL, 'work', NULL, NULL, NULL, false, $1)", [listId], /you cannot create a Thing in that List/);
  await call(holder, "SELECT public.create_thing('As a collaborator', NULL, NULL, 'work', NULL, NULL, NULL, false, $1)", [listId]);
});

test("TOSS-032: create_thing refuses an unknown assignee and an anonymous caller", async () => {
  await refused(owner, "SELECT public.create_thing('Ghost assignee', gen_random_uuid())", [], /unknown assignee/);
  const anon = await h.probe("anon", (s) => s.query("SELECT public.create_thing('Anon')"));
  assert.equal(anon.ok, false);
  assert.match(anon.error.message, /permission denied|not authenticated/);
});

test("TOSS-032: no create_thing call can start a Thing in a terminal state", async () => {
  const id = await toss(owner, "Fresh start", holder);
  const t = await row(id);
  assert.equal(t.ws, "not_started");
  assert.equal(t.ack, "waiting_for_catch");
  assert.equal(t.pace, null);
});

test("TOSS-032: a self-assigned Thing starts caught with a pace", async () => {
  const id = await toss(owner, "Mine to do");
  const t = await row(id);
  assert.equal(t.holder, owner.actorId);
  assert.equal(t.ack, "caught");
  assert.notEqual(t.pace, null);
});

test("ASSIGN-002: a caught holder can hand on", async () => {
  const id = await toss(owner, "Hand on caught", holder);
  await call(holder, "SELECT public.catch_thing($1, NULL)", [id]);
  await call(holder, "SELECT public.reassign_thing($1, $2)", [id, next.actorId]);
  assert.equal((await row(id)).holder, next.actorId);
});

test("ASSIGN-002: an uncaught holder is refused, and anyone but owner or holder is refused", async () => {
  const id = await toss(owner, "Hand on uncaught", holder, { list: listId });
  await refused(holder, "SELECT public.reassign_thing($1, $2)", [id, next.actorId], /catch the Thing before handing it on/);
  await refused(viewer, "SELECT public.reassign_thing($1, $2)", [id, next.actorId], /only the Thing Owner or the current assignee can reassign/);
  await refused(outsider, "SELECT public.reassign_thing($1, $2)", [id, next.actorId], /Thing not found/);
  assert.equal((await row(id)).holder, holder.actorId);
});

test("ASSIGN-004: reassign_thing refuses an unknown assignee and the current holder", async () => {
  const id = await toss(owner, "Reassign checks", holder);
  await refused(owner, "SELECT public.reassign_thing($1, gen_random_uuid())", [id], /unknown assignee/);
  await refused(owner, "SELECT public.reassign_thing($1, $2)", [id, holder.actorId], /this person already holds the Thing/);
});

test("ASSIGN-004: reassign_thing refuses sorted and cancelled Things", async () => {
  const sorted = await toss(owner, "Reassign sorted", holder);
  await call(holder, "SELECT public.catch_thing($1, NULL)", [sorted]);
  await call(holder, "SELECT public.sort_thing($1)", [sorted]);
  await refused(owner, "SELECT public.reassign_thing($1, $2)", [sorted, next.actorId], /a sorted Thing cannot be reassigned/);
  const cancelled = await toss(owner, "Reassign cancelled", holder);
  await call(owner, "SELECT public.cancel_thing($1, NULL)", [cancelled]);
  await refused(owner, "SELECT public.reassign_thing($1, $2)", [cancelled, next.actorId], /a cancelled Thing cannot be reassigned/);
});

test("ASSIGN-004: a handoff deletes the old holder's private Court placement", async () => {
  const id = await toss(owner, "Placement cleanup", holder);
  await call(holder, "SELECT public.catch_thing($1, 'next')", [id]);
  await call(holder, "SELECT public.set_my_court_lane($1, 'now')", [id]);
  const placed = () => h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.thing_court_placement WHERE thing_id = $1 AND profile_id = $2", [id, holder.id]));
  assert.equal(await placed(), 1);
  await call(owner, "SELECT public.reassign_thing($1, $2)", [id, next.actorId]);
  assert.equal(await placed(), 0);
});

test("DUE-005: set_due refuses non-owners and terminal Things", async () => {
  const id = await toss(owner, "Due checks", holder);
  await refused(holder, "SELECT public.set_due($1, now() + interval '1 day', true)", [id], /only the Thing Owner can change Due/);
  await refused(outsider, "SELECT public.set_due($1, now() + interval '1 day', true)", [id], /Thing not found/);
  await call(owner, "SELECT public.set_due($1, '2026-12-31T00:00:00Z', false)", [id]);
  const t = await row(id);
  assert.equal(t.due_at.toISOString(), "2026-12-31T00:00:00.000Z");
  assert.equal(t.due_has_time, false);
  await call(owner, "SELECT public.cancel_thing($1, NULL)", [id]);
  await refused(owner, "SELECT public.set_due($1, NULL, false)", [id], /a cancelled Thing cannot change Due/);
});

test("DUE-006: a date-only due is today until the day ends, then overdue; a timed due is overdue once the moment passes", async () => {
  const today = await toss(owner, "Date-only today", holder, { due: new Date(new Date().setUTCHours(0, 0, 0, 0)).toISOString(), dueHasTime: false });
  const yesterday = await toss(owner, "Date-only yesterday", holder, { due: new Date(new Date().setUTCHours(0, 0, 0, 0) - 86_400_000).toISOString(), dueHasTime: false });
  const timedPast = await toss(owner, "Timed past", holder, { due: new Date(Date.now() - 60_000).toISOString(), dueHasTime: true });
  const timedSoon = await toss(owner, "Timed soon", holder, { due: new Date(Date.now() + 3_600_000).toISOString(), dueHasTime: true });
  const moments = await h.asUser(holder.id, (s) => s.query("SELECT thing_id, kind, reason FROM public.list_catchup_moments()"));
  const reason = (id) => moments.find((m) => m.thing_id === id)?.reason;
  assert.equal(reason(today), "due_soon");
  assert.equal(reason(yesterday), "overdue");
  assert.equal(reason(timedPast), "overdue");
  assert.equal(reason(timedSoon), "due_soon");
});
