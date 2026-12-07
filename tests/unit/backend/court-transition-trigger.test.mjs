import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";

/**
 * Catalogue 02, `validate_thing_transition` (latest body from 20260818180122 onward): the trigger is
 * exercised with direct UPDATE/INSERT statements as postgres, inside rolled-back probes, so each case
 * shows the database guard itself rather than the RPC checks in front of it.
 */
let h;
let owner;
let holder;
let other;
let externalActor;
let listA;
let listB;

const connect = async (a, b) => {
  const id = await h.asUser(a.id, (s) => s.value("SELECT (public.send_contact_request($1)).id", [b.id]));
  await h.asUser(b.id, (s) => s.query("SELECT public.respond_contact_request($1, true)", [id]));
};
const toss = (by, title, assignee = null, list = null) =>
  h.asUser(by.id, (s) =>
    s.value("SELECT (public.create_thing($1, $2, NULL, 'work', NULL, NULL, NULL, false, $3)).id", [title, assignee?.actorId ?? null, list]));
const call = (user, sql, params = []) => h.asUser(user.id, (s) => s.query(sql, params));
const adminRefuses = async (sql, params, pattern) => {
  const r = await h.probe("admin", (s) => s.run(sql, params));
  assert.equal(r.ok, false, `expected the trigger to refuse (${pattern}), but the statement succeeded`);
  assert.match(r.error.message, pattern);
};
const adminAllows = async (sql, params) => {
  const r = await h.probe("admin", (s) => s.run(sql, params));
  assert.equal(r.ok, true, r.ok ? "" : `expected success, got: ${r.error.message}`);
  return r.result;
};
const insertThing = (assigneeActorId, { ack = "waiting_for_catch", ws = "not_started", pace = null } = {}) =>
  [
    `INSERT INTO public.things (title, creator_actor_id, owner_actor_id, current_assignee_actor_id, context, acknowledgement, work_status, assignee_personal_pace, caught_at)
     VALUES ('Direct insert', $1, $1, $2, 'work', $3::public.acknowledgement_state, $4::public.work_status, $5::public.pace, CASE WHEN $3 = 'caught' THEN now() END)`,
    [owner.actorId, assigneeActorId, ack, ws, pace],
  ];

before(async () => {
  h = await createHarness();
  owner = await h.createUser("Owner");
  holder = await h.createUser("Holder");
  other = await h.createUser("Other");
  await connect(owner, holder);
  await connect(owner, other);
  await connect(holder, other);
  externalActor = await h.asAdmin(async (s) => {
    const ext = await s.value("INSERT INTO public.external_identities (email, display_name) VALUES ('guest@example.test', 'Guest') RETURNING id");
    return s.value("INSERT INTO public.actors (kind, external_identity_id) VALUES ('external', $1) RETURNING id", [ext]);
  });
  listA = await h.asUser(owner.id, (s) => s.value("SELECT (public.create_list('Trigger A', 'work', NULL, NULL)).id"));
  listB = await h.asUser(owner.id, (s) => s.value("SELECT (public.create_list('Trigger B', 'work', NULL, NULL)).id"));
});
after(async () => { await h?.close(); });

test("CATCH-012: a Thing cannot be inserted in a terminal state", async () => {
  for (const ws of ["sorted", "cancelled"]) {
    const [sql, params] = insertThing(holder.actorId, { ws });
    await adminRefuses(sql, params, /a Thing cannot be created in a terminal state/);
  }
});

test("CATCH-012: terminal states are absorbing (status, acknowledgement, holder, pace, importance, due, title)", async () => {
  const sorted = await toss(owner, "Absorbing sorted", holder);
  await call(holder, "SELECT public.catch_thing($1, 'next')", [sorted]);
  await call(holder, "SELECT public.sort_thing($1)", [sorted]);
  const cancelled = await toss(owner, "Absorbing cancelled", holder);
  await call(owner, "SELECT public.cancel_thing($1, NULL)", [cancelled]);
  const changes = [
    ["work_status = 'not_started'", []],
    ["acknowledgement = CASE WHEN acknowledgement = 'caught' THEN 'waiting_for_catch'::public.acknowledgement_state ELSE 'caught'::public.acknowledgement_state END", []],
    ["assignee_personal_pace = CASE WHEN assignee_personal_pace = 'later' THEN 'now'::public.pace ELSE 'later'::public.pace END", []],
    [`current_assignee_actor_id = '${other.actorId}'`, []],
    ["owner_importance = 'now'", []],
    ["due_at = now() + interval '1 day'", []],
    ["title = 'Renamed'", []],
  ];
  for (const [id, state] of [[sorted, "sorted"], [cancelled, "cancelled"]]) {
    for (const [set] of changes) {
      await adminRefuses(`UPDATE public.things SET ${set} WHERE id = $1`, [id], new RegExp(`this Thing is ${state} and can no longer change`));
    }
  }
});

