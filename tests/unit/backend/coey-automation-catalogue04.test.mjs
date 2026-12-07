import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";

/**
 * Catalogue 04 · caps, quiet hours, daily maintenance, Coey push claims,
 * Catch Up receipts and the notifications feed (20260818151008,
 * 20260916160000, 20260918120000, 20261013220000, 20260825125932).
 *
 * The SQL reads now(), so time rules are set up relative to the current hour
 * or by back-dating seed rows; no test waits on the clock.
 */
let h;
let asha;
let bala;
let chitra;

const connect = async (a, b) => {
  const id = await h.asUser(a.id, (s) => s.value("SELECT (public.send_contact_request($1)).id", [b.id]));
  await h.asUser(b.id, (s) => s.query("SELECT public.respond_contact_request($1, true)", [id]));
};
const toss = (by, title, assignee = null) =>
  h.asUser(by.id, (s) =>
    s.value("SELECT (public.create_thing($1, $2, NULL, 'work', NULL, NULL, NULL, false, NULL)).id", [title, assignee?.actorId ?? null]));
const refused = async (who, sql, params, pattern) => {
  const r = await h.probe(who === "anon" ? "anon" : who === "service" ? "service" : { user: who.id }, (s) => s.query(sql, params));
  assert.equal(r.ok, false, `expected a refusal matching ${pattern}, but the call succeeded`);
  if (pattern) assert.match(r.error.message, pattern);
};
const backdate = (sql, params) =>
  h.asAdmin(async (s) => {
    await s.query("SET session_replication_role = replica");
    try { await s.query(sql, params); } finally { await s.query("SET session_replication_role = origin"); }
  });
const hourIn = (tz) => h.asAdmin((s) => s.value("SELECT EXTRACT(hour FROM now() AT TIME ZONE $1)::int", [tz]));
const setPrefs = (p, start, end) =>
  h.asAdmin((s) => s.query("INSERT INTO public.notification_prefs (profile_id, quiet_start, quiet_end) VALUES ($1, $2, $3) ON CONFLICT (profile_id) DO UPDATE SET quiet_start = EXCLUDED.quiet_start, quiet_end = EXCLUDED.quiet_end", [p.id, start, end]));
const clearPrefs = (p) => h.asAdmin((s) => s.query("DELETE FROM public.notification_prefs WHERE profile_id = $1", [p.id]));
const setTz = (p, tz) => h.asAdmin((s) => s.query("UPDATE public.profiles SET timezone = $2 WHERE id = $1", [p.id, tz]));
const quiet = (p) => h.asService((s) => s.value("SELECT katalist_priv.in_quiet_hours($1)", [p.id]));
const canSend = (p, type, thing = null) => h.asService((s) => s.value("SELECT katalist_priv.can_send($1, $2, $3)", [p.id, type, thing]));
const log = (p, type, ago, thing = null) =>
  h.asAdmin((s) => s.query("INSERT INTO public.notification_log (profile_id, type, thing_id, created_at) VALUES ($1, $2, $3, now() - $4::interval)", [p.id, type, thing, ago]));
const clearLog = (p) => h.asAdmin((s) => s.query("DELETE FROM public.notification_log WHERE profile_id = $1", [p.id]));
const notifications = (p, kind) => h.asAdmin((s) => s.query("SELECT id::text, title, body, kind FROM public.notifications WHERE profile_id = $1 AND kind = $2 ORDER BY created_at", [p.id, kind]));
const insertNotification = (p, fields = {}) =>
  h.asAdmin((s) => s.value(
    `INSERT INTO public.notifications (profile_id, kind, title, body, created_at, push_attempts, push_last_attempt_at, pushed_at)
     VALUES ($1, $2, $3, $4, now() - $5::interval, $6, $7, $8) RETURNING id::text`,
    [p.id, fields.kind ?? "coey_nudge", fields.title ?? "A Thing is waiting in your court", fields.body ?? null, fields.ago ?? "1 minute", fields.attempts ?? 0, fields.lastAttempt ?? null, fields.pushedAt ?? null]));

before(async () => {
  h = await createHarness();
  asha = await h.createUser("Asha Auto");
  bala = await h.createUser("Bala Auto");
  chitra = await h.createUser("Chitra Auto");
  await connect(asha, bala);
});
after(async () => { await h?.close(); });

// ----------------------------------------------------------- caps --------

