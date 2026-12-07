// Catalogue 07, round 2 (backend-sql): profile time zone and calendar revisions (XC-TIME-014), the private-List
// guard (XC-SQL-005), recurrence and relay functions (XC-SQL-006), the schedule sync triggers (XC-SQL-007) and the
// tables without their own row (XC-SQL-020). In-memory PGlite only (tests/support/supabase-rls-harness.mjs).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { connect, createHarness, makeList } from "./_fixtures.mjs";

let h, deva, ravi, priya, chen;
let L;
let keyCounter = 0;
const errorOf = (r) => (r.ok ? "" : String(r.error?.message ?? r.error));
const codeOf = (r) => (r.ok ? null : r.error?.code);

const nextKey = () => `xc-round2-${String(++keyCounter).padStart(4, "0")}`;
/** coey_create_things as `who`; returns the created Thing ids in order. */
const create = (who, items) =>
  h.asUser(who.id, async (s) => (await s.value("SELECT coey_create_things($1, $2::jsonb)", [nextKey(), JSON.stringify(items)])).things.map((t) => t.thing_id));
const sched = (thingId) => h.asAdmin((s) => s.one("SELECT * FROM public.thing_schedules WHERE thing_id = $1", [thingId]));
const rules = (thingId) => h.asAdmin(async (s) => (await s.query("SELECT rule_id FROM public.thing_transitions WHERE thing_id = $1 ORDER BY id", [thingId])).map((r) => r.rule_id));
const catchAndSort = async (who, thingId) => {
  await h.asUser(who.id, (s) => s.query("SELECT catch_thing($1, 'next')", [thingId]));
  await h.asUser(who.id, (s) => s.query("SELECT sort_thing($1)", [thingId]));
};
const dateAnchor = (date) => ({ at: `${date}T13:00:00.000Z`, date, precision: "date", source: "typed", accepted: true, phrase: "x" });

before(async () => {
  h = await createHarness();
  deva = await h.createUser("Deva Sender", { phone: "+919000000901" });
  ravi = await h.createUser("Ravi Holder", { phone: "+919000000902" });
  priya = await h.createUser("Priya Next", { phone: "+919000000903" });
  chen = await h.createUser("Chen Outsider", { phone: "+919000000904" });
  await connect(h, deva, ravi);
  await connect(h, deva, priya);
  L = await makeList(h, deva, [[ravi, "collaborator"]], { name: "Shared Round 2" });
});
after(async () => {
  await h?.close();
});