test("CATCH-012: acknowledgement cannot go back to waiting for the same assignee", async () => {
  const id = await toss(owner, "No un-catch", holder);
  await call(holder, "SELECT public.catch_thing($1, 'next')", [id]);
  await adminRefuses(
    "UPDATE public.things SET acknowledgement = 'waiting_for_catch', assignee_personal_pace = NULL, caught_at = NULL WHERE id = $1",
    [id],
    /acknowledgement cannot be undone/,
  );
});

test("CATCH-012: under progress and sorted require the Thing to be caught", async () => {
  const id = await toss(owner, "Progress needs catch", holder);
  await adminRefuses("UPDATE public.things SET work_status = 'under_progress' WHERE id = $1", [id], /work cannot progress before the Thing is caught/);
  await adminRefuses("UPDATE public.things SET work_status = 'sorted' WHERE id = $1", [id], /a Thing must be caught before it can be Sorted/);
});

test("CATCH-012: a caught Katalist holder must have a Personal Pace", async () => {
  const id = await toss(owner, "Caught needs pace", holder);
  await adminRefuses(
    "UPDATE public.things SET acknowledgement = 'caught', caught_at = now(), assignee_personal_pace = NULL WHERE id = $1",
    [id],
    /a caught Thing held by a Katalist user must have a Personal Pace/,
  );
  await call(holder, "SELECT public.catch_thing($1, 'now')", [id]);
  await adminRefuses("UPDATE public.things SET assignee_personal_pace = NULL WHERE id = $1", [id], /must have a Personal Pace/);
});

test("CATCH-012: context and List cannot change", async () => {
  const id = await toss(owner, "Fixed home", holder, listA);
  await adminRefuses("UPDATE public.things SET context = 'home' WHERE id = $1", [id], /context cannot change/);
  await adminRefuses("UPDATE public.things SET list_id = $2 WHERE id = $1", [id, listB], /moving a Thing between Lists is not supported/);
  await adminRefuses("UPDATE public.things SET list_id = NULL WHERE id = $1", [id], /moving a Thing between Lists is not supported/);
});

test("CATCH-012: a handoff must reset acknowledgement and pace and must preserve Work Status", async () => {
  const id = await toss(owner, "Handoff guard", holder);
  await call(holder, "SELECT public.catch_and_start($1)", [id]);
  await adminRefuses("UPDATE public.things SET current_assignee_actor_id = $2 WHERE id = $1", [id, other.actorId], /a new assignee must begin at Waiting for Catch with no Personal Pace/);
  await adminRefuses(
    "UPDATE public.things SET current_assignee_actor_id = $2, acknowledgement = 'waiting_for_catch', assignee_personal_pace = NULL, caught_at = NULL, work_status = 'not_started' WHERE id = $1",
    [id, other.actorId],
    /a handoff preserves the Thing's Work Status/,
  );
  // The RPC path does it correctly: Work Status stays, acknowledgement and pace reset.
  await call(holder, "SELECT public.reassign_thing($1, $2)", [id, other.actorId]);
  const t = await h.asAdmin((s) =>
    s.one("SELECT acknowledgement::text AS ack, work_status::text AS ws, assignee_personal_pace AS pace, caught_at, current_assignee_actor_id AS holder FROM public.things WHERE id = $1", [id]));
  assert.deepEqual(t, { ack: "waiting_for_catch", ws: "under_progress", pace: null, caught_at: null, holder: other.actorId });
});

test("CATCH-020: an external (Bridge) assignee can be caught without a Personal Pace", async () => {
  const [sql, params] = insertThing(externalActor, { ack: "caught", pace: null });
  const r = await adminAllows(sql, params);
  assert.equal(r.affectedRows, 1);
  // A pace is not available to an external holder at all.
  const [withPace, withPaceParams] = insertThing(externalActor, { ack: "caught", pace: "now" });
  await adminRefuses(withPace, withPaceParams, /Personal Pace is unavailable to an external \(Bridge\) assignee/);
});

test("CATCH-020: a caught Katalist holder without a Personal Pace is refused", async () => {
  const [sql, params] = insertThing(holder.actorId, { ack: "caught", pace: null });
  await adminRefuses(sql, params, /a caught Thing held by a Katalist user must have a Personal Pace/);
});
