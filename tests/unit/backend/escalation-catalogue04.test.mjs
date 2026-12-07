import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";

/**
 * Catalogue 04 · follow-up delivery, push claims and quiet-hour rows:
 * coey_apply_followups (20261013190000_coey_rereview_fixes.sql),
 * claim_coey_pushes / finish_coey_push (20261013220000_coey_scheduler_and_push.sql),
 * in_quiet_hours and run_daily_maintenance (20260916160000_nudge_escalation.sql).
 * PGlite has one connection, so "concurrent" rows are tested in sequence plus a
 * check of the locking clauses in the function definitions.
 */
let h;
let deva;
let ravi;
let mina;

const connect = async (a, b) => {
  const id = await h.asUser(a.id, (s) => s.value("SELECT (public.send_contact_request($1)).id", [b.id]));
  await h.asUser(b.id, (s) => s.query("SELECT public.respond_contact_request($1, true)", [id]));
};
let keySeq = 0;
const send = (from, holder, title) =>
  h.asUser(from.id, (s) => s.value(
    "SELECT (r->'things'->0->>'thing_id') FROM (SELECT public.coey_create_things($1, $2::jsonb) AS r) x",
    [`esc-cat04-${String(++keySeq).padStart(4, "0")}`, JSON.stringify([{ title, text_raw: title, mode: "work", holder_profile_id: holder.id, pace: "normal" }])],
  ));
const allDay = (p) =>
  h.asUser(p.id, (s) => s.query("SELECT public.set_my_calendar($1::jsonb)", [JSON.stringify({ work_days: [0, 1, 2, 3, 4, 5, 6], work_start: 0, work_end: 1440, home_start: 0, home_end: 1440 })]));
const revisions = (thing, holder) =>
  h.asAdmin((s) => s.one(
    "SELECT COALESCE((SELECT revision FROM public.thing_schedules WHERE thing_id = $1), 0) AS revision, COALESCE((SELECT revision FROM public.profile_calendars WHERE profile_id = $2), 0) AS calendar_revision",
    [thing, holder.id],
  ));
const apply = async (holder, items, date, budget = 10) => {
  const full = [];
  for (const item of items) full.push({ kind: "cadence", ...item, ...(await revisions(item.thing_id, holder)) });
  return h.asService((s) => s.value("SELECT public.coey_apply_followups($1, $2::date, $3::jsonb, $4)", [holder.id, date, JSON.stringify(full), budget]));
};
const coeyNudges = (p) => h.asAdmin((s) => s.query("SELECT id::text, title, payload FROM public.notifications WHERE profile_id = $1 AND kind = 'coey_nudge' ORDER BY created_at", [p.id]));
const fnDef = (name) => h.asAdmin((s) => s.value("SELECT string_agg(pg_get_functiondef(p.oid), E'\\n') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = $1", [name]));
const backdate = (sql, params) =>
  h.asAdmin(async (s) => {
    await s.query("SET session_replication_role = replica");
    try { await s.query(sql, params); } finally { await s.query("SET session_replication_role = origin"); }
  });

before(async () => {
  h = await createHarness();
  deva = await h.createUser("Deva Esc");
  ravi = await h.createUser("Ravi Esc");
  mina = await h.createUser("Mina Esc");
  await connect(deva, ravi);
  await connect(mina, ravi);
  await allDay(ravi);
});
after(async () => { await h?.close(); });

// ------------------------------------------------------------ ESC-020 -----

