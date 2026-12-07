import assert from "node:assert/strict";
import { test, beforeEach, after } from "node:test";
import { BASE_ENV, USER_ID, bearer, call, createWorld, installRouteMocks, req, restoreEnv, setEnv } from "../support/api-route-fakes.mjs";

/**
 * Catalogue 01 (auth and identity), server side: /api/auth/login-config, /api/auth/phone-login,
 * staticPhoneLogin + findAuthUserByPhone, /api/push/test and /api/people/directory (requireUser).
 * Every Supabase call goes to the scripted fake in tests/support/api-route-fakes.mjs; nothing leaves the process.
 */
const world = createWorld();
installRouteMocks(world);
const STATIC_ENV = {
  ...BASE_ENV,
  KATALIST_PHONE_AUTH_MODE: "static",
  KATALIST_STATIC_LOGIN_CODE: "482913",
  KATALIST_STATIC_LOGIN_DISABLED: undefined,
  KATALIST_MAINTENANCE: undefined,
  KATALIST_AUTH_LIMIT_SECRET: "pepper-test",
};
setEnv(STATIC_ENV);
after(restoreEnv);
beforeEach(() => {
  world.reset();
  setEnv(STATIC_ENV);
});

const { Route: loginConfig } = await import("../../src/routes/api/auth/login-config.ts");
const { Route: phoneLogin } = await import("../../src/routes/api/auth/phone-login.ts");
const { Route: pushTest } = await import("../../src/routes/api/push/test.ts");
const { Route: directory } = await import("../../src/routes/api/people/directory.ts");
const { limiterKey, staticPhoneLogin } = await import("../../server/lib/phone-auth.ts");
const { findAuthUserByPhone } = await import("../../server/lib/find-phone-user.ts");

const allow = (ctx) => (ctx.name === "phone_login_attempt" ? { data: { allowed: true, retry_after_s: 0 }, error: null } : { data: null, error: null });
const postLogin = (body, headers = {}) => call(phoneLogin, "POST", req("/api/auth/phone-login", { body, headers }));

// ── Login config ────────────────────────────────────────────────────────────────────────────────

test("AUTH-001: GET /api/auth/login-config in sms mode returns {mode:'sms', staticCode:null, maintenance:false} with no-store", async () => {
  setEnv({ KATALIST_PHONE_AUTH_MODE: "sms" });
  const res = await call(loginConfig, "GET", req("/api/auth/login-config", { method: "GET" }));
  assert.equal(res.status, 200);
  assert.match(res.headers.get("cache-control"), /no-store/);
  assert.match(res.headers.get("content-type"), /application\/json/);
  assert.deepEqual(await res.json(), { mode: "sms", staticCode: null, maintenance: false });
});

test("AUTH-004: with KATALIST_MAINTENANCE=true the login config reports maintenance:true alongside the mode", async () => {
  setEnv({ KATALIST_MAINTENANCE: "true" });
  const body = await (await call(loginConfig, "GET", req("/api/auth/login-config", { method: "GET" }))).json();
  assert.equal(body.maintenance, true);
  assert.equal(body.mode, "static");
});

// ── Phone login route ───────────────────────────────────────────────────────────────────────────

test("AUTH-005: a body that is not JSON returns 400 invalid_phone 'Invalid sign-in request.' and touches nothing", async () => {
  const res = await postLogin("{not json");
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: "Invalid sign-in request.", code: "invalid_phone" });
  assert.equal(world.dataCalls().length, 0);
});

test("AUTH-010: a refused limiter returns 429 rate_limited with a retry-after header equal to retry_after_s", async () => {
  world.rpc = () => ({ data: { allowed: false, retry_after_s: 420 }, error: null });
  const res = await postLogin({ phone: "+91 98765 43210", otp: "482913" });
  assert.equal(res.status, 429);
  assert.equal(res.headers.get("retry-after"), "420");
  assert.equal((await res.json()).code, "rate_limited");
});

test("AUTH-010: a refusal without retry_after_s falls back to a 900-second retry-after", async () => {
  world.rpc = () => ({ data: { allowed: false }, error: null });
  const res = await postLogin({ phone: "+91 98765 43210", otp: "482913" });
  assert.equal(res.headers.get("retry-after"), "900");
});

