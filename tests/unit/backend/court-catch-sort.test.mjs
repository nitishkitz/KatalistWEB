import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";

/**
 * Catalogue 02, Catch and Sort RPCs: catch_thing, catch_and_start, set_personal_pace,
 * set_owner_importance, sort_thing and set_work_status (20260818143455, 20261207120000).
 * Negative cases run in rolled-back probes so the shared Things keep their state.
 */
let h;
let owner;
let holder;
let outsider;

const connect = async (a, b) => {
  const id = await h.asUser(a.id, (s) => s.value("SELECT (public.send_contact_request($1)).id", [b.id]));
  await h.asUser(b.id, (s) => s.query("SELECT public.respond_contact_request($1, true)", [id]));
};
const toss = (by, title, assignee = null, importance = null) =>
  h.asUser(by.id, (s) =>
    s.value("SELECT (public.create_thing($1, $2, NULL, 'work', $3::public.importance, NULL, NULL, false, NULL)).id", [title, assignee?.actorId ?? null, importance]));
const row = (id) =>
  h.asAdmin((s) =>
    s.one(
      "SELECT acknowledgement::text AS ack, work_status::text AS ws, assignee_personal_pace::text AS pace, owner_importance::text AS imp, caught_at FROM public.things WHERE id = $1",
      [id],
    ));
const call = (user, sql, params = []) => h.asUser(user.id, (s) => s.query(sql, params));
const refused = async (user, sql, params, pattern) => {
  const r = await h.probe(user === "anon" ? "anon" : { user: user.id }, (s) => s.query(sql, params));
  assert.equal(r.ok, false, `expected a refusal matching ${pattern}, but the call succeeded`);
  assert.match(r.error.message, pattern);
};

before(async () => {
  h = await createHarness();
  owner = await h.createUser("Owner");
  holder = await h.createUser("Holder");
  outsider = await h.createUser("Outsider");
  await connect(owner, holder);
});
after(async () => { await h?.close(); });

test("LANE-015: set_personal_pace refuses anyone but the current assignee", async () => {
  const id = await toss(owner, "Pace owner check", holder);
  await call(holder, "SELECT public.catch_thing($1, 'next')", [id]);
  await refused(owner, "SELECT public.set_personal_pace($1, 'now')", [id], /only the current assignee sets Personal Pace/);
  await refused(outsider, "SELECT public.set_personal_pace($1, 'now')", [id], /Thing not found/);
  await call(holder, "SELECT public.set_personal_pace($1, 'later')", [id]);
  assert.equal((await row(id)).pace, "later");
});

test("LANE-015: set_personal_pace refuses before Catch and refuses clearing", async () => {
  const id = await toss(owner, "Pace before catch", holder);
  await refused(holder, "SELECT public.set_personal_pace($1, 'now')", [id], /Catch the Thing before setting your pace/);
  await call(holder, "SELECT public.catch_thing($1, 'next')", [id]);
  await refused(holder, "SELECT public.set_personal_pace($1, NULL)", [id], /Personal Pace cannot be cleared once caught/);
  assert.equal((await row(id)).pace, "next");
});

test("LANE-015: set_owner_importance refuses non-owners, terminal Things and a NULL value", async () => {
  const id = await toss(owner, "Importance checks", holder);
  await refused(holder, "SELECT public.set_owner_importance($1, 'now')", [id], /only the Thing Owner sets Owner Importance/);
  await refused(outsider, "SELECT public.set_owner_importance($1, 'now')", [id], /Thing not found/);
  await refused(owner, "SELECT public.set_owner_importance($1, NULL)", [id], /Owner Importance is required/);
  await call(owner, "SELECT public.set_owner_importance($1, 'now')", [id]);
  assert.equal((await row(id)).imp, "now");
  await call(owner, "SELECT public.cancel_thing($1, NULL)", [id]);
  await refused(owner, "SELECT public.set_owner_importance($1, 'later')", [id], /a cancelled Thing cannot change importance/);
});

test("CATCH-004: catch_and_start is atomic; when set_work_status raises, the Thing stays waiting for Catch", async () => {
  const id = await toss(owner, "Atomic catch", holder);
  // A test-only trigger makes the start step fail for this Thing alone, after catch_thing has written.
  await h.asAdmin((s) =>
    s.exec(`
      CREATE FUNCTION public.zz_test_fail_start() RETURNS trigger LANGUAGE plpgsql AS $f$
      BEGIN
        IF NEW.id = '${id}'::uuid AND NEW.work_status = 'under_progress' THEN
          RAISE EXCEPTION 'forced start failure';
        END IF;
        RETURN NEW;
      END $f$;
      CREATE TRIGGER zz_test_fail_start BEFORE UPDATE ON public.things FOR EACH ROW EXECUTE FUNCTION public.zz_test_fail_start();
    `));
  try {
    await assert.rejects(call(holder, "SELECT public.catch_and_start($1)", [id]), /forced start failure/);
  } finally {
    await h.asAdmin((s) => s.exec("DROP TRIGGER zz_test_fail_start ON public.things; DROP FUNCTION public.zz_test_fail_start();"));
  }
  const t = await row(id);
  assert.equal(t.ack, "waiting_for_catch");
  assert.equal(t.ws, "not_started");
  assert.equal(t.pace, null);
  assert.equal(t.caught_at, null);
  const caughtLogs = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.thing_activity WHERE thing_id = $1 AND event = 'caught'", [id]));
  assert.equal(caughtLogs, 0);
});

