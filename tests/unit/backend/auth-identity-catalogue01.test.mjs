// Catalogue 01 (auth and identity), backend-sql rows not already covered elsewhere.
// Related rows already covered by other files (cited in the catalogue, not repeated here):
//   identity-lists.test.mjs RLS-001..006, RLS-012/013, RPC-049..052, NAV-011; notifications-chat.test.mjs RLS-084/085;
//   coey-automation-catalogue04.test.mjs QUIET-002..005; things-buckets.test.mjs RPC-021, RLS-048; upload-profile-storage.test.mjs.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import { connect, createHarness, errorOf, makeThing } from "./_fixtures.mjs";
import { randomUuid } from "../../support/supabase-rls-harness.mjs";

let h;
before(async () => {
  h = await createHarness();
});
after(async () => h?.close());

const key = (label) => createHash("sha256").update(`${label}:${randomUuid()}`).digest("hex");

/** Runs fn as `user` with a JWT that carries `session_id` (the harness sets sub/role only). */
function asUserWithSession(user, sessionId, fn) {
  return h.asUser(user.id, async (s) => {
    await s.query("SELECT set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: user.id, role: "authenticated", session_id: sessionId })]);
    return fn(s);
  });
}

/** Seeds `count` sessions (oldest first) with one refresh token each. Returns their ids. */
async function seedSessions(user, count, { column = "updated_at" } = {}) {
  const ids = [];
  for (let i = 0; i < count; i++) {
    const hours = String(count - i);
    const id = await h.asAdmin((s) =>
      column === "refreshed_at"
        ? s.value("INSERT INTO auth.sessions (user_id, created_at, updated_at, refreshed_at) VALUES ($1, now() - interval '30 days', now() - interval '30 days', (now() - ($2 || ' hours')::interval) AT TIME ZONE 'UTC') RETURNING id", [user.id, hours])
        : s.value("INSERT INTO auth.sessions (user_id, created_at, updated_at) VALUES ($1, now() - ($2 || ' hours')::interval, now() - ($2 || ' hours')::interval) RETURNING id", [user.id, hours]),
    );
    await h.asAdmin((s) => s.query("INSERT INTO auth.refresh_tokens (token, user_id, revoked, session_id) VALUES ($1, $2, false, $3)", [`rt-${id}`, user.id, id]));
    ids.push(id);
  }
  return ids;
}

const sessionsOf = async (user) => (await h.asAdmin((s) => s.query("SELECT id FROM auth.sessions WHERE user_id = $1", [user.id]))).map((r) => r.id).sort();
const tokensFor = (sessionId) => h.asAdmin((s) => s.value("SELECT count(*)::int FROM auth.refresh_tokens WHERE session_id = $1", [sessionId]));

// ---------------- phone_login_attempt (AUTH-013 to AUTH-015) ----------------

async function seedAttempts(phoneKey, ipKey, count, minutesAgo) {
  await h.asAdmin((s) =>
    s.query("INSERT INTO katalist_priv.phone_login_attempts (phone_key, ip_key, at) SELECT $1, $2, clock_timestamp() - ($4 || ' minutes')::interval FROM generate_series(1, $3)", [phoneKey, ipKey, count, String(minutesAgo)]),
  );
}
const attempt = (phoneKey, ipKey) => h.asService((s) => s.value("SELECT phone_login_attempt($1, $2)", [phoneKey, ipKey]));
const attemptsFor = (phoneKey) => h.asAdmin((s) => s.value("SELECT count(*)::int FROM katalist_priv.phone_login_attempts WHERE phone_key = $1", [phoneKey]));

test("AUTH-013: phone_login_attempt allows 10 attempts per phone key in 15 minutes and refuses the 11th with retry_after_s >= 60", async () => {
  const phone = key("phone");
  for (let i = 0; i < 10; i++) {
    const r = await attempt(phone, key("ip"));
    assert.deepEqual(r, { allowed: true, retry_after_s: 0 }, `attempt ${i + 1}`);
  }
  assert.equal(await attemptsFor(phone), 10, "every allowed attempt is recorded");
  const refused = await attempt(phone, key("ip"));
  assert.equal(refused.allowed, false);
  assert.ok(refused.retry_after_s >= 60, `retry_after_s was ${refused.retry_after_s}`);
  assert.equal(await attemptsFor(phone), 10, "a refused attempt is not recorded");
});

test("AUTH-013: phone_login_attempt refuses an IP key after 30 attempts in the window, across different phone keys", async () => {
  const ip = key("ip");
  await seedAttempts(key("phone"), ip, 30, 1);
  const r = await attempt(key("phone"), ip);
  assert.equal(r.allowed, false);
  assert.ok(r.retry_after_s >= 60);
});

test("AUTH-013: attempts older than 15 minutes do not count, and rows older than 1 day are purged", async () => {
  const phone = key("phone");
  await seedAttempts(phone, key("ip"), 10, 20); // outside the 15-minute window
  assert.equal((await attempt(phone, key("ip"))).allowed, true);
  const stale = key("phone");
  await seedAttempts(stale, key("ip"), 3, 60 * 25); // older than one day
  await attempt(key("phone"), key("ip"));
  assert.equal(await attemptsFor(stale), 0, "rows older than one day are deleted on the next call");
});

test("AUTH-014: phone_login_attempt is not executable by anon or authenticated, and EXECUTE is granted only to service_role", async () => {
  const u = await h.createUser("A14 User");
  for (const actor of ["anon", { user: u.id }]) {
    const r = await h.probe(actor, (s) => s.value("SELECT phone_login_attempt($1, $2)", [key("p"), key("i")]));
    assert.equal(r.ok, false, JSON.stringify(actor));
    assert.match(errorOf(r), /permission denied|server only/i);
  }
  const grants = await h.asAdmin((s) =>
    s.one("SELECT has_function_privilege('anon', 'public.phone_login_attempt(text,text)', 'EXECUTE') AS anon, has_function_privilege('authenticated', 'public.phone_login_attempt(text,text)', 'EXECUTE') AS auth, has_function_privilege('service_role', 'public.phone_login_attempt(text,text)', 'EXECUTE') AS service"),
  );
  assert.deepEqual(grants, { anon: false, auth: false, service: true });
});

test("AUTH-015: when only the IP key is over its limit, retry_after_s follows the IP window (oldest IP attempt + 15 min)", async () => {
  const ip = key("ip");
  await seedAttempts(key("phone"), ip, 30, 2); // the IP window frees in about 13 minutes
  const r = await attempt(key("phone"), ip);
  assert.equal(r.allowed, false);
  assert.ok(r.retry_after_s >= 13 * 60 - 5 && r.retry_after_s <= 13 * 60 + 5, `retry_after_s was ${r.retry_after_s}, expected about 780`);
});

// ---------------- handle_new_user (AUTH-023, AUTH-024) ----------------

async function signUp({ phone = null, email = null, meta = {} } = {}) {
  const id = randomUuid();
  await h.asAdmin((s) =>
    s.query("INSERT INTO auth.users (id, email, phone, raw_user_meta_data, aud, role) VALUES ($1, $2, $3, $4, 'authenticated', 'authenticated')", [id, email, phone, JSON.stringify(meta)]),
  );
  return h.asAdmin((s) => s.one("SELECT p.phone_e164, p.email, p.display_name, p.age, p.occupation, (SELECT count(*)::int FROM public.actors a WHERE a.profile_id = p.id) AS actors FROM public.profiles p WHERE p.id = $1", [id]));
}

test("AUTH-023: handle_new_user normalises the Auth phone to +digits and keeps the email", async () => {
  const p = await signUp({ phone: "919811102301", email: "a23.one@example.test", meta: { display_name: "A23 One" } });
  assert.deepEqual(p, { phone_e164: "+919811102301", email: "a23.one@example.test", display_name: "A23 One", age: null, occupation: null, actors: 1 });
});

test("AUTH-023: handle_new_user display name falls back to full_name, then email, then phone, then 'Katalist user'", async () => {
  assert.equal((await signUp({ meta: { full_name: "A23 Full" }, email: "a23.full@example.test" })).display_name, "A23 Full");
  assert.equal((await signUp({ email: "a23.mail@example.test" })).display_name, "a23.mail@example.test");
  assert.equal((await signUp({ phone: "919811102302" })).display_name, "+919811102302");
  assert.equal((await signUp({})).display_name, "Katalist user");
});

test("AUTH-023: a new Auth user with an invited phone claims the existing external actor instead of getting a second actor", async () => {
  const { ext, actor } = await h.asAdmin(async (s) => {
    const extId = await s.value("INSERT INTO public.external_identities (phone_e164, display_name) VALUES ('+919811102303', 'Guest') RETURNING id");
    const actorId = await s.value("INSERT INTO public.actors (kind, external_identity_id) VALUES ('external', $1) RETURNING id", [extId]);
    return { ext: extId, actor: actorId };
  });
  const u = await h.createUser("A23 Claimer", { phone: "+919811102303" });
  assert.equal(u.actorId, actor, "the external actor id is reused");
  const row = await h.asAdmin((s) => s.one("SELECT claimed_profile_id FROM public.external_identities WHERE id = $1", [ext]));
  assert.equal(row.claimed_profile_id, u.id);
  assert.equal(await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.actors WHERE profile_id = $1", [u.id])), 1);
});

test("AUTH-024: with uat_profile_complete=true, handle_new_user rejects a bad name, age or occupation and accepts a valid profile", async () => {
  const good = { uat_profile_complete: "true", full_name: "  A24   Valid ", age: "34", occupation: "Nurse" };
  const ok = await signUp({ email: `a24.${randomUuid()}@example.test`, meta: good });
  assert.equal(ok.display_name, "A24 Valid");
  assert.equal(ok.age, 34);
  assert.equal(ok.occupation, "Nurse");
  const bad = [
    { ...good, full_name: "" },
    { ...good, full_name: "x".repeat(101) },
    { ...good, age: "0" },
    { ...good, age: "121" },
    { ...good, age: "abc" },
    { ...good, occupation: "" },
    { ...good, occupation: "y".repeat(101) },
  ];
  for (const meta of bad) {
    const r = await h.probe("admin", (s) => s.query("INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, $2, $3)", [randomUuid(), `a24.${randomUuid()}@example.test`, JSON.stringify(meta)]));
    assert.equal(r.ok, false, JSON.stringify(meta));
    assert.match(errorOf(r), /UAT profile requires/);
  }
});

// ---------------- profiles write rules (ONB-008, ONB-012, CONN-011) ----------------

test("ONB-008: saving a phone_e164 that already belongs to another profile is refused (42501 from the profile guard, or the unique violation 23505)", async () => {
  const a = await h.createUser("O8 A", { phone: "+919811100808" });
  const b = await h.createUser("O8 B");
  const r = await h.probe({ user: b.id }, (s) => s.run("UPDATE public.profiles SET phone_e164 = $1 WHERE id = $2", [a.phone, b.id]));
  assert.equal(r.ok, false);
  // The profile guard refuses an unverified phone first (42501); the unique index (23505) is the backstop (decision T-24).
  assert.ok(["42501", "23505"].includes(r.error.code), `unexpected error code ${r.error.code}`);
});

test("ONB-012: the client profile upsert (insert ... on conflict update) is refused for another user's id", async () => {
  const a = await h.createUser("O12 A");
  const b = await h.createUser("O12 B");
  const r = await h.probe({ user: a.id }, (s) =>
    s.run("INSERT INTO public.profiles (id, display_name) VALUES ($1, 'Hijack') ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name", [b.id]),
  );
  assert.ok(!r.ok || r.result.affectedRows === 0, "the upsert must not touch B's row");
  assert.equal(await h.asAdmin((s) => s.value("SELECT display_name FROM public.profiles WHERE id = $1", [b.id])), "O12 B");
  const own = await h.probe({ user: a.id }, (s) =>
    s.run("INSERT INTO public.profiles (id, display_name) VALUES ($1, 'O12 A2') ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name", [a.id]),
  );
  assert.equal(errorOf(own), null);
  assert.equal(own.result.affectedRows, 1);
});

test("CONN-011: a user cannot choose their own connect_handle through a direct profiles update", async () => {
  const a = await h.createUser("C11 A");
  const r = await h.probe({ user: a.id }, async (s) => {
    const run = await s.run("UPDATE public.profiles SET connect_handle = 'vanityname' WHERE id = $1", [a.id]);
    return { run, handle: await s.value("SELECT connect_handle FROM public.profiles WHERE id = $1", [a.id]) };
  });
  assert.ok(!r.ok || r.result.handle !== "vanityname", "a chosen handle must be refused");
});

// ---------------- connect handles (CONN-009, CONN-010) ----------------

test("CONN-009: an all-digit connect handle still resolves to its owner", async () => {
  const a = await h.createUser("C9 A");
  const b = await h.createUser("C9 B");
  await h.asAdmin((s) => s.query("UPDATE public.profiles SET connect_handle = '4815162342' WHERE id = $1", [b.id]));
  const rows = await h.asUser(a.id, (s) => s.query("SELECT profile_id FROM find_person_for_connect('4815162342')"));
  assert.deepEqual(rows.map((r) => r.profile_id), [b.id]);
});

test("CONN-010: my_connect_handle returns the caller's handle; neither it nor rotate_connect_handle is executable by anon", async () => {
  const a = await h.createUser("C10 A");
  const mine = await h.asUser(a.id, (s) => s.value("SELECT my_connect_handle()"));
  assert.equal(mine, await h.asAdmin((s) => s.value("SELECT connect_handle FROM public.profiles WHERE id = $1", [a.id])));
  for (const sql of ["SELECT my_connect_handle()", "SELECT rotate_connect_handle()"]) {
    const r = await h.probe("anon", (s) => s.value(sql));
    assert.equal(r.ok, false, sql);
    assert.match(errorOf(r), /permission denied/);
  }
});

// ---------------- sessions (GUARD-034, GUARD-035, DEV-007, DEV-008) ----------------

test("GUARD-034: enforce_device_limit() keeps the current session plus the most recently refreshed other one and deletes the rest with their refresh tokens", async () => {
  const a = await h.createUser("G34 A");
  const ids = await seedSessions(a, 4, { column: "refreshed_at" }); // ids[3] most recently refreshed
  const current = ids[0];
  const removed = await asUserWithSession(a, current, (s) => s.value("SELECT enforce_device_limit()"));
  assert.equal(removed, 2);
  assert.deepEqual(await sessionsOf(a), [current, ids[3]].sort());
  assert.equal(await tokensFor(ids[1]), 0);
  assert.equal(await tokensFor(ids[2]), 0);
  assert.equal(await tokensFor(current), 1);
  assert.equal(await tokensFor(ids[3]), 1);
});

test("GUARD-034: enforce_device_limit returns 0 and deletes nothing without a session_id claim; expired sessions are not counted", async () => {
  const a = await h.createUser("G34 B");
  const ids = await seedSessions(a, 3);
  assert.equal(await h.asUser(a.id, (s) => s.value("SELECT enforce_device_limit(1)")), 0);
  assert.equal((await sessionsOf(a)).length, 3);
  await h.asAdmin((s) => s.query("UPDATE auth.sessions SET not_after = now() - interval '1 minute' WHERE id = $1", [ids[0]]));
  const removed = await asUserWithSession(a, ids[2], (s) => s.value("SELECT enforce_device_limit(2)"));
  assert.equal(removed, 0, "one live other session fits p_max 2; the expired one is ignored");
});

test("GUARD-035: enforce_device_limit is not executable by anon and never touches another user's sessions", async () => {
  const r = await h.probe("anon", (s) => s.value("SELECT enforce_device_limit(1)"));
  assert.equal(r.ok, false);
  assert.match(errorOf(r), /permission denied/);
  const a = await h.createUser("G35 A");
  const b = await h.createUser("G35 B");
  const [aCurrent] = await seedSessions(a, 1);
  const bIds = await seedSessions(b, 3);
  assert.equal(await asUserWithSession(a, aCurrent, (s) => s.value("SELECT enforce_device_limit(1)")), 0);
  assert.deepEqual(await sessionsOf(b), [...bIds].sort());
  // Even a forged session_id that belongs to B does not let A prune B's sessions.
  assert.equal(await asUserWithSession(a, bIds[0], (s) => s.value("SELECT enforce_device_limit(1)")), 1, "A's own session is the only other one");
  assert.deepEqual(await sessionsOf(b), [...bIds].sort());
});

test("DEV-007: list_my_sessions marks the JWT session as current, omits expired sessions and is not executable by anon", async () => {
  const a = await h.createUser("D7 A");
  const ids = await seedSessions(a, 3);
  await h.asAdmin((s) => s.query("UPDATE auth.sessions SET not_after = now() - interval '1 minute' WHERE id = $1", [ids[0]]));
  const rows = await asUserWithSession(a, ids[1], (s) => s.query("SELECT id, is_current FROM list_my_sessions()"));
  assert.deepEqual(rows, [
    { id: ids[2], is_current: false },
    { id: ids[1], is_current: true },
  ]);
  const r = await h.probe("anon", (s) => s.query("SELECT * FROM list_my_sessions()"));
  assert.equal(r.ok, false);
  assert.match(errorOf(r), /permission denied/);
});

test("DEV-008: revoke_my_session refuses the current session and null, and deletes an own session with its refresh tokens", async () => {
  const a = await h.createUser("D8 A");
  const [other, current] = await seedSessions(a, 2);
  const self = await h.probe({ user: a.id }, async (s) => {
    await s.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: a.id, role: "authenticated", session_id: current })]);
    return s.value("SELECT revoke_my_session($1)", [current]);
  });
  assert.equal(self.ok, false);
  assert.match(errorOf(self), /You cannot revoke the session you are using/);
  const none = await h.probe({ user: a.id }, (s) => s.value("SELECT revoke_my_session(NULL)"));
  assert.equal(none.ok, false);
  assert.match(errorOf(none), /Session id is required/);
  assert.equal(await asUserWithSession(a, current, (s) => s.value("SELECT revoke_my_session($1)", [other])), true);
  assert.deepEqual(await sessionsOf(a), [current]);
  assert.equal(await tokensFor(other), 0);
  assert.equal(await asUserWithSession(a, current, (s) => s.value("SELECT revoke_my_session($1)", [other])), false, "a second revoke finds nothing");
});