test("AUTH-011: a limiter RPC error returns 503 unavailable 'Sign-in is temporarily unavailable.' and creates no account", async () => {
  world.rpc = () => ({ data: null, error: { message: "boom" } });
  const res = await postLogin({ phone: "+91 98765 43210", otp: "482913" });
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.code, "unavailable");
  assert.match(body.error, /^Sign-in is temporarily unavailable\./);
  assert.equal(world.log.filter((e) => e.kind === "createUser" || e.kind === "generateLink").length, 0);
});

test("AUTH-025: the limiter IP key comes from x-real-ip first, then the right-most x-forwarded-for hop (the one our own proxy adds), then 'unknown'", async () => {
  world.rpc = allow;
  const ipKeys = [];
  const seen = () => ipKeys.push(world.log.filter((e) => e.kind === "rpc").at(-1).args.p_ip_key);
  await postLogin({ phone: "+919876543210", otp: "000000" }, { "x-real-ip": "198.51.100.7", "x-forwarded-for": "203.0.113.9, 10.0.0.1" });
  seen();
  await postLogin({ phone: "+919876543210", otp: "000000" }, { "x-forwarded-for": "203.0.113.9, 10.0.0.1" });
  seen();
  await postLogin({ phone: "+919876543210", otp: "000000" });
  seen();
  assert.deepEqual(ipKeys, [limiterKey("ip", "198.51.100.7"), limiterKey("ip", "10.0.0.1"), limiterKey("ip", "unknown")]);
});

// ── staticPhoneLogin with a scripted admin ──────────────────────────────────────────────────────

/**
 * users: Auth users ({id, email, phone, user_metadata}); profiles: {id, phone_e164}.
 * linkFailures: number of transient failures generateLink throws before it succeeds.
 */
function scriptedAdmin({ users = [], profiles = [], linkFailures = 0, linkError = null, hashed = "hash-1", pages = null } = {}) {
  const calls = { link: [], update: [], list: 0, create: [] };
  let failuresLeft = linkFailures;
  const admin = {
    rpc: async () => ({ data: { allowed: true, retry_after_s: 0 }, error: null }),
    from: (table) => {
      const filters = [];
      const b = {
        select: () => b,
        eq: (c, v) => (filters.push([c, v]), b),
        maybeSingle: async () => {
          assert.equal(table, "profiles");
          const row = profiles.find((p) => filters.every(([c, v]) => p[c] === v));
          return { data: row ? { id: row.id } : null, error: null };
        },
      };
      return b;
    },
    auth: {
      admin: {
        getUserById: async (id) => ({ data: { user: users.find((u) => u.id === id) ?? null }, error: null }),
        listUsers: async ({ page }) => {
          calls.list += 1;
          if (pages) return { data: { users: pages(page) }, error: null };
          return { data: { users: page === 1 ? users : [] }, error: null };
        },
        createUser: async (attrs) => {
          calls.create.push(attrs);
          const user = { id: "u-created", email: attrs.email, phone: attrs.phone };
          users.push(user);
          return { data: { user }, error: null };
        },
        updateUserById: async (id, attrs) => {
          calls.update.push([id, attrs]);
          const u = users.find((x) => x.id === id);
          if (u) Object.assign(u, attrs);
          return { data: { user: u }, error: null };
        },
        generateLink: async (input) => {
          calls.link.push(input);
          if (failuresLeft > 0) {
            failuresLeft -= 1;
            throw new Error("fetch failed");
          }
          if (linkError) throw linkError;
          return { data: { properties: hashed ? { hashed_token: hashed } : {} }, error: null };
        },
      },
    },
  };
  return { admin, calls, users };
}
const login = (admin, phone = "+91 98765 43210") =>
  staticPhoneLogin({ admin, phone, code: "482913", ip: "203.0.113.5", maintenance: false, env: STATIC_ENV });
/** The Auth user a magic link for `email` signs into (Supabase matches by email). */
const linkedUser = (users, email) => users.find((u) => u.email === email) ?? null;

test("AUTH-019: an existing Auth user with no email (created by real SMS) is the account the static login signs into", async () => {
  const { admin, calls, users } = scriptedAdmin({
    users: [{ id: "u-sms", email: null, phone: "919876543210", user_metadata: {} }],
    profiles: [{ id: "u-sms", phone_e164: "+919876543210" }],
  });
  const r = await login(admin);
  assert.equal(r.ok, true);
  assert.equal(calls.create.length, 0, "no second account is created");
  const target = linkedUser(users, calls.link.at(-1).email);
  assert.equal(target?.id, "u-sms", "the magic link must resolve to the SMS user, not to an address nobody owns");
});