test("ESC-004: can_send blocks an auto_nudge for the same Thing within 24 h, but not for another Thing or after 24 h", async () => {
  const t1 = await toss(asha, "Cap thing 1", bala);
  const t2 = await toss(asha, "Cap thing 2", bala);
  await clearLog(bala);
  await log(bala, "auto_nudge", "23 hours", t1);
  assert.equal(await canSend(bala, "auto_nudge", t1), false);
  assert.equal(await canSend(bala, "auto_nudge", t2), true);
  await clearLog(bala);
  await log(bala, "auto_nudge", "25 hours", t1);
  assert.equal(await canSend(bala, "auto_nudge", t1), true);
});

test("ESC-004: can_send caps morning_brief at 20 h, spring_clean and upgrade at 7 days, reactivation at 2 in 14 days; streak is always allowed", async () => {
  const cases = [
    ["morning_brief", "19 hours", false], ["morning_brief", "21 hours", true],
    ["spring_clean", "6 days", false], ["spring_clean", "8 days", true],
    ["upgrade", "6 days", false], ["upgrade", "8 days", true],
  ];
  for (const [type, ago, expected] of cases) {
    await clearLog(chitra);
    await log(chitra, type, ago);
    assert.equal(await canSend(chitra, type), expected, `${type} after ${ago}`);
  }
  await clearLog(chitra);
  await log(chitra, "reactivation", "2 days");
  assert.equal(await canSend(chitra, "reactivation"), true);
  await log(chitra, "reactivation", "3 days");
  assert.equal(await canSend(chitra, "reactivation"), false);
  await clearLog(chitra);
  await log(chitra, "reactivation", "15 days");
  await log(chitra, "reactivation", "16 days");
  assert.equal(await canSend(chitra, "reactivation"), true, "sends older than 14 days do not count");
  assert.equal(await canSend(chitra, "streak"), true);
  await clearLog(chitra);
});

test("ESC-025: notification_log and thing_nudge_state are readable only by their owner or Thing viewers, and never writable by users", async () => {
  await clearLog(asha);
  await log(asha, "morning_brief", "1 hour");
  assert.equal(await h.asUser(asha.id, (s) => s.value("SELECT count(*)::int FROM public.notification_log")), 1);
  assert.equal(await h.asUser(bala.id, (s) => s.value("SELECT count(*)::int FROM public.notification_log WHERE profile_id = $1", [asha.id])), 0);
  await refused(asha, "INSERT INTO public.notification_log (profile_id, type) VALUES ($1, 'morning_brief')", [asha.id]);
  const t = await toss(asha, "Nudge state", bala);
  await h.asAdmin((s) => s.query("INSERT INTO public.thing_nudge_state (thing_id, to_actor_id) VALUES ($1, $2)", [t, bala.actorId]));
  assert.equal(await h.asUser(bala.id, (s) => s.value("SELECT count(*)::int FROM public.thing_nudge_state WHERE thing_id = $1", [t])), 1);
  assert.equal(await h.asUser(chitra.id, (s) => s.value("SELECT count(*)::int FROM public.thing_nudge_state WHERE thing_id = $1", [t])), 0);
  await refused(bala, "INSERT INTO public.thing_nudge_state (thing_id, to_actor_id) VALUES ($1, $2)", [t, asha.actorId]);
  await clearLog(asha);
});

// ---------------------------------------------------------- quiet hours --

test("QUIET-002: in_quiet_hours is false with no prefs row or start = end, and uses the profile's time zone with start inclusive and end exclusive", async () => {
  await setTz(asha, "Asia/Kolkata");
  await clearPrefs(asha);
  assert.equal(await quiet(asha), false, "no prefs row");
  const hr = await hourIn("Asia/Kolkata");
  await setPrefs(asha, hr, hr);
  assert.equal(await quiet(asha), false, "start = end");
  await setPrefs(asha, hr, (hr + 1) % 24);
  assert.equal(await quiet(asha), true, "start hour is inside the window");
  await setPrefs(asha, (hr + 22) % 24, hr);
  assert.equal(await quiet(asha), false, "end hour is outside the window");
  const utc = await hourIn("UTC");
  if (utc !== hr) {
    await setPrefs(asha, utc, (utc + 1) % 24);
    assert.equal(await quiet(asha), false, "the UTC hour is not used when the profile has a zone");
  }
  await clearPrefs(asha);
});