// ── XC-TIME-014: profile time zone change ──────────────────────────────────
test("XC-TIME-014: a time zone change creates or bumps the calendar revision (trg_profiles_timezone_calendar); an unchanged zone does not", async () => {
  const u = await h.createUser("Tara Zone", { phone: "+919000000911" });
  assert.equal(await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.profile_calendars WHERE profile_id = $1", [u.id])), 0, "no calendar row yet");
  await h.asUser(u.id, (s) => s.run("UPDATE public.profiles SET timezone = 'America/New_York' WHERE id = $1", [u.id]));
  const rev = () => h.asAdmin((s) => s.value("SELECT revision FROM public.profile_calendars WHERE profile_id = $1", [u.id]));
  const first = await rev();
  assert.ok(first >= 1, "the zone change created the calendar row");
  await h.asUser(u.id, (s) => s.run("UPDATE public.profiles SET timezone = 'Europe/London' WHERE id = $1", [u.id]));
  assert.equal(await rev(), first + 1, "a second zone change bumps the revision");
  await h.asUser(u.id, (s) => s.run("UPDATE public.profiles SET timezone = 'Europe/London' WHERE id = $1", [u.id]));
  assert.equal(await rev(), first + 1, "the same zone again is not a calendar change");
  await h.asUser(u.id, (s) => s.run("UPDATE public.profiles SET display_name = 'Tara Renamed' WHERE id = $1", [u.id]));
  assert.equal(await rev(), first + 1, "other profile edits are not calendar changes");
});

test("XC-TIME-014: after a time zone change a date-only due stays on the same calendar date in the new zone; a timed due keeps its instant", async () => {
  const u = await h.createUser("Isha Mover", { phone: "+919000000912" });
  await h.asUser(u.id, (s) => s.run("UPDATE public.profiles SET timezone = 'Asia/Kolkata' WHERE id = $1", [u.id]));
  // Date-only due "10 Dec 2026" stored as the start of that day in the profile zone (IST): 2026-12-09T18:30Z.
  const dateOnly = await h.asUser(u.id, (s) =>
    s.value("SELECT (create_thing('Date-only due', NULL, NULL, NULL, NULL, NULL, '2026-12-09T18:30:00Z'::timestamptz, false, NULL)).id"),
  );
  const timed = await h.asUser(u.id, (s) =>
    s.value("SELECT (create_thing('Timed due', NULL, NULL, NULL, NULL, NULL, '2026-12-10T09:30:00Z'::timestamptz, true, NULL)).id"),
  );
  await h.asUser(u.id, (s) => s.run("UPDATE public.profiles SET timezone = 'America/New_York' WHERE id = $1", [u.id]));
  const rows = await h.asAdmin((s) =>
    s.query(
      "SELECT id, due_at, (due_at AT TIME ZONE 'America/New_York')::date::text AS local_date, (due_at AT TIME ZONE 'America/New_York')::time::text AS local_time FROM public.things WHERE id = ANY($1)",
      [[dateOnly, timed]],
    ),
  );
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(new Date(byId[timed].due_at).toISOString(), "2026-12-10T09:30:00.000Z", "a timed due is an instant and does not move");
  assert.equal(byId[dateOnly].local_date, "2026-12-10", "the date-only due is still 10 Dec for the person in their new zone");
  assert.equal(byId[dateOnly].local_time, "00:00:00", "and is again stored as the start of that day in the new zone");
});

// ── XC-SQL-005: block_private_list_link ───────────────────────────────────
for (const [label, item] of [
  ["a private wait", (tracked) => ({ title: "Private wait", text_raw: "Waiting on Ravi", mode: "work", private_wait: true, tracked_profile_id: tracked.id, list_id: L })],
  ["an unresolved capture", () => ({ title: "Keep to myself", text_raw: "Keep this to myself", mode: "work", inbox_reason: "unresolved_capture", list_id: L })],
]) {
  test(`XC-SQL-005: ${label} is created without the List and cannot be moved into a shared List later (42501)`, async () => {
    const [thingId] = await create(deva, [item(ravi)]);
    assert.equal(await h.asAdmin((s) => s.value("SELECT list_id FROM public.things WHERE id = $1", [thingId])), null, "never created inside the List");
    const move = await h.probe("admin", (s) => s.run("UPDATE public.things SET list_id = $2 WHERE id = $1", [thingId, L]));
    assert.equal(move.ok, false, "the move went through");
    assert.equal(codeOf(move), "42501");
    assert.match(errorOf(move), /a private Thing cannot be moved into a shared List/);
    const viaList = await h.asUser(ravi.id, (s) => s.value("SELECT count(*)::int FROM public.things WHERE id = $1", [thingId]));
    assert.equal(viaList, 0, "a List member cannot see it");
  });
}

test("XC-SQL-005: an ordinary Thing is not stopped by block_private_list_link (the general List-move rule answers instead)", async () => {
  const [thingId] = await create(deva, [{ title: "Ordinary", text_raw: "Ordinary note", mode: "work" }]);
  const move = await h.probe("admin", (s) => s.run("UPDATE public.things SET list_id = $2 WHERE id = $1", [thingId, L]));
  assert.equal(move.ok, false);
  assert.doesNotMatch(errorOf(move), /private Thing/);
  assert.match(errorOf(move), /moving a Thing between Lists is not supported/);
  const trigger = await h.asAdmin((s) =>
    s.one("SELECT t.tgenabled, p.proname FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgname = 'trg_things_block_private_list'"),
  );
  assert.deepEqual(trigger, { tgenabled: "O", proname: "block_private_list_link" });
});

// ── XC-SQL-006: recurrence and relay ───────────────────────────────────────
const weekly = { freq: "weekly", weekdays: ["mon"], monthDay: null, phrase: "every Monday" };

test("XC-SQL-006: spawn_on_sort (trg_things_spawn_occurrence) fires only on the move to Sorted, never on Catch or Cancel", async () => {
  const [a, b] = await create(deva, [
    { title: "Weekly invoice", text_raw: "Ravi every Monday send invoice", mode: "work", holder_profile_id: ravi.id, recurrence: weekly, action_time: dateAnchor("2035-01-01") },
    { title: "Weekly report", text_raw: "Ravi every Monday report", mode: "work", holder_profile_id: ravi.id, recurrence: weekly, action_time: dateAnchor("2035-01-01") },
  ]);
  const spawned = (id) => h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.thing_schedules WHERE occurrence_of = $1", [id]));
  await h.asUser(ravi.id, (s) => s.query("SELECT catch_thing($1, 'next')", [a]));
  assert.equal(await spawned(a), 0, "Catch does not spawn");
  await h.asUser(deva.id, (s) => s.query("SELECT cancel_thing($1, 'not needed')", [b]));
  assert.equal(await spawned(b), 0, "Cancel does not spawn");
  await h.asUser(ravi.id, (s) => s.query("SELECT sort_thing($1)", [a]));
  assert.equal(await spawned(a), 1, "Sort spawns the next occurrence");
  const trigger = await h.asAdmin((s) => s.one("SELECT p.proname FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgname = 'trg_things_spawn_occurrence'"));
  assert.equal(trigger.proname, "spawn_on_sort");
});

test("XC-SQL-006: spawn_next_occurrence dates the next Thing with next_occurrence_date in the holder's zone, once, and ignores non-recurring Things", async () => {
  const [first, plain] = await create(deva, [
    { title: "Monday invoice", text_raw: "Ravi every Monday invoice", mode: "work", holder_profile_id: ravi.id, recurrence: weekly, action_time: dateAnchor("2035-01-01") },
    { title: "One-off", text_raw: "Ravi one-off", mode: "work", holder_profile_id: ravi.id },
  ]);
  await catchAndSort(ravi, first);
  const next = await h.asAdmin((s) =>
    s.one(
      "SELECT s.*, t.due_at, t.due_has_time, t.work_status::text AS work_status, t.acknowledgement::text AS ack FROM public.thing_schedules s JOIN public.things t ON t.id = s.thing_id WHERE s.occurrence_of = $1",
      [first],
    ),
  );
  const expected = await h.asAdmin((s) => s.value("SELECT katalist_priv.next_occurrence_date($1::jsonb, '2035-01-01'::date)::text", [JSON.stringify(weekly)]));
  assert.equal(expected, "2035-01-08");
  assert.equal(next.action_time.date, expected, "date comes from next_occurrence_date");
  // precision 'date' -> the holder's work_end (default 18:30) in the holder's zone (default Asia/Kolkata) = 13:00Z.
  assert.equal(new Date(next.due_at).toISOString(), "2035-01-08T13:00:00.000Z");
  assert.equal(next.due_has_time, false);
  assert.equal(next.holder_profile_id, ravi.id);
  assert.equal(next.sender_profile_id, deva.id);
  const firstSeries = (await sched(first)).series_id;
  assert.equal(next.series_id, firstSeries ?? first, "the next occurrence joins the first Thing's series");
  assert.equal(next.lane_rule, "L11");
  assert.deepEqual([next.work_status, next.ack], ["not_started", "waiting_for_catch"]);
  assert.deepEqual(await rules(next.thing_id), ["L11"]);
  const again = await h.asAdmin((s) => s.value("SELECT katalist_priv.spawn_next_occurrence($1)", [first]));
  assert.equal(again, null, "a second call creates nothing");
  assert.equal(await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.thing_schedules WHERE occurrence_of = $1", [first])), 1);
  assert.equal(await h.asAdmin((s) => s.value("SELECT katalist_priv.spawn_next_occurrence($1)", [plain])), null, "no recurrence, no next Thing");
});

test("XC-SQL-006: advance_chain hands the next step to the next person once and stops after the last step", async () => {
  const [step0] = await create(deva, [{ title: "Approve scheme", text_raw: "Ask Ravi to get Priya to approve", mode: "work", chain: [ravi.id, priya.id] }]);
  await catchAndSort(ravi, step0);
  const step1 = await h.asAdmin((s) => s.one("SELECT * FROM public.thing_schedules WHERE chain_step_of = $1", [step0]));
  assert.equal(step1.holder_profile_id, priya.id);
  assert.equal(step1.chain_index, 1);
  assert.equal(step1.lane_rule, "C9");
  assert.deepEqual(await rules(step1.thing_id), ["C9"]);
  assert.equal(await h.asAdmin((s) => s.value("SELECT katalist_priv.advance_chain($1)", [step0])), null, "calling it again creates nothing");
  assert.equal(await h.asAdmin((s) => s.value("SELECT katalist_priv.advance_chain($1)", [step1.thing_id])), null, "the last step has no next step");
  assert.equal(await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.thing_schedules WHERE chain_step_of = ANY($1)", [[step0, step1.thing_id]])), 1);
});

test("XC-SQL-006: when the next person in a chain is no longer connected, Sort still succeeds and the relay stops quietly", async () => {
  const sam = await h.createUser("Sam Chain", { phone: "+919000000913" });
  await connect(h, deva, sam);
  const [step0] = await create(deva, [{ title: "Relay", text_raw: "Ask Ravi to get Sam to sign", mode: "work", chain: [ravi.id, sam.id] }]);
  await h.asUser(ravi.id, (s) => s.query("SELECT catch_thing($1, 'next')", [step0]));
  await h.asUser(deva.id, (s) => s.query("SELECT disconnect_contact($1)", [sam.id]));
  const sorted = await h.probe({ user: ravi.id }, (s) => s.query("SELECT sort_thing($1)", [step0]));
  assert.equal(sorted.ok, true, errorOf(sorted));
  await h.asUser(ravi.id, (s) => s.query("SELECT sort_thing($1)", [step0]));
  assert.equal((await sched(step0)).state, "sorted");
  assert.equal(await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.thing_schedules WHERE chain_step_of = $1", [step0])), 0);
});

test("XC-SQL-006: lock_schedule takes a row lock (SELECT … FOR UPDATE) for a viewer and refuses a caller who cannot see the Thing", async () => {
  const [thingId] = await create(deva, [{ title: "Lock me", text_raw: "Ravi lock me", mode: "work", holder_profile_id: ravi.id }]);
  // lock_schedule is internal (no EXECUTE for authenticated); call it as postgres carrying the caller's JWT.
  const asCaller = (who) =>
    h.probe({ user: who.id, role: "postgres" }, async (s) => {
      const row = await s.one("SELECT (katalist_priv.lock_schedule($1)).thing_id AS id", [thingId]);
      const modes = (await s.query("SELECT mode FROM pg_locks WHERE locktype = 'relation' AND relation = 'public.thing_schedules'::regclass AND pid = pg_backend_pid()")).map((r) => r.mode);
      return { id: row.id, modes };
    });
  const holder = await asCaller(ravi);
  assert.equal(holder.ok, true, errorOf(holder));
  assert.equal(holder.result.id, thingId);
  assert.ok(holder.result.modes.includes("RowShareLock"), `expected a FOR UPDATE row lock, saw ${holder.result.modes.join(", ")}`);
  const outsider = await asCaller(chen);
  assert.equal(outsider.ok, false);
  assert.match(errorOf(outsider), /Thing not found/);
  const direct = await h.probe({ user: ravi.id }, (s) => s.query("SELECT katalist_priv.lock_schedule($1)", [thingId]));
  assert.equal(direct.ok, false, "authenticated cannot call lock_schedule directly");
});

test("XC-SQL-006: schedule_snapshot records state, holder, lane and inbox, and transitions store it before and after a move", async () => {
  const [thingId] = await create(deva, [{ title: "Snapshot", text_raw: "Ravi snapshot", mode: "work", holder_profile_id: ravi.id }]);
  const snap = await h.asAdmin((s) => s.value("SELECT katalist_priv.schedule_snapshot(s) FROM public.thing_schedules s WHERE thing_id = $1", [thingId]));
  assert.deepEqual(Object.keys(snap).sort(), ["holder", "inbox", "lane", "state"]);
  assert.equal(snap.state, "open");
  assert.equal(snap.holder, ravi.id);
  await h.asUser(ravi.id, (s) => s.query("SELECT coey_wrong_person($1)", [thingId]));
  const last = await h.asAdmin((s) => s.one("SELECT from_state, to_state, rule_id FROM public.thing_transitions WHERE thing_id = $1 ORDER BY id DESC LIMIT 1", [thingId]));
  assert.equal(last.rule_id, "C14");
  assert.deepEqual(last.from_state, snap, "from_state is the snapshot before the move");
  const after = await h.asAdmin((s) => s.value("SELECT katalist_priv.schedule_snapshot(s) FROM public.thing_schedules s WHERE thing_id = $1", [thingId]));
  assert.deepEqual(last.to_state, after);
  assert.deepEqual([after.state, after.holder, after.inbox], ["with_sender", deva.id, "wrong_person"]);
});

// ── XC-SQL-007: schedule sync triggers ─────────────────────────────────────
test("XC-SQL-007: sync_schedule_from_thing (trg_things_sync_schedule) follows Catch (M2), a status change (M7) and Cancel; a Thing without a schedule is untouched", async () => {
  const [a, b] = await create(deva, [
    { title: "Sync A", text_raw: "Ravi sync A", mode: "work", holder_profile_id: ravi.id },
    { title: "Sync B", text_raw: "Ravi sync B", mode: "work", holder_profile_id: ravi.id },
  ]);
  const r0 = (await sched(a)).revision;
  await h.asUser(ravi.id, (s) => s.query("SELECT catch_thing($1, 'next')", [a]));
  const caught = await sched(a);
  assert.equal(caught.state, "caught");
  assert.ok(caught.revision > r0, "Catch bumps the revision");
  await h.asAdmin((s) => s.query("UPDATE public.thing_schedules SET nudge_count_cycle = 2, last_activity_at = now() - interval '2 days' WHERE thing_id = $1", [a]));
  await h.asUser(ravi.id, (s) => s.query("SELECT set_work_status($1, 'under_progress')", [a]));
  const progressed = await sched(a);
  assert.equal(progressed.nudge_count_cycle, 0, "a status change resets the nudge cycle");
  assert.ok(new Date(progressed.last_activity_at) > new Date(Date.now() - 60_000));
  await h.asUser(deva.id, (s) => s.query("SELECT cancel_thing($1, 'dropped')", [b]));
  assert.equal((await sched(b)).state, "sorted", "Cancel closes the schedule");
  const ra = await rules(a);
  assert.deepEqual(ra.slice(-2), ["M2", "M7"], ra.join(","));
  assert.ok((await rules(b)).includes("CANCEL"));
  const bare = await h.asUser(deva.id, (s) => s.value("SELECT (create_thing('No schedule', NULL, NULL, NULL, NULL, NULL, NULL, false, NULL)).id"));
  const done = await h.probe({ user: deva.id }, async (s) => {
    await s.query("SELECT catch_thing($1, 'next')", [bare]);
    await s.query("SELECT set_work_status($1, 'under_progress')", [bare]);
    return s.value("SELECT count(*)::int FROM public.thing_transitions WHERE thing_id = $1", [bare]);
  });
  assert.equal(done.ok, true, errorOf(done));
  assert.equal(done.result, 0, "no schedule, no transition");
});

test("XC-SQL-007: sync_schedule_from_comment (trg_comments_sync_schedule): a holder's comment resets the nudge cycle and bumps the revision; the sender's does not", async () => {
  const [thingId] = await create(deva, [{ title: "Comment sync", text_raw: "Ravi comment sync", mode: "work", holder_profile_id: ravi.id }]);
  await h.asAdmin((s) => s.query("UPDATE public.thing_schedules SET nudge_count_cycle = 2, last_activity_at = now() - interval '3 days' WHERE thing_id = $1", [thingId]));
  const before = await sched(thingId);
  await h.asAdmin((s) => s.query("INSERT INTO public.thing_comments (thing_id, author_actor_id, body) VALUES ($1, $2, 'any update?')", [thingId, deva.actorId]));
  const afterSender = await sched(thingId);
  assert.equal(afterSender.nudge_count_cycle, 2, "the sender's comment is not holder activity");
  assert.equal(afterSender.revision, before.revision);
  await h.asAdmin((s) => s.query("INSERT INTO public.thing_comments (thing_id, author_actor_id, body) VALUES ($1, $2, 'on it')", [thingId, ravi.actorId]));
  const afterHolder = await sched(thingId);
  assert.equal(afterHolder.nudge_count_cycle, 0);
  assert.equal(afterHolder.revision, before.revision + 1);
  assert.ok(new Date(afterHolder.last_activity_at) > new Date(Date.now() - 60_000));
});

test("XC-SQL-007: sync_schedule_from_snooze (trg_snooze_sync_schedule): the holder's snooze sets and clears snooze_until with a revision bump; someone else's snooze does not", async () => {
  const [thingId] = await create(deva, [{ title: "Snooze sync", text_raw: "Ravi snooze sync", mode: "work", holder_profile_id: ravi.id }]);
  const r0 = (await sched(thingId)).revision;
  const until = "2035-01-01T09:00:00.000Z";
  await h.asAdmin((s) => s.query("INSERT INTO public.thing_snooze (profile_id, thing_id, snoozed_until) VALUES ($1, $2, $3)", [deva.id, thingId, until]));
  assert.equal((await sched(thingId)).snooze_until, null, "the sender's own snooze does not move the holder's schedule");
  await h.asAdmin((s) => s.query("INSERT INTO public.thing_snooze (profile_id, thing_id, snoozed_until) VALUES ($1, $2, $3)", [ravi.id, thingId, until]));
  const snoozed = await sched(thingId);
  assert.equal(new Date(snoozed.snooze_until).toISOString(), until);
  assert.equal(snoozed.revision, r0 + 1);
  await h.asAdmin((s) => s.query("DELETE FROM public.thing_snooze WHERE profile_id = $1 AND thing_id = $2", [ravi.id, thingId]));
  const woke = await sched(thingId);
  assert.equal(woke.snooze_until, null);
  assert.equal(woke.revision, r0 + 2);
});

test("XC-SQL-007: bump_schedule_revision (trg_schedules_bump_revision) bumps once for a cadence change, never for a non-cadence column", async () => {
  const [thingId] = await create(deva, [{ title: "Revision", text_raw: "Ravi revision", mode: "work", holder_profile_id: ravi.id, pace: "normal" }]);
  const r0 = (await sched(thingId)).revision;
  await h.asAdmin((s) => s.query("UPDATE public.thing_schedules SET pace = 'urgent' WHERE thing_id = $1", [thingId]));
  assert.equal((await sched(thingId)).revision, r0 + 1, "a direct pace change bumps");
  await h.asAdmin((s) => s.query("UPDATE public.thing_schedules SET lane_holder = 'now', concern_sender = 'calm' WHERE thing_id = $1", [thingId]));
  assert.equal((await sched(thingId)).revision, r0 + 1, "projection columns are not cadence inputs");
  await h.asAdmin((s) => s.query("UPDATE public.thing_schedules SET pace = 'chill', revision = revision + 1 WHERE thing_id = $1", [thingId]));
  assert.equal((await sched(thingId)).revision, r0 + 2, "an explicit bump is not doubled");
});

test("XC-SQL-007: bump_calendar_revision (trg_calendars_bump_revision) bumps on every calendar update, starting at 1", async () => {
  const u = await h.createUser("Cal Owner", { phone: "+919000000914" });
  await h.asUser(u.id, (s) => s.query("SELECT set_my_calendar($1::jsonb)", [JSON.stringify({ work_start: 540, work_end: 1080 })]));
  const rev = () => h.asAdmin((s) => s.value("SELECT revision FROM public.profile_calendars WHERE profile_id = $1", [u.id]));
  const first = await rev();
  await h.asUser(u.id, (s) => s.query("SELECT set_my_calendar($1::jsonb)", [JSON.stringify({ work_start: 600, work_end: 1080 })]));
  assert.equal(await rev(), first + 1);
  await h.asAdmin((s) => s.query("UPDATE public.profile_calendars SET holidays = '{2035-01-26}' WHERE profile_id = $1", [u.id]));
  assert.equal(await rev(), first + 2, "a direct update bumps too");
  const fresh = await h.createUser("Cal Fresh", { phone: "+919000000915" });
  await h.asAdmin((s) => s.query("INSERT INTO public.profile_calendars (profile_id) VALUES ($1)", [fresh.id]));
  assert.equal(await h.asAdmin((s) => s.value("SELECT revision FROM public.profile_calendars WHERE profile_id = $1", [fresh.id])), 1);
});

test("XC-SQL-007: bump_calendar_on_timezone (trg_profiles_timezone_calendar) turns a time zone change into a calendar revision", async () => {
  const u = await h.createUser("Zone Calendar", { phone: "+919000000916" });
  await h.asUser(u.id, (s) => s.query("SELECT set_my_calendar($1::jsonb)", [JSON.stringify({ work_start: 540, work_end: 1080 })]));
  const rev = () => h.asAdmin((s) => s.value("SELECT revision FROM public.profile_calendars WHERE profile_id = $1", [u.id]));
  const r0 = await rev();
  await h.asUser(u.id, (s) => s.run("UPDATE public.profiles SET timezone = 'Asia/Dubai' WHERE id = $1", [u.id]));
  assert.equal(await rev(), r0 + 1);
  const trigger = await h.asAdmin((s) => s.one("SELECT p.proname FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgname = 'trg_profiles_timezone_calendar'"));
  assert.equal(trigger.proname, "bump_calendar_on_timezone");
});

// ── XC-SQL-020: thing_transitions and thing_list_label ─────────────────────
test("XC-SQL-020: thing_transitions are readable by the sender and holder only and append-only for users", async () => {
  const [thingId] = await create(deva, [{ title: "History", text_raw: "Ravi history", mode: "work", holder_profile_id: ravi.id }]);
  const count = (who) => h.asUser(who.id, (s) => s.value("SELECT count(*)::int FROM public.thing_transitions WHERE thing_id = $1", [thingId]));
  assert.ok((await count(deva)) >= 1, "sender reads the history");
  assert.ok((await count(ravi)) >= 1, "holder reads the history");
  assert.equal(await count(chen), 0, "an outsider reads nothing");
  for (const who of [deva, ravi]) {
    const ins = await h.probe({ user: who.id }, (s) =>
      s.run("INSERT INTO public.thing_transitions (thing_id, actor_kind, to_state, rule_id) VALUES ($1, 'user', '{}'::jsonb, 'FAKE')", [thingId]),
    );
    assert.equal(ins.ok, false, `${who.name} inserted a transition`);
    const upd = await h.probe({ user: who.id }, (s) => s.run("UPDATE public.thing_transitions SET rule_id = 'EDITED' WHERE thing_id = $1", [thingId]));
    assert.ok(!upd.ok || upd.result.affectedRows === 0, `${who.name} edited a transition`);
    const del = await h.probe({ user: who.id }, (s) => s.run("DELETE FROM public.thing_transitions WHERE thing_id = $1", [thingId]));
    assert.ok(!del.ok || del.result.affectedRows === 0, `${who.name} deleted a transition`);
  }
  const anon = await h.probe("anon", (s) => s.query("SELECT 1 FROM public.thing_transitions LIMIT 1"));
  assert.ok(!anon.ok || anon.result.length === 0, "anon reads nothing");
});

test("XC-SQL-020: the thing_list_label view runs with the caller's rights: List members see the label, outsiders and anon see nothing, nobody writes through it", async () => {
  const thingId = await h.asUser(deva.id, (s) => s.value("SELECT (create_thing('Labelled', NULL, NULL, NULL, NULL, NULL, NULL, false, $1)).id", [L]));
  const label = (who) => h.asUser(who.id, (s) => s.query("SELECT list_id, list_name FROM public.thing_list_label WHERE thing_id = $1", [thingId]));
  assert.deepEqual((await label(deva)).map((r) => r.list_name), ["Shared Round 2"]);
  assert.deepEqual((await label(ravi)).map((r) => r.list_name), ["Shared Round 2"], "a List member sees it");
  assert.deepEqual(await label(chen), [], "an outsider sees nothing");
  const anon = await h.probe("anon", (s) => s.query("SELECT 1 FROM public.thing_list_label WHERE thing_id = $1", [thingId]));
  assert.ok(!anon.ok || anon.result.length === 0, "anon sees nothing");
  const options = await h.asAdmin((s) => s.value("SELECT reloptions::text FROM pg_class WHERE oid = 'public.thing_list_label'::regclass"));
  assert.match(String(options), /security_invoker=(on|true)/);
  const write = await h.probe({ user: deva.id }, (s) => s.run("UPDATE public.thing_list_label SET list_name = 'Hacked' WHERE thing_id = $1", [thingId]));
  assert.equal(write.ok, false, "the join view is not writable");
});

test("XC-SQL-020: coey_check_dismissals cannot be written directly or reached by anon; record_check_dismissal needs a session", async () => {
  const ins = await h.probe({ user: chen.id }, (s) => s.run("INSERT INTO public.coey_check_dismissals (profile_id, check_id, count) VALUES ($1, 'DueSoon', 99)", [chen.id]));
  assert.equal(ins.ok, false, "direct insert");
  const del = await h.probe({ user: chen.id }, (s) => s.run("DELETE FROM public.coey_check_dismissals"));
  assert.ok(!del.ok || del.result.affectedRows === 0, "direct delete");
  const anonRead = await h.probe("anon", (s) => s.query("SELECT 1 FROM public.coey_check_dismissals"));
  assert.ok(!anonRead.ok || anonRead.result.length === 0, "anon read");
  const anonCall = await h.probe("anon", (s) => s.value("SELECT public.record_check_dismissal('DueSoon')"));
  assert.ok(!anonCall.ok, "anon recorded a dismissal");
});