test("AUTH-020: a transient generateLink failure is retried once and sign-in still succeeds", async () => {
  const { admin, calls } = scriptedAdmin({ users: [{ id: "u1", email: "a@example.test", phone: "919876543210" }], profiles: [{ id: "u1", phone_e164: "+919876543210" }], linkFailures: 1 });
  const r = await login(admin);
  assert.equal(r.ok, true);
  assert.equal(calls.link.length, 2);
});

test("AUTH-020: a final generateLink failure, or a link without hashed_token, returns 503 unavailable and logs no number, code or token", async () => {
  const lines = [];
  const original = console.error;
  console.error = (...args) => lines.push(args.map(String).join(" "));
  try {
    const failing = scriptedAdmin({ users: [{ id: "u1", email: "a@example.test", phone: "919876543210" }], profiles: [{ id: "u1", phone_e164: "+919876543210" }], linkError: new Error("permission denied") });
    const r1 = await login(failing.admin);
    assert.deepEqual([r1.ok, r1.status, r1.code], [false, 503, "unavailable"]);
    const empty = scriptedAdmin({ users: [{ id: "u1", email: "a@example.test", phone: "919876543210" }], profiles: [{ id: "u1", phone_e164: "+919876543210" }], hashed: null });
    const r2 = await login(empty.admin);
    assert.deepEqual([r2.ok, r2.status, r2.code], [false, 503, "unavailable"]);
  } finally {
    console.error = original;
  }
  assert.ok(lines.length >= 1);
  for (const line of lines) assert.doesNotMatch(line, /9876543210|482913|hash-1/);
});

test("AUTH-021: the lookup tries profiles.phone_e164 first and does not list Auth users when the profile resolves", async () => {
  const { admin, calls } = scriptedAdmin({ users: [{ id: "u1", email: "a@example.test", phone: "919876543210" }], profiles: [{ id: "u1", phone_e164: "+919876543210" }] });
  const user = await findAuthUserByPhone(admin, "+919876543210");
  assert.equal(user.id, "u1");
  assert.equal(calls.list, 0);
});

test("AUTH-021: without a profile match the lookup pages listUsers (1,000 per page) and matches metadata or raw phone", async () => {
  const { admin, calls } = scriptedAdmin({
    pages: (page) => (page === 1 ? Array.from({ length: 1000 }, (_, i) => ({ id: `x${i}`, phone: `9100000${String(i).padStart(5, "0")}` })) : [{ id: "legacy", user_metadata: { phone: "+91 98765 43210" } }]),
  });
  const user = await findAuthUserByPhone(admin, "+919876543210");
  assert.equal(user.id, "legacy");
  assert.equal(calls.list, 2);
});

test("AUTH-021: a lookup that reaches 100 full pages throws, and staticPhoneLogin turns that into 503 unavailable", async () => {
  const page = Array.from({ length: 1000 }, (_, i) => ({ id: `x${i}`, phone: "15550000000" }));
  const lookup = scriptedAdmin({ pages: () => page });
  await assert.rejects(findAuthUserByPhone(lookup.admin, "+919876543210"), /safety limit/);
  assert.equal(lookup.calls.list, 100);
  const original = console.error;
  console.error = () => {};
  try {
    const signIn = scriptedAdmin({ pages: () => page });
    const r = await login(signIn.admin);
    assert.deepEqual([r.ok, r.status, r.code], [false, 503, "unavailable"]);
  } finally {
    console.error = original;
  }
});

test("AUTH-022: a number written into someone else's profiles.phone_e164 does not capture the real owner's sign-in", async () => {
  const { admin, calls, users } = scriptedAdmin({
    users: [
      { id: "u-claimer", email: "claimer@example.test", phone: "919999999999" },
      { id: "u-owner", email: "user-919876543210@users.katalist.invalid", phone: "919876543210" },
    ],
    // The claimer edited their own profile row to the owner's number; the owner's profile has none yet.
    profiles: [{ id: "u-claimer", phone_e164: "+919876543210" }],
  });
  const r = await login(admin);
  assert.equal(r.ok, true);
  assert.equal(linkedUser(users, calls.link.at(-1).email)?.id, "u-owner");
});

// ── /api/push/test ──────────────────────────────────────────────────────────────────────────────