test("QUIET-002: with no profile time zone, in_quiet_hours uses Asia/Kolkata", async () => {
  const nullable = await h.asAdmin((s) => s.value("SELECT is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'timezone'"));
  if (nullable !== "YES") return; // a default zone always exists, so the Asia/Kolkata fallback is unreachable
  await h.asAdmin((s) => s.query("UPDATE public.profiles SET timezone = NULL WHERE id = $1", [chitra.id]));
  // A missing or invalid zone falls back to Asia/Kolkata everywhere (decisions T-5 and T-11).
  const kolkata = await hourIn("Asia/Kolkata");
  await setPrefs(chitra, kolkata, (kolkata + 1) % 24);
  assert.equal(await quiet(chitra), true);
  await clearPrefs(chitra);
  await setTz(chitra, "Asia/Kolkata");
});

test("QUIET-003: an invalid profile time zone does not make in_quiet_hours raise", async () => {
  await setTz(chitra, "Mars/Olympus_Mons");
  await setPrefs(chitra, 21, 8);
  const r = await h.probe("service", (s) => s.value("SELECT katalist_priv.in_quiet_hours($1)", [chitra.id]));
  await clearPrefs(chitra);
  await setTz(chitra, "Asia/Kolkata");
  assert.equal(r.ok, true, `in_quiet_hours raised: ${r.error?.message}`);
});

test("QUIET-003: one profile with an invalid time zone does not fail run_daily_maintenance for everyone", async () => {
  await setTz(chitra, "Mars/Olympus_Mons");
  await setPrefs(chitra, 21, 8);
  await toss(chitra, "Chitra active");
  const r = await h.probe("service", (s) => s.value("SELECT public.run_daily_maintenance()"));
  await clearPrefs(chitra);
  await setTz(chitra, "Asia/Kolkata");
  assert.equal(r.ok, true, `run_daily_maintenance raised: ${r.error?.message}`);
});

test("QUIET-004: notification_prefs rows are private to their owner and cannot be written for someone else", async () => {
  await setPrefs(asha, 22, 7);
  assert.equal(await h.asUser(bala.id, (s) => s.value("SELECT count(*)::int FROM public.notification_prefs WHERE profile_id = $1", [asha.id])), 0);
  await refused(bala, "INSERT INTO public.notification_prefs (profile_id, quiet_start, quiet_end) VALUES ($1, 1, 2)", [asha.id]);
  const upd = await h.asUser(bala.id, (s) => s.run("UPDATE public.notification_prefs SET quiet_start = 3 WHERE profile_id = $1", [asha.id]));
  assert.equal(upd.affectedRows, 0);
  const own = await h.asUser(asha.id, (s) => s.run("UPDATE public.notification_prefs SET quiet_start = 23 WHERE profile_id = $1", [asha.id]));
  assert.equal(own.affectedRows, 1);
  await clearPrefs(asha);
});

test("QUIET-005: quiet hours outside 0–23 are rejected", async () => {
  for (const [start, end] of [[24, 8], [-1, 8], [21, 25]]) {
    const r = await h.probe({ user: bala.id }, (s) => s.query("INSERT INTO public.notification_prefs (profile_id, quiet_start, quiet_end) VALUES ($1, $2, $3) ON CONFLICT (profile_id) DO UPDATE SET quiet_start = EXCLUDED.quiet_start, quiet_end = EXCLUDED.quiet_end", [bala.id, start, end]));
    assert.equal(r.ok, false, `quiet_start ${start} / quiet_end ${end} was stored`);
  }
});

// -------------------------------------------------- daily maintenance ----

