import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { after, beforeEach, test } from "node:test";
import { BASE_ENV, createWorld, installRouteMocks, req, restoreEnv, root, setEnv } from "../support/api-route-fakes.mjs";

/**
 * Catalogue 05: direct web-unit coverage for rows that earlier had only source checks or a manual entry
 * (API-025, BUILD-003, BUILD-013, BUILD-016). Route handlers run in process against the scripted Supabase
 * client from api-route-fakes.mjs; nothing leaves the process.
 */
const world = createWorld();
installRouteMocks(world);
setEnv(BASE_ENV);
after(restoreEnv);
beforeEach(() => {
  world.reset();
  setEnv(BASE_ENV);
});

const route = async (p) => (await import(`../../src/routes/api/${p}.ts`)).Route;
const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });

// ── API-025 ────────────────────────────────────────────────────────────────────────────────────────────────

test("API-025: behind a proxy that appends to X-Forwarded-For, a spoofed first value does not give the same client a fresh per-IP limiter key (B-20)", async () => {
  setEnv({ KATALIST_PHONE_AUTH_MODE: "static", KATALIST_STATIC_LOGIN_CODE: "123456", KATALIST_AUTH_LIMIT_SECRET: "limiter-pepper-for-tests", KATALIST_ENV: undefined, KATALIST_MAINTENANCE: undefined });
  world.rpc = ({ name }) => (name === "phone_login_attempt" ? { data: { allowed: true, retry_after_s: 0 }, error: null } : { data: null, error: null });
  const login = await route("auth/phone-login");
  const REAL_CLIENT = "198.51.100.7";
  for (let n = 1; n <= 6; n++) {
    const res = await login.server.handlers.POST({
      request: req("/api/auth/phone-login", {
        body: { phone: "+919876543210", otp: "000000" },
        // The client forges the first value; the proxy appends the address it actually saw.
        headers: { "x-forwarded-for": `203.0.113.${n}, ${REAL_CLIENT}` },
      }),
    });
    assert.equal(res.status, 401, "a wrong code is refused");
  }
  const ipKeys = world.log.filter((e) => e.kind === "rpc" && e.name === "phone_login_attempt").map((e) => e.args.p_ip_key);
  assert.equal(ipKeys.length, 6, "every attempt reached the persistent limiter");
  assert.equal(new Set(ipKeys).size, 1, `six attempts from ${REAL_CLIENT} were counted under ${new Set(ipKeys).size} different per-IP keys, so a forged X-Forwarded-For resets the limiter (src/routes/api/auth/phone-login.ts:9-11)`);
});

test("API-025: x-real-ip, when a platform sets it, wins over any X-Forwarded-For value", async () => {
  setEnv({ KATALIST_PHONE_AUTH_MODE: "static", KATALIST_STATIC_LOGIN_CODE: "123456", KATALIST_AUTH_LIMIT_SECRET: "limiter-pepper-for-tests", KATALIST_ENV: undefined, KATALIST_MAINTENANCE: undefined });
  world.rpc = ({ name }) => (name === "phone_login_attempt" ? { data: { allowed: true, retry_after_s: 0 }, error: null } : { data: null, error: null });
  const login = await route("auth/phone-login");
  for (let n = 1; n <= 3; n++) {
    await login.server.handlers.POST({
      request: req("/api/auth/phone-login", { body: { phone: "+919876543210", otp: "000000" }, headers: { "x-real-ip": "198.51.100.7", "x-forwarded-for": `203.0.113.${n}` } }),
    });
  }
  const ipKeys = world.log.filter((e) => e.kind === "rpc" && e.name === "phone_login_attempt").map((e) => e.args.p_ip_key);
  const { limiterKey } = await import("../../server/lib/phone-auth.ts");
  assert.deepEqual([...new Set(ipKeys)], [limiterKey("ip", "198.51.100.7", { KATALIST_AUTH_LIMIT_SECRET: "limiter-pepper-for-tests" })]);
});

// ── BUILD-003 ──────────────────────────────────────────────────────────────────────────────────────────────