test("CATCH-005: catch_thing refuses a non-assignee", async () => {
  const id = await toss(owner, "Catch by owner", holder);
  await refused(owner, "SELECT public.catch_thing($1, NULL)", [id], /only the current assignee can Catch this Thing/);
});

test("CATCH-005: catch_thing refuses a Thing the caller cannot see and an anonymous caller", async () => {
  const id = await toss(owner, "Catch by outsider", holder);
  await refused(outsider, "SELECT public.catch_thing($1, NULL)", [id], /Thing not found/);
  await refused(outsider, "SELECT public.catch_thing(gen_random_uuid(), NULL)", [], /Thing not found/);
  await refused("anon", "SELECT public.catch_thing($1, NULL)", [id], /permission denied|not authenticated/);
});

test("CATCH-005: catch_thing refuses a sorted Thing and a cancelled Thing", async () => {
  const sorted = await toss(owner, "Catch sorted", holder);
  await call(holder, "SELECT public.catch_thing($1, NULL)", [sorted]);
  await call(holder, "SELECT public.sort_thing($1)", [sorted]);
  await refused(holder, "SELECT public.catch_thing($1, NULL)", [sorted], /a sorted Thing cannot be caught/);

  const cancelled = await toss(owner, "Catch cancelled", holder);
  await call(owner, "SELECT public.cancel_thing($1, NULL)", [cancelled]);
  await refused(holder, "SELECT public.catch_thing($1, NULL)", [cancelled], /a cancelled Thing cannot be caught/);
});

test("CATCH-006: catching an already-caught Thing is a no-op (no change, no second activity row)", async () => {
  const id = await toss(owner, "Double catch", holder, "now");
  await call(holder, "SELECT public.catch_thing($1, 'later')", [id]);
  const first = await row(id);
  await call(holder, "SELECT public.catch_thing($1, 'now')", [id]);
  const second = await row(id);
  assert.equal(second.ack, "caught");
  assert.equal(second.pace, "later", "the second Catch does not overwrite the pace");
  assert.equal(second.caught_at.getTime(), first.caught_at.getTime());
  const logs = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.thing_activity WHERE thing_id = $1 AND event = 'caught'", [id]));
  assert.equal(logs, 1);
});

test("CATCH-006: catch_and_start on an already-caught, started Thing succeeds without change", async () => {
  const id = await toss(owner, "Double catch and start", holder);
  await call(holder, "SELECT public.catch_and_start($1)", [id]);
  await call(holder, "SELECT public.catch_and_start($1)", [id]);
  const t = await row(id);
  assert.equal(t.ack, "caught");
  assert.equal(t.ws, "under_progress");
});

test("CATCH-010: sort_thing refuses a non-assignee", async () => {
  const id = await toss(owner, "Sort by owner", holder);
  await call(holder, "SELECT public.catch_thing($1, NULL)", [id]);
  await refused(owner, "SELECT public.sort_thing($1)", [id], /only the current assignee can mark this Sorted/);
  await refused(outsider, "SELECT public.sort_thing($1)", [id], /Thing not found/);
});

test("CATCH-010: sort_thing refuses a Thing that is not caught", async () => {
  const id = await toss(owner, "Sort uncaught", holder);
  await refused(holder, "SELECT public.sort_thing($1)", [id], /Catch the Thing before marking it Sorted/);
  assert.equal((await row(id)).ws, "not_started");
});

test("CATCH-010: sort_thing refuses a terminal Thing", async () => {
  const id = await toss(owner, "Sort twice", holder);
  await call(holder, "SELECT public.catch_thing($1, NULL)", [id]);
  await call(holder, "SELECT public.sort_thing($1)", [id]);
  assert.equal((await row(id)).ws, "sorted");
  await refused(holder, "SELECT public.sort_thing($1)", [id], /this Thing is already sorted/);

  const cancelledCaught = await toss(owner, "Sort cancelled", holder);
  await call(holder, "SELECT public.catch_thing($1, NULL)", [cancelledCaught]);
  await call(owner, "SELECT public.cancel_thing($1, NULL)", [cancelledCaught]);
  await refused(holder, "SELECT public.sort_thing($1)", [cancelledCaught], /this Thing is already cancelled/);
});

test("CATCH-011: set_work_status refuses terminal targets", async () => {
  const id = await toss(owner, "Status terminal targets", holder);
  await call(holder, "SELECT public.catch_thing($1, NULL)", [id]);
  for (const target of ["sorted", "cancelled"]) {
    await refused(holder, `SELECT public.set_work_status($1, '${target}')`, [id], /use sort_thing or cancel_thing for terminal outcomes/);
  }
  assert.equal((await row(id)).ws, "not_started");
});

test("CATCH-011: set_work_status refuses non-assignees and uncaught Things", async () => {
  const id = await toss(owner, "Status permissions", holder);
  await refused(holder, "SELECT public.set_work_status($1, 'under_progress')", [id], /Catch the Thing before changing Work Status/);
  await call(holder, "SELECT public.catch_thing($1, NULL)", [id]);
  await refused(owner, "SELECT public.set_work_status($1, 'under_progress')", [id], /only the current assignee can change Work Status/);
  await refused(outsider, "SELECT public.set_work_status($1, 'under_progress')", [id], /Thing not found/);
  await call(holder, "SELECT public.set_work_status($1, 'under_progress')", [id]);
  assert.equal((await row(id)).ws, "under_progress");
});
