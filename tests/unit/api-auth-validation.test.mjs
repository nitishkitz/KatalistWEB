import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { test, beforeEach, after } from "node:test";
import {
  BASE_ENV,
  GOOD_TOKEN,
  bearer,
  call,
  createWorld,
  installRouteMocks,
  req,
  restoreEnv,
  root,
  setEnv,
} from "../support/api-route-fakes.mjs";

/**
 * Catalogue 05, sections B1 and B2: shared authentication, method and body handling, and the auth/version routes.
 * The real assistant-route.server, require-user and code-activity authenticate helpers run against a scripted
 * Supabase client; no request leaves the process.
 */
const world = createWorld();
installRouteMocks(world);
setEnv({ ...BASE_ENV, KATALIST_MAINTENANCE: undefined });
after(restoreEnv);
beforeEach(() => {
  world.reset();
  setEnv(BASE_ENV);
});

const route = async (p) => (await import(`../../src/routes/api/${p}.ts`)).Route;
const src = (p) => readFileSync(path.join(root, p), "utf8");
const safeCall = async (Route, method, request) => {
  try {
    return await call(Route, method, request);
  } catch (error) {
    return { status: 500, thrown: error, text: async () => String(error?.message ?? error), json: async () => ({}) };
  }
};

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}
const apiRouteFiles = walk(path.join(root, "src/routes/api")).filter((f) => f.endsWith(".ts"));

// ── API-002 ────────────────────────────────────────────────────────────────────────────────────────────────

const H1_ROUTES = [
  ["assistant/action/confirm", "POST"],
  ["assistant/action/preview", "POST"],
  ["assistant/nudge", "POST"],
  ["assistant/query", "POST"],
  ["assistant/stream", "POST"],
  ["assistant/voice-config", "GET"],
  ["coey/capabilities", "GET"],
  ["coey/conversation", "GET"],
  ["coey/conversation", "POST"],
  ["coey/conversation", "DELETE"],
  ["coey/interpret", "POST"],
  ["coey/prepare-thought", "POST"],
  ["coey/reference-images", "POST"],
  ["link-preview", "GET"],
  ["things/improve-description", "POST"],
];

test("API-002: every H1 route with an expired or forged bearer token returns 401 'Invalid or expired session.' and makes no data call", async () => {
  setEnv({ KATALIST_COEY_CONVERSATION_ENABLED: "true", KATALIST_COEY_RETENTION_READY: "true" });
  try {
    for (const [p, method] of H1_ROUTES) {
      world.reset();
      const Route = await route(p);
      const body = method === "GET" || method === "DELETE" ? undefined : { question: "hi", id: "x", query: "x", text: "x" };
      const res = await call(Route, method, req(`/api/${p}?url=https://example.com&id=x`, { method, body, headers: bearer("forged.jwt.token") }));
      assert.equal(res.status, 401, `${method} /api/${p}`);
      assert.deepEqual(await res.json(), { message: "Invalid or expired session." }, `${method} /api/${p}`);
      assert.deepEqual(world.dataCalls(), [], `${method} /api/${p} touched the backend`);
    }
  } finally {
    setEnv({ KATALIST_COEY_CONVERSATION_ENABLED: undefined, KATALIST_COEY_RETENTION_READY: undefined });
  }
});

// ── API-004 ────────────────────────────────────────────────────────────────────────────────────────────────