// ---------------- device_tokens (PUSH-007) ----------------

test("PUSH-007: device_tokens rows are readable and updatable only by their owner", async () => {
  const a = await h.createUser("P7 A");
  const b = await h.createUser("P7 B");
  const token = `tok-p7-${randomUuid()}`;
  await h.asUser(a.id, (s) => s.query("INSERT INTO public.device_tokens (profile_id, token) VALUES ($1, $2)", [a.id, token]));
  assert.equal((await h.asUser(b.id, (s) => s.query("SELECT 1 FROM public.device_tokens WHERE token = $1", [token]))).length, 0);
  assert.equal((await h.asUser(a.id, (s) => s.query("SELECT 1 FROM public.device_tokens WHERE token = $1", [token]))).length, 1);
  assert.equal((await h.asUser(b.id, (s) => s.run("UPDATE public.device_tokens SET updated_at = now() WHERE token = $1", [token]))).affectedRows, 0);
  const move = await h.probe({ user: a.id }, (s) => s.run("UPDATE public.device_tokens SET profile_id = $1 WHERE token = $2", [b.id, token]));
  assert.equal(move.ok, false, "the owner cannot reassign a token to someone else");
  assert.equal((await h.asUser(a.id, (s) => s.run("UPDATE public.device_tokens SET updated_at = now() WHERE token = $1", [token]))).affectedRows, 1);
});