test("BUILD-003: npm test runs the Node test runner over tests/unit/**/*.test.mjs, and every unit or backend test file matches that glob", () => {
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  assert.match(pkg.scripts.test, /node .*--test 'tests\/unit\/\*\*\/\*\.test\.mjs'/);
  const testLike = walk(path.join(root, "tests", "unit")).filter((f) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(f));
  const outside = testLike.filter((f) => !f.endsWith(".test.mjs")).map((f) => path.relative(root, f));
  assert.deepEqual(outside, [], "a test file that the npm test glob would silently skip");
  assert.ok(testLike.some((f) => f.includes(`${path.sep}backend${path.sep}`)), "the backend PGLite tests are under the same glob");
});

// ── BUILD-013 ──────────────────────────────────────────────────────────────────────────────────────────────

test("BUILD-013: a request that needs a user session fails fast and names SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY when the publishable key is missing", async () => {
  setEnv({ SUPABASE_PUBLISHABLE_KEY: undefined, VITE_SUPABASE_PUBLISHABLE_KEY: undefined });
  const { requireUser } = await import("../../server/lib/require-user.ts");
  const { H3Event } = await import("h3");
  const event = new H3Event(new Request("https://app.example.test/api/people/directory", { headers: { authorization: "Bearer good-token" } }));
  await assert.rejects(() => requireUser(event), /SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY must be set/);
  assert.deepEqual(world.log.filter((e) => e.kind === "getUser"), [], "no session is verified with a half-configured client");
});

test("BUILD-013: VITE_SUPABASE_PROJECT_ID is not read by any app or server code (decision needed: drop it from the required list or start reading it)", () => {
  const files = [...walk(path.join(root, "src")), ...walk(path.join(root, "server"))].filter((f) => /\.(ts|tsx|mjs|js)$/.test(f) && !f.endsWith("routeTree.gen.ts"));
  const readers = files.filter((f) => readFileSync(f, "utf8").includes("VITE_SUPABASE_PROJECT_ID")).map((f) => path.relative(root, f));
  assert.deepEqual(readers, [], "if code starts reading VITE_SUPABASE_PROJECT_ID, add it to the fail-fast checks and update BUILD-013");
});

// ── BUILD-016 ──────────────────────────────────────────────────────────────────────────────────────────────

const runbook = () => readFileSync(path.join(root, "docs", "runbooks", "pending-migrations.md"), "utf8");
const migrations = () => readdirSync(path.join(root, "supabase", "migrations")).filter((f) => f.endsWith(".sql")).sort();

test("BUILD-016: the pending-migrations ledger lists every migration file newer than its oldest pending entry, each with a UAT and a Production status", () => {
  const text = runbook();
  const rows = [...text.matchAll(/^\|\s*\d+\s*\|\s*`([0-9]{14}_[^`]+\.sql)`\s*\|[^|]*\|([^|]*)\|([^|]*)\|/gm)].map((m) => ({ file: m[1], uat: m[2].trim(), prod: m[3].trim() }));
  assert.ok(rows.length > 0, "the ledger table was found");
  for (const r of rows) {
    assert.ok(migrations().includes(r.file), `${r.file} is listed but does not exist in supabase/migrations`);
    assert.ok(r.uat.length > 0 && r.prod.length > 0, `${r.file} has both statuses`);
  }
  const oldest = rows.map((r) => r.file).sort()[0];
  const unlisted = migrations().filter((f) => f >= oldest && !rows.some((r) => r.file === f));
  assert.deepEqual(unlisted, [], `migrations newer than ${oldest} that the ledger does not track`);
});

test("BUILD-016: the ledger tracks 20261006150000_mention_notifications.sql, which UAT is known to lack (CONTRACT-001)", () => {
  assert.ok(migrations().includes("20261006150000_mention_notifications.sql"));
  assert.match(runbook(), /20261006150000_mention_notifications\.sql/, "docs/runbooks/pending-migrations.md does not list the mention notifications migration");
});