test("API-004: an H2 route with SUPABASE_URL unset returns 500 with a generic body: no stack trace and no environment variable name", async () => {
  setEnv({ SUPABASE_URL: undefined, VITE_SUPABASE_URL: undefined });
  for (const [p, method, body] of [["lists/add-member", "POST", { listId: "l", personId: "p" }], ["people/directory", "GET", undefined], ["things/reopen", "POST", { thingId: "t" }]]) {
    const res = await call(await route(p), method, req(`/api/${p}`, { method, body, headers: bearer() }));
    assert.equal(res.status, 500, p);
    const text = await res.text();
    assert.doesNotMatch(text, /SUPABASE_|PUBLISHABLE_KEY|SERVICE_ROLE/, `${p} leaks an env name: ${text.slice(0, 200)}`);
    assert.doesNotMatch(text, /\n\s+at |\.ts:\d+|file:\/\//, `${p} leaks a stack trace`);
  }
});

// ── API-005 ────────────────────────────────────────────────────────────────────────────────────────────────

test("API-005: a code-activity route with Supabase env unset returns 503, not 401", async () => {
  setEnv({ SUPABASE_URL: undefined, VITE_SUPABASE_URL: undefined, SUPABASE_PUBLISHABLE_KEY: undefined });
  const Route = await route("code-activity/connection");
  const res = await call(Route, "GET", req(`/api/code-activity/connection?listId=11111111-1111-4111-8111-111111111111`, { method: "GET", headers: bearer() }));
  assert.equal(res.status, 503, "a configuration fault must not be reported as 'unauthorized' (B-27)");
});

// ── API-006 ────────────────────────────────────────────────────────────────────────────────────────────────

test("API-006: every /api route registers only real HTTP methods; POST-only routes such as /api/assistant/query have no GET handler", async () => {
  const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
  for (const file of apiRouteFiles) {
    const { Route } = await import(file);
    const handlers = Route?.server?.handlers;
    assert.ok(handlers && typeof handlers === "object", `${file} has no server handlers`);
    for (const [key, fn] of Object.entries(handlers)) {
      assert.ok(METHODS.has(key), `${path.relative(root, file)} registers ${key}`);
      assert.equal(typeof fn, "function");
    }
  }
  const expected = {
    "assistant/query": ["POST"],
    "assistant/stream": ["POST"],
    "assistant/action/preview": ["POST"],
    "auth/phone-login": ["POST"],
    "auth/login-config": ["GET"],
    "version": ["GET"],
    "lists/add-member": ["POST"],
    "people/directory": ["GET"],
    "coey/conversation": ["GET", "POST", "DELETE"],
  };
  for (const [p, methods] of Object.entries(expected)) {
    assert.deepEqual(Object.keys((await route(p)).server.handlers).sort(), [...methods].sort(), p);
  }
});

// ── API-007 ────────────────────────────────────────────────────────────────────────────────────────────────

test("API-007: readBoundedJson rejects an over-limit body without Content-Length with 413 before buffering the whole body", async () => {
  const { readBoundedJson, PayloadTooLargeError } = await import("../../server/lib/assistant-limits.ts");
  const CHUNK = 16 * 1024;
  const TOTAL_CHUNKS = 64; // 1 MiB offered against a 64 KiB limit
  let pulled = 0;
  const stream = new ReadableStream({
    pull(controller) {
      if (pulled >= TOTAL_CHUNKS) return controller.close();
      pulled++;
      controller.enqueue(new TextEncoder().encode("x".repeat(CHUNK)));
    },
  });
  const request = new Request("https://app.example.test/api/assistant/query", { method: "POST", body: stream, duplex: "half" });
  assert.equal(request.headers.get("content-length"), null);
  await assert.rejects(readBoundedJson(request), PayloadTooLargeError);
  assert.ok(pulled * CHUNK <= 128 * 1024, `read ${pulled * CHUNK} bytes before refusing a 64 KiB-limited body (B-26)`);
});

// ── API-008 ────────────────────────────────────────────────────────────────────────────────────────────────

test("API-008: a JSON body of null to /api/assistant/nudge, /api/auth/phone-login or /api/coey/conversation returns 400", async () => {
  setEnv({ KATALIST_COEY_CONVERSATION_ENABLED: "true", KATALIST_COEY_RETENTION_READY: "true", KATALIST_PHONE_AUTH_MODE: "static", KATALIST_STATIC_LOGIN_CODE: "123456" });
  try {
    const results = [];
    for (const [p, headers] of [["assistant/nudge", bearer()], ["auth/phone-login", {}], ["coey/conversation", bearer()]]) {
      const res = await safeCall(await route(p), "POST", req(`/api/${p}`, { body: "null", headers }));
      results.push([p, res.status]);
    }
    assert.deepEqual(results, [["assistant/nudge", 400], ["auth/phone-login", 400], ["coey/conversation", 400]]);
  } finally {
    setEnv({ KATALIST_COEY_CONVERSATION_ENABLED: undefined, KATALIST_COEY_RETENTION_READY: undefined, KATALIST_PHONE_AUTH_MODE: undefined, KATALIST_STATIC_LOGIN_CODE: undefined });
  }
});

// ── API-009 ────────────────────────────────────────────────────────────────────────────────────────────────

test("API-009: the 21st assistant query in one minute from one user (query or stream) returns 429 with retry-after", async () => {
  world.users["limit-user-1"] = "11111111-0000-4000-8000-000000000001";
  const query = await route("assistant/query");
  const stream = await route("assistant/stream");
  const headers = bearer("limit-user-1");
  for (let i = 0; i < 20; i++) {
    const res = await call(i % 2 ? stream : query, "POST", req("/api/assistant/query", { body: { question: "" }, headers }));
    assert.equal(res.status, 400, `request ${i + 1} is within the limit`);
  }
  for (const Route of [query, stream]) {
    const res = await call(Route, "POST", req("/api/assistant/query", { body: { question: "" }, headers }));
    assert.equal(res.status, 429);
    assert.ok(Number(res.headers.get("retry-after")) >= 1);
  }
});

test("API-009: the 31st action preview or confirm in one minute from one user returns 429", async () => {
  world.users["limit-user-2"] = "11111111-0000-4000-8000-000000000002";
  const preview = await route("assistant/action/preview");
  const confirm = await route("assistant/action/confirm");
  const headers = bearer("limit-user-2");
  for (let i = 0; i < 30; i++) {
    const res = await call(i % 2 ? confirm : preview, "POST", req("/api/assistant/action/preview", { body: {}, headers }));
    assert.equal(res.status, 400, `action ${i + 1} is within the limit`);
  }
  assert.equal((await call(preview, "POST", req("/api/assistant/action/preview", { body: {}, headers }))).status, 429);
  assert.equal((await call(confirm, "POST", req("/api/assistant/action/confirm", { body: {}, headers }))).status, 429);
});

// ── API-010 ────────────────────────────────────────────────────────────────────────────────────────────────

test("API-010: no /api route sets Access-Control-* headers or answers a cross-origin OPTIONS preflight (source + handler table)", async () => {
  const serverSide = [
    ...apiRouteFiles,
    ...walk(path.join(root, "server")).filter((f) => /\.(ts|mjs)$/.test(f)),
    ...walk(path.join(root, "src")).filter((f) => /\.server\.ts$/.test(f)),
    path.join(root, "vercel.json"),
    path.join(root, "netlify.toml"),
  ];
  for (const file of serverSide) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /access-control-allow/i, path.relative(root, file));
  }
  for (const file of apiRouteFiles) {
    const { Route } = await import(file);
    assert.equal(Route.server.handlers.OPTIONS, undefined, `${path.relative(root, file)} registers OPTIONS`);
  }
});