// ---------------- doorman (DOOR-005, DOOR-006) ----------------

test("DOOR-005: a time-sensitive Thing assigned in the other context creates a breakthrough candidate for the assignee", async () => {
  const o = await h.createUser("DR5 Owner");
  const a = await h.createUser("DR5 Assignee"); // active context defaults to work
  await connect(h, o, a);
  const t = await h.asUser(o.id, (s) =>
    s.value("SELECT (create_thing('DR5 urgent', $1, null, 'home'::context_kind, 'now'::importance, 'now'::pace, now() + interval '30 minutes', true, null)).id", [a.actorId]),
  );
  const rows = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.doorman_state WHERE profile_id = $1 AND thing_id = $2", [a.id, t]));
  assert.equal(rows, 1, "no code path creates doorman_state candidates (B-06)");
});

test("DOOR-006: breakthrough RPCs refuse anon and non-viewers ('Thing not found'), reject a past snooze, and default to 60 minutes", async () => {
  const o = await h.createUser("DR6 Owner");
  const x = await h.createUser("DR6 Outsider");
  const t = await makeThing(h, o);
  for (const sql of ["SELECT snooze_breakthrough($1)", "SELECT dismiss_breakthrough($1)", "SELECT doorman_mark_presented($1)"]) {
    const anon = await h.probe("anon", (s) => s.query(sql, [t]));
    assert.equal(anon.ok, false, `anon ${sql}`);
    const outsider = await h.probe({ user: x.id }, (s) => s.query(sql, [t]));
    assert.match(errorOf(outsider) ?? "", /Thing not found/, sql);
  }
  const past = await h.probe({ user: o.id }, (s) => s.query("SELECT snooze_breakthrough($1, now() - interval '1 minute')", [t]));
  assert.match(errorOf(past) ?? "", /snooze must be in the future/);
  const seconds = await h.probe({ user: o.id }, (s) => s.value("SELECT extract(epoch FROM (snooze_breakthrough($1)).snoozed_until - now())::int", [t]));
  assert.equal(errorOf(seconds), null);
  assert.equal(seconds.result, 3600);
});

// ---------------- tour_state (TOUR-012) ----------------

test("TOUR-012: profiles.tour_state over 4 KB is rejected, a small object is accepted, and another user cannot write it", async () => {
  const a = await h.createUser("T12 A");
  const b = await h.createUser("T12 B");
  const big = await h.probe({ user: a.id }, (s) =>
    s.run("UPDATE public.profiles SET tour_state = (SELECT jsonb_build_object('x', string_agg(md5(i::text), '')) FROM generate_series(1, 200) i) WHERE id = $1", [a.id]),
  );
  assert.equal(big.ok, false);
  assert.equal(big.error.code, "23514");
  const small = await h.probe({ user: a.id }, (s) => s.run(`UPDATE public.profiles SET tour_state = '{"version":1,"tours":{}}'::jsonb WHERE id = $1`, [a.id]));
  assert.equal(errorOf(small), null);
  assert.equal(small.result.affectedRows, 1);
  const other = await h.asUser(b.id, (s) => s.run(`UPDATE public.profiles SET tour_state = '{"version":9}'::jsonb WHERE id = $1`, [a.id]));
  assert.equal(other.affectedRows, 0);
});