test("ESC-020: the same holder batch applied twice in sequence delivers and notifies once; the second call delivers nothing", async () => {
  const a = await send(deva, ravi, "Batch twice A");
  const b = await send(mina, ravi, "Batch twice B");
  const step1 = await apply(ravi, [{ thing_id: a, step: 1 }, { thing_id: b, step: 1 }], "2026-12-01");
  assert.equal(step1.delivered, 2);
  const batch = [{ thing_id: a, step: 2 }, { thing_id: b, step: 2 }];
  const first = await apply(ravi, batch, "2026-12-01");
  assert.equal(first.delivered, 2);
  assert.equal(first.pushed, 2);
  const before = (await coeyNudges(ravi)).length;
  const second = await apply(ravi, batch, "2026-12-01");
  assert.equal(second.delivered, 0, "the replayed batch was delivered again");
  assert.equal(second.skipped?.length, 2);
  assert.equal((await coeyNudges(ravi)).length, before, "a second coey_nudge notification was created");
  const counts = await h.asAdmin((s) => s.query("SELECT nudge_count_cycle FROM public.thing_schedules WHERE thing_id = ANY($1::uuid[])", [[a, b]]));
  assert.deepEqual(counts.map((r) => r.nudge_count_cycle), [2, 2]);
});

test("ESC-020: coey_apply_followups takes a per-holder advisory lock and locks each schedule row before the step check", async () => {
  const def = await fnDef("coey_apply_followups");
  assert.match(def, /pg_advisory_xact_lock\(hashtextextended\('coey-followup:' \|\| p_holder::text/);
  assert.match(def, /FROM public\.thing_schedules WHERE thing_id = \(v_item->>'thing_id'\)::uuid FOR UPDATE/);
  assert.match(def, /v\.nudge_count_cycle <> v_step - 1/);
});

// ------------------------------------------------------------ JOB-022 -----

test("JOB-022: two ticks in sequence never send the same follow-up push twice: a claimed row is not claimable again, and a sent row never returns", async () => {
  const t = await send(deva, ravi, "Tick overlap");
  await apply(ravi, [{ thing_id: t, step: 1 }], "2026-12-02");
  const delivered = await apply(ravi, [{ thing_id: t, step: 2 }], "2026-12-02");
  assert.equal(delivered.pushed, 1);
  const id = delivered.notification_id;
  const firstTick = await h.asService((s) => s.query("SELECT id::text FROM public.claim_coey_pushes(500)"));
  assert.ok(firstTick.some((r) => r.id === id), "the first tick did not claim the new follow-up");
  const secondTick = await h.asService((s) => s.query("SELECT id::text FROM public.claim_coey_pushes(500)"));
  assert.equal(secondTick.some((r) => r.id === id), false, "an overlapping tick claimed the same row");
  await h.asService((s) => s.query("SELECT public.finish_coey_push($1, true, NULL)", [id]));
  await backdate("UPDATE public.notifications SET push_last_attempt_at = now() - interval '10 minutes' WHERE id = $1", [id]);
  const later = await h.asService((s) => s.query("SELECT id::text FROM public.claim_coey_pushes(500)"));
  assert.equal(later.some((r) => r.id === id), false, "a pushed row was claimed again");
  const replay = await apply(ravi, [{ thing_id: t, step: 2 }], "2026-12-02");
  assert.equal(replay.delivered, 0, "a replayed tick delivered the follow-up again");
});

test("JOB-022: claim_coey_pushes claims with FOR UPDATE SKIP LOCKED, so concurrent ticks split rows instead of sharing them", async () => {
  const def = await fnDef("claim_coey_pushes");
  assert.match(def, /FOR UPDATE SKIP LOCKED/);
  assert.match(def, /push_last_attempt_at < now\(\) - interval '4 minutes'/);
});

// ----------------------------------------------------------- QUIET-007 ----

test("QUIET-007: a follow-up due inside the holder's quiet hours (but inside working time) is held, not delivered", async () => {
  const quietHolder = await h.createUser("Quiet Esc");
  await connect(deva, quietHolder);
  await allDay(quietHolder);
  await h.asAdmin((s) => s.query("UPDATE public.profiles SET timezone = 'UTC' WHERE id = $1", [quietHolder.id]));
  const hour = await h.asAdmin((s) => s.value("SELECT EXTRACT(hour FROM now() AT TIME ZONE 'UTC')::int"));
  await h.asAdmin((s) => s.query(
    "INSERT INTO public.notification_prefs (profile_id, quiet_start, quiet_end) VALUES ($1, $2, $3) ON CONFLICT (profile_id) DO UPDATE SET quiet_start = EXCLUDED.quiet_start, quiet_end = EXCLUDED.quiet_end",
    [quietHolder.id, hour, (hour + 2) % 24],
  ));
  assert.equal(await h.asService((s) => s.value("SELECT katalist_priv.in_quiet_hours($1)", [quietHolder.id])), true, "fixture: the holder is in quiet hours now");
  const t = await send(deva, quietHolder, "Quiet follow-up");
  const r = await apply(quietHolder, [{ thing_id: t, step: 1 }], "2026-12-03");
  assert.equal(r.delivered, 0, "Coey delivered an automatic follow-up during the holder's quiet hours");
});

// ----------------------------------------------------------- QUIET-011 ----

test("QUIET-011: a profile that never chose a time zone gets the same fallback zone as Coey calendars (Asia/Kolkata), and SQL quiet hours use it", async () => {
  const noZone = await h.createUser("No Zone Esc");
  // profiles.timezone is NOT NULL; a profile that never chose a zone carries the column default.
  await h.asAdmin((s) => s.query("UPDATE public.profiles SET timezone = DEFAULT WHERE id = $1", [noZone.id]));
  assert.equal(await h.asAdmin((s) => s.value("SELECT timezone FROM public.profiles WHERE id = $1", [noZone.id])), "Asia/Kolkata");
  const ist = await h.asAdmin((s) => s.value("SELECT EXTRACT(hour FROM now() AT TIME ZONE 'Asia/Kolkata')::int"));
  // A one-hour window that covers the current Asia/Kolkata hour; UTC is 5.5 h behind, so it never covers UTC too.
  await h.asAdmin((s) => s.query("INSERT INTO public.notification_prefs (profile_id, quiet_start, quiet_end) VALUES ($1, $2, $3)", [noZone.id, ist, (ist + 1) % 24]));
  assert.equal(
    await h.asService((s) => s.value("SELECT katalist_priv.in_quiet_hours($1)", [noZone.id])),
    true,
    "quiet hours fell back to a zone other than Asia/Kolkata",
  );
});

// ------------------------------------------------------------ BRIEF-008 ---

test("BRIEF-008: until M14 ships, the legacy Spring Cleaning rule still runs: any active owned Thing untouched 30+ days counts, whatever its pace", async () => {
  const owner = await h.createUser("Spring Owner Esc");
  const holder = await h.createUser("Spring Holder Esc");
  await connect(owner, holder);
  const create = (title, assignee) =>
    h.asUser(owner.id, (s) => s.value("SELECT (public.create_thing($1, $2, NULL, 'work', NULL, NULL, NULL, false, NULL)).id::text", [title, assignee?.actorId ?? null]));
  const later = await create("Parked in Later", holder);
  await h.asUser(holder.id, (s) => s.query("SELECT public.catch_thing($1, 'later')", [later]));
  const next = await create("Left at Next", null);
  const fresh = await create("Touched last week", null);
  await backdate("UPDATE public.things SET updated_at = now() - interval '31 days' WHERE id = ANY($1::uuid[])", [[later, next]]);
  await backdate("UPDATE public.things SET updated_at = now() - interval '7 days' WHERE id = $1", [fresh]);
  await h.asAdmin((s) => s.query("UPDATE public.profiles SET timezone = 'UTC' WHERE id = $1", [owner.id]));
  await h.asAdmin((s) => s.query("INSERT INTO public.notification_prefs (profile_id, quiet_start, quiet_end) VALUES ($1, 0, 0) ON CONFLICT (profile_id) DO UPDATE SET quiet_start = 0, quiet_end = 0", [owner.id]));
  assert.equal(await h.asService((s) => s.value("SELECT katalist_priv.in_quiet_hours($1)", [owner.id])), false, "fixture: the owner is not in quiet hours");
  await h.asService((s) => s.query("SELECT public.run_daily_maintenance()"));
  const prompts = await h.asAdmin((s) => s.query("SELECT body FROM public.notifications WHERE profile_id = $1 AND kind = 'spring_clean'", [owner.id]));
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].body, "2 items gathering dust. Shred or revive them?");
});