test("BRIEF-001: run_daily_maintenance gives each holder of active Things one 'Morning!' brief with the right count, and logs it", async () => {
  const dev = await h.createUser("Dev Brief");
  await setTz(dev, "UTC");
  await toss(dev, "Dev one");
  await toss(dev, "Dev two");
  const solo = await h.createUser("Solo Brief");
  await setTz(solo, "UTC");
  await toss(solo, "Solo one");
  await h.asService((s) => s.value("SELECT public.run_daily_maintenance()"));
  const devBriefs = await notifications(dev, "morning_brief");
  assert.equal(devBriefs.length, 1);
  assert.equal(devBriefs[0].title, "Morning!");
  assert.equal(devBriefs[0].body, "2 things in your court today.");
  assert.equal((await notifications(solo, "morning_brief"))[0].body, "1 thing in your court today.");
  assert.equal(await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.notification_log WHERE profile_id = $1 AND type = 'morning_brief'", [dev.id])), 1);
});

test("BRIEF-002 / BRIEF-006: no second brief within 20 h; a rerun emits nothing new; after 20 h one more is sent", async () => {
  const eve = await h.createUser("Eve Brief");
  await setTz(eve, "UTC");
  await toss(eve, "Eve one");
  await h.asService((s) => s.value("SELECT public.run_daily_maintenance()"));
  await h.asService((s) => s.value("SELECT public.run_daily_maintenance()"));
  assert.equal((await notifications(eve, "morning_brief")).length, 1, "a rerun created a second brief");
  await backdate("UPDATE public.notification_log SET created_at = now() - interval '19 hours' WHERE profile_id = $1", [eve.id]);
  await h.asService((s) => s.value("SELECT public.run_daily_maintenance()"));
  assert.equal((await notifications(eve, "morning_brief")).length, 1, "a brief 19 h after the last one");
  await backdate("UPDATE public.notification_log SET created_at = now() - interval '21 hours' WHERE profile_id = $1", [eve.id]);
  await h.asService((s) => s.value("SELECT public.run_daily_maintenance()"));
  assert.equal((await notifications(eve, "morning_brief")).length, 2);
});

test("BRIEF-003: a holder in quiet hours gets no brief and nothing is logged, so a later run can still send it", async () => {
  const fay = await h.createUser("Fay Brief");
  await setTz(fay, "Asia/Kolkata");
  await toss(fay, "Fay one");
  const hr = await hourIn("Asia/Kolkata");
  await setPrefs(fay, hr, (hr + 1) % 24);
  await h.asService((s) => s.value("SELECT public.run_daily_maintenance()"));
  assert.equal((await notifications(fay, "morning_brief")).length, 0);
  assert.equal(await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.notification_log WHERE profile_id = $1", [fay.id])), 0);
  await clearPrefs(fay);
  await h.asService((s) => s.value("SELECT public.run_daily_maintenance()"));
  assert.equal((await notifications(fay, "morning_brief")).length, 1);
});

test("BRIEF-005: an owner with Things untouched 30+ days gets one weekly 'A quick tidy-up?' prompt", async () => {
  const gus = await h.createUser("Gus Spring");
  await setTz(gus, "UTC");
  const old1 = await toss(gus, "Old one");
  const old2 = await toss(gus, "Old two");
  await toss(gus, "Fresh");
  await backdate("UPDATE public.things SET updated_at = now() - interval '31 days' WHERE id = ANY($1::uuid[])", [[old1, old2]]);
  await h.asService((s) => s.value("SELECT public.run_daily_maintenance()"));
  const prompts = await notifications(gus, "spring_clean");
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].title, "A quick tidy-up?");
  assert.equal(prompts[0].body, "2 items gathering dust. Shred or revive them?");
  await backdate("UPDATE public.notification_log SET created_at = now() - interval '6 days' WHERE profile_id = $1 AND type = 'spring_clean'", [gus.id]);
  await h.asService((s) => s.value("SELECT public.run_daily_maintenance()"));
  assert.equal((await notifications(gus, "spring_clean")).length, 1, "a second prompt within 7 days");
});

test("BRIEF-007: run_daily_maintenance takes a lock or relies on a per-day unique key, so two concurrent runs cannot double-insert", async () => {
  const src = await h.asAdmin((s) => s.value("SELECT pg_get_functiondef('public.run_daily_maintenance()'::regprocedure)"));
  const unique = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM pg_indexes WHERE schemaname = 'public' AND indexdef ILIKE '%UNIQUE%' AND ((tablename = 'notification_log' AND indexdef ILIKE '%profile_id%') OR (tablename = 'notifications' AND indexdef ILIKE '%morning_brief%'))"));
  assert.ok(/pg_advisory_xact_lock|FOR UPDATE/i.test(src) || unique > 0, "no lock and no unique key guard the check-then-insert");
});

test("PRIV-015: anonymous and signed-in callers cannot run the scheduler, push or maintenance functions", async () => {
  for (const sql of ["SELECT public.run_daily_maintenance()", "SELECT public.run_nudge_escalation()", "SELECT * FROM public.claim_coey_pushes(10)", "SELECT public.finish_coey_push(gen_random_uuid(), true, NULL)"]) {
    await refused("anon", sql, [], /permission denied/);
    await refused(asha, sql, [], /permission denied/);
  }
  await refused("anon", "SELECT * FROM public.list_nudgeable_things()", [], /permission denied/);
  await refused("anon", "SELECT public.nudge_thing(gen_random_uuid())", [], /permission denied/);
});

// ----------------------------------------------------- Coey push claims --