// ── API-021 / API-022 / API-024 / SEC-026 ──────────────────────────────────────────────────────────────────

const phoneAuth = await import("../../server/lib/phone-auth.ts");

test("API-021: login-config returns the static code in static mode, but never when KATALIST_ENV=production", async () => {
  const loginConfig = await route("auth/login-config");
  setEnv({ KATALIST_PHONE_AUTH_MODE: "static", KATALIST_STATIC_LOGIN_CODE: "123456", KATALIST_ENV: undefined, NODE_ENV: "test", KATALIST_STATIC_LOGIN_DISABLED: undefined });
  try {
    const res = await call(loginConfig, "GET", req("/api/auth/login-config", { method: "GET" }));
    assert.equal(res.headers.get("cache-control")?.includes("no-store"), true);
    assert.deepEqual(await res.json(), { mode: "static", staticCode: "123456", maintenance: false });
    setEnv({ KATALIST_ENV: "production" });
    const prod = await (await call(loginConfig, "GET", req("/api/auth/login-config", { method: "GET" }))).json();
    assert.equal(prod.staticCode, null, "a production deployment must never publish a static sign-in code");
    assert.notEqual(prod.mode, "static");
  } finally {
    setEnv({ KATALIST_PHONE_AUTH_MODE: undefined, KATALIST_STATIC_LOGIN_CODE: undefined, KATALIST_ENV: undefined, NODE_ENV: "test" });
  }
});

test("API-022: with NODE_ENV=production, KATALIST_PHONE_AUTH_MODE unset and VITE_KATALIST_FIXED_OTP=111111, phoneAuthConfig() is off", () => {
  assert.deepEqual(phoneAuth.phoneAuthConfig({ NODE_ENV: "production", VITE_KATALIST_FIXED_OTP: "111111" }), { mode: "off", staticCode: null });
  assert.deepEqual(phoneAuth.phoneAuthConfig({ KATALIST_ENV: "production", VITE_KATALIST_FIXED_OTP: "111111" }), { mode: "off", staticCode: null });
  assert.deepEqual(phoneAuth.phoneAuthConfig({ VITE_KATALIST_ENV: "production", VITE_KATALIST_FIXED_OTP: "111111" }), { mode: "off", staticCode: null });
  assert.deepEqual(phoneAuth.publicLoginConfig({ NODE_ENV: "production", VITE_KATALIST_FIXED_OTP: "111111" }), { mode: "off", staticCode: null });
});

