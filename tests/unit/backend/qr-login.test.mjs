// QR sign-in (20261208210000_qr_login.sql).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import { createHarness, errorOf } from "./_fixtures.mjs";

let h;
before(async () => {
  h = await createHarness();
});
after(async () => h?.close());

const sha = (s) => createHash("sha256").update(s).digest("hex");
const create = (secret, label = "Chrome on macOS") =>
  h.asService((s) => s.one("SELECT * FROM public.qr_login_create($1, $2)", [sha(secret), label]));
const claim = (id, secret) => h.asService((s) => s.one("SELECT * FROM public.qr_login_claim($1, $2)", [id, sha(secret)]));

test("QR-001: approve then claim once; a second claim gets nothing", async () => {
  const me = await h.createUser("QR1 Me");
  const req = await create("secret-1");
  assert.equal((await claim(req.id, "secret-1")).status, "waiting");
  const peek = await h.asUser(me.id, (s) => s.one("SELECT * FROM public.qr_login_peek($1)", [req.id]));
  assert.equal(peek.browser_label, "Chrome on macOS");
  assert.equal(peek.status, "waiting");
  assert.equal(await h.asUser(me.id, (s) => s.value("SELECT public.qr_login_approve($1)", [req.id])), true);
  const got = await claim(req.id, "secret-1");
  assert.deepEqual([got.status, got.profile_id], ["approved", me.id]);
  assert.equal((await claim(req.id, "secret-1")).status, "unknown", "claimed exactly once");
});

test("QR-002: the id alone, or a wrong secret, cannot claim an approved sign-in", async () => {
  const me = await h.createUser("QR2 Me");
  const req = await create("secret-2");
  await h.asUser(me.id, (s) => s.value("SELECT public.qr_login_approve($1)", [req.id]));
  const wrong = await claim(req.id, "guess");
  assert.equal(wrong.status, "unknown");
  assert.equal(wrong.profile_id, null);
  assert.equal((await claim(req.id, "secret-2")).profile_id, me.id, "the real browser still gets it");
});

test("QR-003: an expired or already approved code cannot be approved", async () => {
  const me = await h.createUser("QR3 Me");
  const other = await h.createUser("QR3 Other");
  const req = await create("secret-3");
  await h.asUser(me.id, (s) => s.value("SELECT public.qr_login_approve($1)", [req.id]));
  const twice = await h.probe({ user: other.id }, (s) => s.value("SELECT public.qr_login_approve($1)", [req.id]));
  assert.match(errorOf(twice), /expired/);
  const old = await create("secret-3b");
  await h.asAdmin((s) => s.query("UPDATE katalist_priv.qr_logins SET expires_at = now() - interval '1 second' WHERE id = $1", [old.id]));
  const late = await h.probe({ user: me.id }, (s) => s.value("SELECT public.qr_login_approve($1)", [old.id]));
  assert.match(errorOf(late), /expired/);
  assert.equal((await claim(old.id, "secret-3b")).status, "expired");
});

test("QR-004: only the server can create or claim; anon cannot approve or peek", async () => {
  const me = await h.createUser("QR4 Me");
  const asUser = await h.probe({ user: me.id }, (s) => s.one("SELECT * FROM public.qr_login_create($1, 'x')", [sha("s")]));
  assert.equal(asUser.ok, false);
  const req = await create("secret-4");
  const userClaim = await h.probe({ user: me.id }, (s) => s.one("SELECT * FROM public.qr_login_claim($1, $2)", [req.id, sha("secret-4")]));
  assert.equal(userClaim.ok, false);
  const anon = await h.probe("anon", (s) => s.value("SELECT public.qr_login_approve($1)", [req.id]));
  assert.equal(anon.ok, false);
  const table = await h.probe({ user: me.id }, (s) => s.query("SELECT * FROM katalist_priv.qr_logins"));
  assert.equal(table.ok, false);
});
