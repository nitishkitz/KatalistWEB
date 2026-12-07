import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";
import { openWorkingCalendar } from "./_fixtures.mjs";

/**
 * Catalogue 02, personal Snooze: snooze_thing (latest body 20260918120000_catchup.sql), unsnooze_thing
 * (20260916120000_thing_snooze.sql), thing_snooze RLS, and the active-snooze exclusions in
 * list_catchup_moments (20260922140000_catchup_excludes_active_snooze.sql and later).
 */
let h;
let owner;
let holder;
let outsider;

const connect = async (a, b) => {
  const id = await h.asUser(a.id, (s) => s.value("SELECT (public.send_contact_request($1)).id", [b.id]));
  await h.asUser(b.id, (s) => s.query("SELECT public.respond_contact_request($1, true)", [id]));
};
const toss = (by, title, assignee = null, { due = null, dueHasTime = false } = {}) =>
  h.asUser(by.id, (s) =>
    s.value("SELECT (public.create_thing($1, $2, NULL, 'work', NULL, NULL, $3::timestamptz, $4, NULL)).id", [title, assignee?.actorId ?? null, due, dueHasTime]));
const call = (user, sql, params = []) => h.asUser(user.id, (s) => s.query(sql, params));
const refused = async (user, sql, params, pattern) => {
  const r = await h.probe(user === "anon" ? "anon" : { user: user.id }, (s) => s.query(sql, params));
  assert.equal(r.ok, false, `expected a refusal matching ${pattern}, but the call succeeded`);
  assert.match(r.error.message, pattern);
};
const snoozeRows = (id) => h.asAdmin((s) => s.query("SELECT profile_id, snoozed_until, woke_at FROM public.thing_snooze WHERE thing_id = $1", [id]));
const thingRow = (id) => h.asAdmin((s) => s.one("SELECT * FROM public.things WHERE id = $1", [id]));
const moments = (user) => h.asUser(user.id, (s) => s.query("SELECT moment_key, kind, thing_id, reason FROM public.list_catchup_moments()"));
const momentFor = async (user, id) => (await moments(user)).filter((m) => m.thing_id === id);
const IN_ONE_HOUR = "now() + interval '1 hour'";

before(async () => {
  h = await createHarness();
  owner = await h.createUser("Owner");
  holder = await h.createUser("Holder");
  outsider = await h.createUser("Outsider");
  await connect(owner, holder);
  // A first tap is sent whatever the time of day (decision T-20).
  await openWorkingCalendar(h, holder);
});
after(async () => { await h?.close(); });

test("SNOOZE-003: snooze_thing requires a session and a visible Thing", async () => {
  const id = await toss(owner, "Snooze access", holder);
  await refused("anon", `SELECT public.snooze_thing($1, ${IN_ONE_HOUR})`, [id], /permission denied|not authenticated/);
  await refused(outsider, `SELECT public.snooze_thing($1, ${IN_ONE_HOUR})`, [id], /Thing not found/);
  await refused(outsider, `SELECT public.snooze_thing(gen_random_uuid(), ${IN_ONE_HOUR})`, [], /Thing not found/);
  assert.equal((await snoozeRows(id)).length, 0);
});

test("SNOOZE-003: snooze_thing requires a future time", async () => {
  const id = await toss(owner, "Snooze time", holder);
  await refused(holder, "SELECT public.snooze_thing($1, now() - interval '1 minute')", [id], /snooze must be in the future/);
  await refused(holder, "SELECT public.snooze_thing($1, now())", [id], /snooze must be in the future/);
  await refused(holder, "SELECT public.snooze_thing($1, NULL)", [id], /snooze must be in the future/);
});

test("SNOOZE-003: a repeat snooze upserts one row and clears woke_at; things is never changed", async () => {
  const id = await toss(owner, "Snooze repeat", holder);
  const before = await thingRow(id);
  await call(holder, `SELECT public.snooze_thing($1, ${IN_ONE_HOUR})`, [id]);
  await h.asAdmin((s) => s.query("UPDATE public.thing_snooze SET woke_at = now() WHERE thing_id = $1", [id]));
  await call(holder, "SELECT public.snooze_thing($1, now() + interval '6 hours')", [id]);
  const rows = await snoozeRows(id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].profile_id, holder.id);
  assert.equal(rows[0].woke_at, null);
  assert.ok(rows[0].snoozed_until.getTime() > Date.now() + 5 * 3_600_000, "the later time replaced the first one");
  assert.deepEqual(await thingRow(id), before);
});