const sendTest = (headers = bearer()) => call(pushTest, "POST", req("/api/push/test", { headers }));
const myTokens = (tokens, error = null) => (ctx) => (ctx.table === "device_tokens" ? { data: error ? null : tokens.map((token) => ({ token })), error } : { data: null, error: null });

test("PUSH-018: /api/push/test without a bearer token returns 401 'Sign in again, then retry.' and reads nothing", async () => {
  const res = await sendTest({});
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, "Sign in again, then retry.");
  assert.equal(world.log.length, 0);
});

test("PUSH-018: /api/push/test with an invalid token returns 401 and never reads device_tokens", async () => {
  const res = await sendTest(bearer("forged"));
  assert.equal(res.status, 401);
  assert.equal(world.log.filter((e) => e.kind === "query").length, 0);
});

test("PUSH-018: a device_tokens read error returns 503 'Couldn't read this device's notification registration.'", async () => {
  world.query = myTokens([], { message: "db down" });
  const res = await sendTest();
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /Couldn.t read this device.s notification registration/);
});

test("PUSH-018: success returns {sent, attempted}; an FCM rejection returns 502", async () => {
  world.query = myTokens(["tok-a", "tok-b"]);
  const ok = await sendTest();
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { sent: 2, attempted: 2 });
  assert.deepEqual(world.pushes[0].data, { url: "/me", kind: "test" });
  world.pushResult = (tokens) => ({ sent: 0, attempted: tokens.length, reason: "send_failed" });
  const rejected = await sendTest();
  assert.equal(rejected.status, 502);
  assert.match((await rejected.json()).error, /rejected the test notification/);
});

test("PUSH-019: the test-push copy is device-neutral (the mobile app shows it too), so it never names Chrome", async () => {
  world.query = myTokens([]);
  world.pushResult = (tokens) => (tokens.length ? { sent: tokens.length, attempted: tokens.length } : { sent: 0, attempted: 0, reason: "no_tokens" });
  const noTokensRes = await sendTest();
  assert.equal(noTokensRes.status, 409);
  const noTokens = await noTokensRes.json();
  assert.match(noTokens.error, /not registered/);
  assert.doesNotMatch(noTokens.error, /Chrome/);
  world.query = myTokens(["tok-a"]);
  await sendTest();
  assert.doesNotMatch(`${world.pushes[0].notification.title} ${world.pushes[0].notification.body}`, /Chrome/);
});

// ── /api/people/directory and requireUser ───────────────────────────────────────────────────────

const getDirectory = (headers) => call(directory, "GET", req("/api/people/directory", { method: "GET", headers }));

test("GUARD-033, PEOP-002: /api/people/directory without a bearer token returns 401 'Authentication required.' and makes no RPC", async () => {
  const res = await getDirectory({});
  assert.equal(res.status, 401);
  assert.match(await res.text(), /Authentication required\./);
  assert.equal(world.log.filter((e) => e.kind === "rpc").length, 0);
});

test("GUARD-033, PEOP-002: a bad token returns 401 'Invalid or expired session.'; a good one calls list_visible_identities as the caller", async () => {
  const bad = await getDirectory(bearer("forged"));
  assert.equal(bad.status, 401);
  assert.match(await bad.text(), /Invalid or expired session\./);
  assert.equal(world.log.filter((e) => e.kind === "rpc").length, 0);
  world.rpc = (ctx) =>
    ctx.name === "list_visible_identities"
      ? { data: [{ profile_id: USER_ID, actor_id: null, display_name: "Me", avatar_url: null, email: "me@example.test", connected: false }], error: null }
      : { data: null, error: null };
  const good = await getDirectory(bearer());
  assert.equal(good.status, 200);
  const body = await good.json();
  assert.equal(body.ok, true);
  assert.equal(body.people[0].actor_id, USER_ID, "a missing actor id falls back to the profile id");
  const rpc = world.log.find((e) => e.kind === "rpc");
  assert.deepEqual([rpc.role, rpc.name], ["user", "list_visible_identities"]);
});

test("PEOP-002: a list_visible_identities error returns {ok:false, people:[]} instead of leaking the error", async () => {
  world.rpc = () => ({ data: null, error: { message: "relation does not exist" } });
  const body = await (await getDirectory(bearer())).json();
  assert.deepEqual(body, { ok: false, people: [] });
});