test("ESC-022: claim_coey_pushes returns due coey_nudge rows only, bumps attempts and skips recent, exhausted, pushed and old rows", async () => {
  const hal = await h.createUser("Hal Push");
  const due = await insertNotification(hal);
  const recent = await insertNotification(hal, { lastAttempt: new Date(Date.now() - 60_000).toISOString(), attempts: 1 });
  const exhausted = await insertNotification(hal, { attempts: 5 });
  const pushed = await insertNotification(hal, { pushedAt: new Date().toISOString() });
  const old = await insertNotification(hal, { ago: "25 hours" });
  const otherKind = await insertNotification(hal, { kind: "morning_brief" });
  const claimed = await h.asService((s) => s.query("SELECT id::text, attempts FROM public.claim_coey_pushes(500)"));
  const ids = claimed.map((r) => r.id);
  assert.ok(ids.includes(due));
  for (const id of [recent, exhausted, pushed, old, otherKind]) assert.ok(!ids.includes(id), `claimed ${id}`);
  assert.equal(claimed.find((r) => r.id === due).attempts, 1);
  const again = await h.asService((s) => s.query("SELECT id::text FROM public.claim_coey_pushes(500)"));
  assert.ok(!again.some((r) => r.id === due), "a row claimed moments ago was claimed again");
});

test("ESC-022: claim_coey_pushes clamps the limit to between 1 and 500", async () => {
  const ivy = await h.createUser("Ivy Push");
  for (let i = 0; i < 3; i += 1) await insertNotification(ivy);
  const zero = await h.asService((s) => s.query("SELECT id FROM public.claim_coey_pushes(0)"));
  assert.equal(zero.length, 1, "a limit of 0 claims one row");
});

test("ESC-023: finish_coey_push(sent) stamps pushed_at and clears the error; no_tokens stops retries; other reasons are kept, cut to 80 characters", async () => {
  const jo = await h.createUser("Jo Push");
  const sent = await insertNotification(jo, { attempts: 1 });
  const noTokens = await insertNotification(jo, { attempts: 1 });
  const failed = await insertNotification(jo, { attempts: 1 });
  await h.asService((s) => s.query("SELECT public.finish_coey_push($1, true, NULL)", [sent]));
  await h.asService((s) => s.query("SELECT public.finish_coey_push($1, false, 'no_tokens')", [noTokens]));
  await h.asService((s) => s.query("SELECT public.finish_coey_push($1, false, $2)", [failed, "x".repeat(120)]));
  const row = (id) => h.asAdmin((s) => s.one("SELECT pushed_at, push_error, push_attempts FROM public.notifications WHERE id = $1", [id]));
  const a = await row(sent);
  assert.ok(a.pushed_at);
  assert.equal(a.push_error, null);
  assert.equal((await row(noTokens)).push_attempts, 5);
  const c = await row(failed);
  assert.equal(c.pushed_at, null);
  assert.equal(c.push_error.length, 80);
  assert.equal(c.push_attempts, 1);
});

test("ESC-024: a failed push becomes claimable again after 4 minutes, up to 5 attempts", async () => {
  const kay = await h.createUser("Kay Push");
  const id = await insertNotification(kay, { attempts: 4, lastAttempt: new Date(Date.now() - 5 * 60_000).toISOString() });
  const first = await h.asService((s) => s.query("SELECT id::text, attempts FROM public.claim_coey_pushes(500)"));
  assert.equal(first.find((r) => r.id === id)?.attempts, 5);
  await backdate("UPDATE public.notifications SET push_last_attempt_at = now() - interval '5 minutes' WHERE id = $1", [id]);
  const second = await h.asService((s) => s.query("SELECT id::text FROM public.claim_coey_pushes(500)"));
  assert.ok(!second.some((r) => r.id === id), "a sixth attempt was claimed");
});

test("JOB-021: coey_scheduler_tick posts nothing without an https URL and a Vault secret, and no API role can execute it", async () => {
  const tick = await h.probe("admin", async (s) => {
    const none = await s.value("SELECT katalist_priv.coey_scheduler_tick()");
    await s.query("INSERT INTO public.app_config (key, value) VALUES ('coey_followups_url', to_jsonb('http://insecure.example/api'::text)) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value");
    const insecure = await s.value("SELECT katalist_priv.coey_scheduler_tick()");
    return { none, insecure };
  });
  assert.equal(tick.ok, true, tick.error?.message);
  assert.equal(tick.result.none, null);
  assert.equal(tick.result.insecure, null);
  for (const who of ["anon", "service", asha]) await refused(who, "SELECT katalist_priv.coey_scheduler_tick()", [], /permission denied/);
});

// --------------------------------------------------------- Catch Up ------

