// Server side of QR sign-in (server/lib/qr-login.ts) with a recording admin client.
import assert from "node:assert/strict";
import { test } from "node:test";
import { browserLabel, hashSecret, pollQrLogin, startQrLogin } from "../../server/lib/qr-login.ts";

const ID = "11111111-2222-4333-8444-555555555555";
function admin({ claim = { status: "approved", profile_id: "u1" }, user = { id: "u1", email: "asha@example.test", phone: "" }, allowed = true } = {}) {
  const calls = [];
  return {
    calls,
    rpc: async (fn, args) => {
      calls.push([fn, args]);
      if (fn === "phone_login_attempt") return { data: { allowed, retry_after_s: 60 }, error: null };
      if (fn === "qr_login_create") return { data: [{ id: ID, expires_at: "2026-12-08T10:02:00Z" }], error: null };
      if (fn === "qr_login_claim") return { data: [claim], error: null };
      return { data: null, error: { message: "unexpected" } };
    },
    auth: {
      admin: {
        getUserById: async () => ({ data: { user }, error: null }),
        updateUserById: async (id, attrs) => (calls.push(["updateUserById", id, attrs]), { data: {}, error: null }),
        generateLink: async (args) => (calls.push(["generateLink", args]), { data: { properties: { hashed_token: "hash-1" } }, error: null }),
      },
    },
  };
}

test("QR-SRV-001: start stores only the secret's hash and returns the QR text with the id", async () => {
  const a = admin();
  const r = await startQrLogin({ admin: a, ip: "1.2.3.4", userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Chrome/131 Safari/537", maintenance: false });
  assert.equal(r.ok, true);
  assert.equal(r.qr, `katalist-login:${ID}`);
  const create = a.calls.find(([fn]) => fn === "qr_login_create")[1];
  assert.equal(create.p_secret_hash, hashSecret(r.secret));
  assert.notEqual(create.p_secret_hash, r.secret);
  assert.equal(create.p_browser_label, "Chrome on macOS");
});

test("QR-SRV-002: start is rate limited and refused during maintenance", async () => {
  assert.equal((await startQrLogin({ admin: admin({ allowed: false }), ip: "x", userAgent: "", maintenance: false })).status, 429);
  assert.equal((await startQrLogin({ admin: admin(), ip: "x", userAgent: "", maintenance: true })).status, 503);
});

test("QR-SRV-003: an approved poll returns a one-time hash for the approver; waiting and bad input return no token", async () => {
  const a = admin();
  const r = await pollQrLogin({ admin: a, id: ID, secret: "s".repeat(43) });
  assert.deepEqual(r, { ok: true, status: "approved", token_hash: "hash-1", email: "asha@example.test" });
  assert.deepEqual(a.calls.find(([fn]) => fn === "qr_login_claim")[1], { p_id: ID, p_secret_hash: hashSecret("s".repeat(43)) });
  assert.deepEqual(await pollQrLogin({ admin: admin({ claim: { status: "waiting", profile_id: null } }), id: ID, secret: "s".repeat(43) }), { ok: true, status: "waiting" });
  assert.equal((await pollQrLogin({ admin: admin({ claim: { status: "unknown", profile_id: null } }), id: ID, secret: "s".repeat(43) })).status, 404);
  assert.equal((await pollQrLogin({ admin: a, id: "not-a-uuid", secret: "s".repeat(43) })).status, 400);
  assert.equal((await pollQrLogin({ admin: a, id: ID, secret: "short" })).status, 400);
});

test("QR-SRV-004: a phone-only account gets the placeholder address before the link is issued", async () => {
  const a = admin({ user: { id: "u2", email: "", phone: "919876543210" } });
  const r = await pollQrLogin({ admin: a, id: ID, secret: "s".repeat(43) });
  assert.equal(r.email, "user-919876543210@users.katalist.invalid");
  assert.deepEqual(a.calls.find(([fn]) => fn === "updateUserById").slice(1), ["u2", { email: "user-919876543210@users.katalist.invalid", email_confirm: true }]);
});

test("QR-SRV-005: browser labels name the browser and system, never the full user agent", () => {
  assert.equal(browserLabel("Mozilla/5.0 (Windows NT 10.0) AppleWebKit Chrome/131 Edg/131"), "Edge on Windows");
  assert.equal(browserLabel("Mozilla/5.0 (Macintosh) Version/18 Safari/605"), "Safari on macOS");
  assert.equal(browserLabel(""), "A web browser");
});
