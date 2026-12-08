// One phone and one computer per account (20261208220000_one_phone_one_computer.sql).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness, errorOf } from "./_fixtures.mjs";

let h;
before(async () => {
  h = await createHarness();
});
after(async () => h?.close());

const PHONE = "Dart/3.14 (dart:io)";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";

/** Adds a session created `minutesAgo` minutes ago, with one refresh token. */
async function session(user, userAgent, minutesAgo) {
  const id = await h.asAdmin((s) =>
    s.value(
      "INSERT INTO auth.sessions (user_id, user_agent, created_at, updated_at) VALUES ($1, $2, now() - ($3 || ' minutes')::interval, now()) RETURNING id",
      [user.id, userAgent, String(minutesAgo)],
    ),
  );
  await h.asAdmin((s) => s.query("INSERT INTO auth.refresh_tokens (token, user_id, revoked, session_id) VALUES ($1, $2, false, $3)", [`rt-${id}`, user.id, id]));
  return id;
}

const keep = (user, sessionId) =>
  h.asUser(user.id, async (s) => {
    await s.query("SELECT set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: user.id, role: "authenticated", session_id: sessionId })]);
    return s.value("SELECT public.keep_one_phone_one_computer()");
  });
const sessionsOf = async (user) => (await h.asAdmin((s) => s.query("SELECT id FROM auth.sessions WHERE user_id = $1", [user.id]))).map((r) => r.id).sort();
const tokensFor = (id) => h.asAdmin((s) => s.value("SELECT count(*)::int FROM auth.refresh_tokens WHERE session_id = $1", [id]));

test("DEV-LIMIT-001: a new computer signs out the older computer and leaves the phone signed in", async () => {
  const me = await h.createUser("DL1 Me");
  const phone = await session(me, PHONE, 60);
  const oldMac = await session(me, MAC, 30);
  const newWindows = await session(me, WINDOWS, 1);
  assert.equal(await keep(me, newWindows), 1);
  assert.deepEqual(await sessionsOf(me), [phone, newWindows].sort());
  assert.equal(await tokensFor(oldMac), 0, "the old computer's refresh token is gone too");
});

test("DEV-LIMIT-002: a new phone signs out the older phone and leaves the computer signed in", async () => {
  const me = await h.createUser("DL2 Me");
  const oldPhone = await session(me, PHONE, 90);
  const mac = await session(me, MAC, 30);
  const newPhone = await session(me, "Katalist/0.1 (Android 15)", 1);
  assert.equal(await keep(me, newPhone), 1);
  assert.deepEqual(await sessionsOf(me), [mac, newPhone].sort());
  assert.equal(await tokensFor(oldPhone), 0);
});

test("DEV-LIMIT-003: an older session calling it never signs out a newer one", async () => {
  const me = await h.createUser("DL3 Me");
  const oldMac = await session(me, MAC, 30);
  const newMac = await session(me, WINDOWS, 1);
  assert.equal(await keep(me, oldMac), 0, "the older computer removes nothing newer");
  assert.deepEqual(await sessionsOf(me), [oldMac, newMac].sort());
  assert.equal(await keep(me, newMac), 1);
  assert.equal(await keep(me, newMac), 0, "calling again is harmless");
  assert.deepEqual(await sessionsOf(me), [newMac]);
});

test("DEV-LIMIT-004: no session claim, someone else's session and anon all do nothing", async () => {
  const me = await h.createUser("DL4 Me");
  const other = await h.createUser("DL4 Other");
  const otherOld = await session(other, MAC, 30);
  const otherNew = await session(other, MAC, 1);
  assert.equal(await h.asUser(me.id, (s) => s.value("SELECT public.keep_one_phone_one_computer()")), 0);
  assert.equal(await keep(me, otherNew), 0, "a forged session id from another account is ignored");
  assert.deepEqual(await sessionsOf(other), [otherOld, otherNew].sort());
  const r = await h.probe("anon", (s) => s.value("SELECT public.keep_one_phone_one_computer()"));
  assert.equal(r.ok, false);
  assert.match(errorOf(r), /permission denied/);
});