test("SNOOZE-004: a user reads only their own thing_snooze rows", async () => {
  const id = await toss(owner, "Snooze privacy", holder);
  await call(holder, `SELECT public.snooze_thing($1, ${IN_ONE_HOUR})`, [id]);
  await call(owner, `SELECT public.snooze_thing($1, ${IN_ONE_HOUR})`, [id]);
  for (const user of [holder, owner]) {
    const visible = await h.asUser(user.id, (s) => s.query("SELECT profile_id FROM public.thing_snooze WHERE thing_id = $1", [id]));
    assert.deepEqual(visible.map((r) => r.profile_id), [user.id]);
  }
  assert.equal(await h.asUser(outsider.id, (s) => s.value("SELECT count(*)::int FROM public.thing_snooze WHERE thing_id = $1", [id])), 0);
});

test("SNOOZE-004: direct insert, update and delete on thing_snooze are refused", async () => {
  const id = await toss(owner, "Snooze direct writes", holder);
  await call(holder, `SELECT public.snooze_thing($1, ${IN_ONE_HOUR})`, [id]);
  await call(owner, `SELECT public.snooze_thing($1, ${IN_ONE_HOUR})`, [id]);
  const other = await toss(owner, "Snooze direct insert target", holder);
  const ins = await h.probe({ user: holder.id }, (s) =>
    s.run(`INSERT INTO public.thing_snooze (profile_id, thing_id, snoozed_until) VALUES ($1, $2, ${IN_ONE_HOUR})`, [holder.id, other]));
  assert.equal(ins.ok, false, "direct insert is refused");
  for (const target of [holder.id, owner.id]) {
    const upd = await h.probe({ user: holder.id }, (s) => s.run("UPDATE public.thing_snooze SET snoozed_until = now() + interval '9 days' WHERE thing_id = $1 AND profile_id = $2", [id, target]));
    assert.ok(!upd.ok || upd.result.affectedRows === 0, `direct update of ${target === holder.id ? "own" : "another"} row is refused`);
    const del = await h.probe({ user: holder.id }, (s) => s.run("DELETE FROM public.thing_snooze WHERE thing_id = $1 AND profile_id = $2", [id, target]));
    assert.ok(!del.ok || del.result.affectedRows === 0, `direct delete of ${target === holder.id ? "own" : "another"} row is refused`);
  }
  assert.equal((await snoozeRows(id)).length, 2);
});

test("SNOOZE-005: unsnooze_thing deletes only the caller's row", async () => {
  const id = await toss(owner, "Unsnooze scope", holder);
  await call(holder, `SELECT public.snooze_thing($1, ${IN_ONE_HOUR})`, [id]);
  await call(owner, `SELECT public.snooze_thing($1, ${IN_ONE_HOUR})`, [id]);
  await call(holder, "SELECT public.unsnooze_thing($1)", [id]);
  assert.deepEqual((await snoozeRows(id)).map((r) => r.profile_id), [owner.id]);
  await refused("anon", "SELECT public.unsnooze_thing($1)", [id], /permission denied|not authenticated/);
});

test("SNOOZE-005: unsnoozing leaves no Catch Up 'snooze ended' moment", async () => {
  const id = await toss(owner, "Unsnooze no moment", holder);
  await call(holder, `SELECT public.snooze_thing($1, ${IN_ONE_HOUR})`, [id]);
  await call(holder, "SELECT public.unsnooze_thing($1)", [id]);
  assert.deepEqual((await momentFor(holder, id)).filter((m) => m.kind === "snooze_ended"), []);
  // An already-ended snooze that is then cleared also leaves nothing behind.
  const ended = await toss(owner, "Unsnooze after end", holder);
  await call(holder, `SELECT public.snooze_thing($1, ${IN_ONE_HOUR})`, [ended]);
  await h.asAdmin((s) => s.query("UPDATE public.thing_snooze SET snoozed_until = now() - interval '1 minute' WHERE thing_id = $1", [ended]));
  assert.equal((await momentFor(holder, ended)).filter((m) => m.kind === "snooze_ended").length, 1, "setup: the ended snooze surfaces");
  await call(holder, "SELECT public.unsnooze_thing($1)", [ended]);
  assert.deepEqual((await momentFor(holder, ended)).filter((m) => m.kind === "snooze_ended"), []);
});