function limiterAdmin({ allowed = true } = {}) {
  const calls = [];
  return {
    calls,
    rpc: async (name, args) => (calls.push([name, args]), { data: { allowed, retry_after_s: 60 }, error: null }),
    auth: { admin: { createUser: async () => ({ data: null, error: { message: "x" } }), listUsers: async () => ({ data: { users: [] }, error: null }), generateLink: async () => ({ data: null, error: { message: "x" } }) } },
  };
}
const STATIC_ENV = { KATALIST_PHONE_AUTH_MODE: "static", KATALIST_STATIC_LOGIN_CODE: "123456", KATALIST_AUTH_LIMIT_SECRET: "limiter-pepper-for-tests" };

test("API-024: phone-login accepts only six digits and compares with timingSafeEqual after the /^\\d{6}$/ check (behavioural + source)", async () => {
  for (const code of ["12345", "1234567", "12345a", "١٢٣٤٥٦", 123456, null, "", " 123456"]) {
    const result = await phoneAuth.staticPhoneLogin({ admin: limiterAdmin(), phone: "+919876543210", code, ip: "203.0.113.9", maintenance: false, env: STATIC_ENV });
    assert.deepEqual([result.ok, result.status, result.code], [false, 401, "wrong_code"], `code ${JSON.stringify(code)}`);
  }
  const text = src("server/lib/phone-auth.ts");
  assert.match(text, /if \(typeof submitted !== "string" \|\| !\/\^\\d\{6\}\$\/\.test\(submitted\)\) return false;\s*return timingSafeEqual\(/);
});

test("SEC-026: with KATALIST_AUTH_LIMIT_SECRET and SUPABASE_SERVICE_ROLE_KEY both unset, phone-login refuses to run instead of using the constant pepper", async () => {
  const admin = limiterAdmin();
  const env = { KATALIST_PHONE_AUTH_MODE: "static", KATALIST_STATIC_LOGIN_CODE: "123456" };
  const result = await phoneAuth.staticPhoneLogin({ admin, phone: "+919876543210", code: "123456", ip: "203.0.113.9", maintenance: false, env });
  assert.equal(result.ok, false);
  assert.equal(result.status, 503);
  assert.deepEqual(admin.calls, [], "no limiter key may be derived from the constant 'katalist' pepper");
});

// ── API-026 ────────────────────────────────────────────────────────────────────────────────────────────────

test("API-026: GET /api/version returns 200 {commit, deployment} with no-store and no auth; commit falls back KATALIST_BUILD_SHA → VERCEL_GIT_COMMIT_SHA → unknown", async () => {
  const version = await route("version");
  const read = async () => {
    const res = await call(version, "GET", req("/api/version", { method: "GET" }));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    return res.json();
  };
  try {
    setEnv({ KATALIST_BUILD_SHA: "abc123", VERCEL_GIT_COMMIT_SHA: "def456", VERCEL_DEPLOYMENT_ID: "dpl_1" });
    assert.deepEqual(await read(), { commit: "abc123", deployment: "dpl_1" });
    setEnv({ KATALIST_BUILD_SHA: undefined });
    assert.deepEqual(await read(), { commit: "def456", deployment: "dpl_1" });
    setEnv({ VERCEL_GIT_COMMIT_SHA: undefined, VERCEL_DEPLOYMENT_ID: undefined });
    assert.deepEqual(await read(), { commit: "unknown", deployment: null });
    assert.deepEqual(world.log, [], "no session is verified and nothing is read");
  } finally {
    setEnv({ KATALIST_BUILD_SHA: undefined, VERCEL_GIT_COMMIT_SHA: undefined, VERCEL_DEPLOYMENT_ID: undefined });
  }
});

test("API-026: /api/version exposes no secrets even when they are set", async () => {
  setEnv({ CRON_SECRET: "SECRET_SENTINEL_CRON" });
  try {
    const res = await call(await route("version"), "GET", req("/api/version", { method: "GET" }));
    assert.doesNotMatch(await res.text(), /SECRET_SENTINEL|service-role-test-key/);
  } finally {
    setEnv({ CRON_SECRET: undefined });
  }
});

test("API-002: a valid token on an H1 route still verifies the session (sanity check for the forged-token case)", async () => {
  const res = await call(await route("coey/capabilities"), "GET", req("/api/coey/capabilities", { method: "GET", headers: bearer(GOOD_TOKEN) }));
  assert.equal(res.status, 200);
});