test("BRIEF-026: surface_catchup_moment records a receipt once, ignores a blank key and wakes only the caller's own snooze", async () => {
  const t = await toss(asha, "Snoozed for catch up", bala);
  await h.asUser(bala.id, (s) => s.query("SELECT public.catch_thing($1, NULL)", [t]));
  const snooze = await h.asAdmin((s) => s.value("INSERT INTO public.thing_snooze (profile_id, thing_id, snoozed_until) VALUES ($1, $2, now() - interval '1 hour') RETURNING id::text", [bala.id, t]));
  await h.asUser(bala.id, (s) => s.query("SELECT public.surface_catchup_moment($1)", [`nudge:${t}`]));
  await h.asUser(bala.id, (s) => s.query("SELECT public.surface_catchup_moment($1)", [`nudge:${t}`]));
  await h.asUser(bala.id, (s) => s.query("SELECT public.surface_catchup_moment('  ')"));
  assert.equal(await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.catchup_receipts WHERE profile_id = $1", [bala.id])), 1);
  await h.asUser(asha.id, (s) => s.query("SELECT public.surface_catchup_moment($1)", [`snooze:${snooze}`]));
  assert.equal(await h.asAdmin((s) => s.value("SELECT woke_at FROM public.thing_snooze WHERE id = $1", [snooze])), null, "another user's snooze was woken");
  await h.asUser(bala.id, (s) => s.query("SELECT public.surface_catchup_moment($1)", [`snooze:${snooze}`]));
  assert.ok(await h.asAdmin((s) => s.value("SELECT woke_at FROM public.thing_snooze WHERE id = $1", [snooze])));
  await refused("anon", "SELECT public.surface_catchup_moment('x')", [], /permission denied|not authenticated/);
});

// ----------------------------------------------------- notifications -----

test("FEED-005 / FEED-006: mark_all_notifications_read marks only the caller's rows; mark_notification_read refuses someone else's id and keeps the first read_at", async () => {
  const lee = await h.createUser("Lee Feed");
  const mo = await h.createUser("Mo Feed");
  const a = await insertNotification(lee, { kind: "thing_assigned" });
  await insertNotification(lee, { kind: "thing_assigned" });
  const other = await insertNotification(mo, { kind: "thing_assigned" });
  assert.equal(await h.asUser(lee.id, (s) => s.value("SELECT public.unread_notification_count()")), 2);
  await refused(lee, "SELECT public.mark_notification_read($1)", [other], /notification not found/);
  await h.asUser(lee.id, (s) => s.query("SELECT public.mark_notification_read($1)", [a]));
  const first = await h.asAdmin((s) => s.value("SELECT read_at FROM public.notifications WHERE id = $1", [a]));
  await backdate("UPDATE public.notifications SET read_at = now() - interval '1 hour' WHERE id = $1", [a]);
  const before = await h.asAdmin((s) => s.value("SELECT read_at FROM public.notifications WHERE id = $1", [a]));
  await h.asUser(lee.id, (s) => s.query("SELECT public.mark_notification_read($1)", [a]));
  assert.ok(first);
  assert.deepEqual(await h.asAdmin((s) => s.value("SELECT read_at FROM public.notifications WHERE id = $1", [a])), before, "read_at moved on a second mark");
  assert.equal(await h.asUser(lee.id, (s) => s.value("SELECT public.mark_all_notifications_read()")), 1);
  assert.equal(await h.asUser(lee.id, (s) => s.value("SELECT public.unread_notification_count()")), 0);
  assert.equal(await h.asAdmin((s) => s.value("SELECT read_at FROM public.notifications WHERE id = $1", [other])), null);
  await refused("anon", "SELECT public.mark_all_notifications_read()", [], /permission denied|not authenticated/);
});

test("FEED-007: users see and change only their own notifications, cannot insert any, and can change only the read state", async () => {
  const ned = await h.createUser("Ned Feed");
  const own = await insertNotification(ned, { kind: "nudged", title: "Original" });
  const theirs = await insertNotification(asha, { kind: "nudged" });
  assert.equal(await h.asUser(ned.id, (s) => s.value("SELECT count(*)::int FROM public.notifications WHERE id = $1", [theirs])), 0);
  await refused(ned, "INSERT INTO public.notifications (profile_id, kind, title) VALUES ($1, 'nudged', 'Fake')", [ned.id]);
  await refused(ned, "UPDATE public.notifications SET title = 'Edited' WHERE id = $1", [own], /only the read state of a notification can change/);
  const cross = await h.asUser(ned.id, (s) => s.run("UPDATE public.notifications SET read_at = now() WHERE id = $1", [theirs]));
  assert.equal(cross.affectedRows, 0);
  const del = await h.asUser(ned.id, (s) => s.run("DELETE FROM public.notifications WHERE id = $1", [theirs]));
  assert.equal(del.affectedRows, 0);
  const ok = await h.asUser(ned.id, (s) => s.run("UPDATE public.notifications SET read_at = now() WHERE id = $1", [own]));
  assert.equal(ok.affectedRows, 1);
});

test("FEED-029 / FEED-030: assignment notifies the assignee only; Catch and Sort notify the owner; cancel notifies the assignee", async () => {
  const oz = await h.createUser("Oz Owner");
  const pia = await h.createUser("Pia Holder");
  await connect(oz, pia);
  const t = await toss(oz, "Notify matrix", pia);
  const kinds = async (p) => (await h.asAdmin((s) => s.query("SELECT kind FROM public.notifications WHERE profile_id = $1 AND thing_id = $2 ORDER BY created_at", [p.id, t]))).map((r) => r.kind);
  assert.deepEqual(await kinds(pia), ["thing_assigned"]);
  assert.deepEqual(await kinds(oz), [], "the owner was notified of their own assignment");
  await h.asUser(pia.id, (s) => s.query("SELECT public.catch_thing($1, NULL)", [t]));
  await h.asUser(pia.id, (s) => s.query("SELECT public.sort_thing($1)", [t]));
  const ozKinds = await kinds(oz);
  assert.ok(ozKinds.length >= 2, `owner kinds: ${ozKinds.join(", ")}`);
  assert.ok(!(await kinds(pia)).some((k) => /caught|sorted/.test(k)), "the holder was notified of their own Catch or Sort");
  const t2 = await toss(oz, "Cancel notify", pia);
  await h.asUser(oz.id, (s) => s.query("SELECT public.cancel_thing($1, NULL)", [t2]));
  const cancelled = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.notifications WHERE profile_id = $1 AND thing_id = $2 AND kind <> 'thing_assigned'", [pia.id, t2]));
  assert.equal(cancelled, 1);
});

test("FEED-031: a comment notifies the owner and the assignee (not the author) with a preview of at most 160 characters", async () => {
  const t = await toss(asha, "Comment notify", bala);
  const text = `Looks good ${"x".repeat(300)}`;
  await h.asUser(bala.id, (s) => s.query("INSERT INTO public.thing_comments (thing_id, author_actor_id, body) VALUES ($1, $2, $3)", [t, bala.actorId, text]));
  const rows = await h.asAdmin((s) => s.query("SELECT profile_id::text AS p, payload FROM public.notifications WHERE thing_id = $1 AND kind = 'thing_comment'", [t]));
  assert.deepEqual(rows.map((r) => r.p), [asha.id]);
  const preview = rows[0].payload?.preview;
  assert.ok(typeof preview === "string" && preview.startsWith("Looks good"));
  assert.ok(preview.length <= 160);
});

test("FEED-033: notify_profile refuses unsafe paths and accepts the four safe forms", async () => {
  const list = "00000000-0000-4000-8000-000000000001";
  for (const path of ["https://evil.example", "/admin", "//evil", "/lists/../me"]) {
    const r = await h.probe("admin", (s) => s.query("SELECT katalist_priv.notify_profile($1, 'x', 'Title', NULL, NULL, NULL, NULL, $2)", [asha.id, path]));
    assert.equal(r.ok, false, path);
    assert.match(r.error.message, /unsafe notification path/);
  }
  for (const path of ["/", "/team", `/lists/${list}`, `/?thing=${list}`]) {
    const r = await h.probe("admin", (s) => s.query("SELECT katalist_priv.notify_profile($1, 'x', 'Title', NULL, NULL, NULL, NULL, $2)", [asha.id, path]));
    assert.equal(r.ok, true, `${path}: ${r.error?.message}`);
  }
});

// -------------------------------------------------------- privacy --------

test("PRIV-001: a user outside a Thing's List and assignment cannot read it, so Coey's user-scoped reads never include it", async () => {
  const secret = await toss(asha, "Asha private salary review");
  for (const sql of [
    "SELECT count(*)::int FROM public.things WHERE id = $1",
    "SELECT count(*)::int FROM public.thing_activity WHERE thing_id = $1",
    "SELECT count(*)::int FROM public.thing_comments WHERE thing_id = $1",
  ]) {
    assert.equal(await h.asUser(chitra.id, (s) => s.value(sql, [secret])), 0, sql);
  }
  const titles = await h.asUser(chitra.id, (s) => s.query("SELECT title FROM public.things"));
  assert.ok(!titles.some((r) => /salary/.test(r.title)));
  assert.equal(await h.asUser(chitra.id, (s) => s.value("SELECT count(*)::int FROM public.list_nudgeable_things() WHERE thing_id = $1", [secret])), 0);
});

test("PRIV-013: thing_snooze rows are visible only to the person who snoozed", async () => {
  const t = await toss(asha, "Snooze privacy", bala);
  await h.asAdmin((s) => s.query("INSERT INTO public.thing_snooze (profile_id, thing_id, snoozed_until) VALUES ($1, $2, now() + interval '1 hour') ON CONFLICT DO NOTHING", [bala.id, t]));
  assert.equal(await h.asUser(asha.id, (s) => s.value("SELECT count(*)::int FROM public.thing_snooze WHERE thing_id = $1", [t])), 0);
  assert.equal(await h.asUser(bala.id, (s) => s.value("SELECT count(*)::int FROM public.thing_snooze WHERE thing_id = $1", [t])), 1);
});

test("BRIEF-023: list_catchup_moments returns recent nudges, ended snoozes, ghosts and personal dues for the caller only, and refuses anon", async () => {
  const lena = await h.createUser("Lena Catchup");
  const ravi = await h.createUser("Ravi Catchup");
  await connect(lena, ravi);
  const held = async (title) => {
    const id = await toss(lena, title, ravi);
    await h.asUser(ravi.id, (s) => s.query("SELECT public.catch_thing($1, NULL)", [id]));
    return id;
  };
  const nudged = await held("Recently nudged");
  const oldNudge = await held("Nudged eight days ago");
  const sorted = await held("Nudged but sorted");
  const snoozeEnded = await held("Snooze ended an hour ago");
  const snoozeStale = await held("Snooze ended four days ago");
  const ghost = await held("Ghost breakthrough");
  const due = await held("Personal due an hour ago");
  const nudge = (thing, ago) => h.asAdmin((s) => s.value(
    "INSERT INTO public.nudges (thing_id, from_actor_id, to_actor_id, reason, created_at) VALUES ($1, $2, $3, (enum_range(NULL::public.nudge_reason))[1], now() - $4::interval) RETURNING id::text",
    [thing, lena.actorId, ravi.actorId, ago]));
  const recent = await nudge(nudged, "1 hour");
  await nudge(oldNudge, "8 days");
  await nudge(sorted, "1 hour");
  await h.asUser(ravi.id, (s) => s.query("SELECT public.sort_thing($1)", [sorted]));
  await h.asAdmin((s) => s.query("INSERT INTO public.thing_snooze (profile_id, thing_id, snoozed_until) VALUES ($1, $2, now() - interval '1 hour'), ($1, $3, now() - interval '4 days')", [ravi.id, snoozeEnded, snoozeStale]));
  await h.asAdmin((s) => s.query("INSERT INTO public.doorman_state (profile_id, thing_id) VALUES ($1, $2)", [ravi.id, ghost]));
  await backdate("UPDATE public.things SET due_at = now() - interval '1 hour', due_has_time = true WHERE id = $1", [due]);

  const rows = await h.asUser(ravi.id, (s) => s.query("SELECT moment_key, kind, thing_id::text, reason FROM public.list_catchup_moments()"));
  const byThing = new Map(rows.map((r) => [r.thing_id, r]));
  assert.equal(byThing.get(nudged)?.kind, "nudge");
  assert.equal(byThing.get(nudged)?.moment_key, `nudge:${recent}`);
  assert.equal(byThing.has(oldNudge), false, "a nudge older than 7 days is excluded");
  assert.equal(byThing.has(sorted), false, "a sorted Thing is excluded");
  assert.equal(byThing.get(snoozeEnded)?.kind, "snooze_ended");
  assert.equal(byThing.has(snoozeStale), false, "a snooze that ended over 3 days ago is excluded");
  assert.equal(byThing.get(ghost)?.kind, "ghost");
  assert.equal(byThing.get(due)?.kind, "follow_up");
  assert.equal(byThing.get(due)?.reason, "overdue");

  const forLena = await h.asUser(lena.id, (s) => s.query("SELECT moment_key, kind FROM public.list_catchup_moments()"));
  assert.equal(forLena.some((r) => ["nudge", "snooze_ended", "ghost"].includes(r.kind)), false, "the owner never receives the holder's moments");
  assert.equal(forLena.some((r) => r.moment_key.startsWith("due:me:")), false, "the owner does not get the holder's personal dues");
  await refused("anon", "SELECT * FROM public.list_catchup_moments()", [], /permission denied|not authenticated/);
});