test("SNOOZE-006: snooze is private; the other participant still sees the Thing and their own schedule is untouched", async () => {
  // A Coey toss creates the per-holder thing_schedules row that drives the holder's Court.
  const r = await h.asUser(owner.id, (s) =>
    s.one("SELECT public.coey_create_things($1, $2::jsonb) AS r", ["snooze-006-private", JSON.stringify([{ title: "Private snooze", text_raw: "Private snooze", mode: "work", holder_profile_id: holder.id, pace: "normal" }])]));
  const id = r.r.things[0].thing_id;
  const schedule = () => h.asAdmin((s) => s.query("SELECT holder_profile_id, snooze_until, state FROM public.thing_schedules WHERE thing_id = $1", [id]));
  const scheduleBefore = await schedule();
  assert.ok(scheduleBefore.some((row) => row.holder_profile_id === holder.id), "setup: the holder has a schedule row");
  await call(owner, "SELECT public.snooze_thing($1, now() + interval '1 day')", [id]);
  assert.equal(await h.asUser(holder.id, (s) => s.value("SELECT count(*)::int FROM public.things WHERE id = $1 AND work_status = 'not_started'", [id])), 1);
  assert.deepEqual(await schedule(), scheduleBefore, "the holder's schedule (Court placement) is unchanged by the owner's snooze");

  const id2 = await toss(owner, "Private snooze by holder", holder);
  await call(holder, "SELECT public.snooze_thing($1, now() + interval '1 day')", [id2]);
  assert.equal(await h.asUser(owner.id, (s) => s.value("SELECT count(*)::int FROM public.things WHERE id = $1", [id2])), 1);
  assert.equal(await h.asUser(owner.id, (s) => s.value("SELECT count(*)::int FROM public.thing_snooze WHERE thing_id = $1", [id2])), 0);
});

test("SNOOZE-015: an active snooze removes the nudge moment", async () => {
  const id = await toss(owner, "Snoozed nudge", holder);
  await call(owner, "SELECT public.nudge_thing($1, 'quiet', 'ping')", [id]);
  assert.equal((await momentFor(holder, id))[0]?.kind, "nudge", "setup: the nudge surfaces");
  await call(holder, `SELECT public.snooze_thing($1, ${IN_ONE_HOUR})`, [id]);
  assert.deepEqual(await momentFor(holder, id), []);
});

test("SNOOZE-015: an active snooze removes the ghost moment", async () => {
  const id = await toss(owner, "Snoozed ghost", holder);
  await h.asAdmin((s) => s.query("INSERT INTO public.doorman_state (profile_id, thing_id, breakthrough_reason, last_presented_at) VALUES ($1, $2, 'urgent', now())", [holder.id, id]));
  assert.equal((await momentFor(holder, id))[0]?.kind, "ghost", "setup: the ghost surfaces");
  await call(holder, `SELECT public.snooze_thing($1, ${IN_ONE_HOUR})`, [id]);
  assert.deepEqual(await momentFor(holder, id), []);
});

test("SNOOZE-015: an active snooze removes the owner's follow-up moment", async () => {
  const id = await toss(owner, "Snoozed follow-up", holder, { due: new Date(Date.now() + 3_600_000).toISOString(), dueHasTime: true });
  const before = await momentFor(owner, id);
  assert.equal(before[0]?.kind, "follow_up", "setup: the owner's follow-up surfaces");
  assert.equal(before[0]?.reason, "due_soon");
  await call(owner, `SELECT public.snooze_thing($1, ${IN_ONE_HOUR})`, [id]);
  assert.deepEqual(await momentFor(owner, id), []);
});

test("SNOOZE-017: snooze_thing refuses a sorted or cancelled Thing", async () => {
  const sorted = await toss(owner, "Snooze sorted", holder);
  await call(holder, "SELECT public.catch_thing($1, NULL)", [sorted]);
  await call(holder, "SELECT public.sort_thing($1)", [sorted]);
  await refused(holder, `SELECT public.snooze_thing($1, ${IN_ONE_HOUR})`, [sorted], /./);
  const cancelled = await toss(owner, "Snooze cancelled", holder);
  await call(owner, "SELECT public.cancel_thing($1, NULL)", [cancelled]);
  await refused(owner, `SELECT public.snooze_thing($1, ${IN_ONE_HOUR})`, [cancelled], /./);
});

test("SNOOZE-017: snooze_thing refuses an unbounded time", async () => {
  const id = await toss(owner, "Snooze forever", holder);
  await refused(holder, "SELECT public.snooze_thing($1, now() + interval '10 years')", [id], /./);
  await refused(holder, "SELECT public.snooze_thing($1, 'infinity'::timestamptz)", [id], /./);
});
