import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, beforeEach, after } from "node:test";
import { BASE_ENV, call, createWorld, installRouteMocks, req, restoreEnv, root, setEnv } from "../support/api-route-fakes.mjs";
import path from "node:path";

/**
 * Catalogue 05, section B3: cron and job routes. Secrets here are synthetic test values.
 * Real route modules run; Supabase and Firebase are scripted.
 */
const world = createWorld();
installRouteMocks(world);
const CRON = "cron-secret-for-tests-0123456789";
const SCHED = "scheduler-secret-for-tests-0123";
setEnv({ ...BASE_ENV, KATALIST_BACKGROUND_JOBS_ENABLED: "true", KATALIST_MAINTENANCE: undefined, KATALIST_OUTBOUND_DELIVERY_ENABLED: undefined, CRON_SECRET: CRON, COEY_SCHEDULER_SECRET: undefined });
after(restoreEnv);
beforeEach(() => {
  world.reset();
  setEnv({ CRON_SECRET: CRON, COEY_SCHEDULER_SECRET: undefined });
});

const route = async (p) => (await import(`../../src/routes/api/${p}.ts`)).Route;
const daily = await route("jobs/daily-maintenance");
const escalate = await route("jobs/escalate-nudges");
const followups = await route("jobs/coey-followups");
const cleanup = await route("qa/evidence/cleanup");
const src = (p) => readFileSync(path.join(root, p), "utf8");
const backend = () => world.dataCalls();

for (const [name, Route] of [["daily-maintenance", daily], ["escalate-nudges", escalate]]) {
  test(`API-040: /api/jobs/${name} with CRON_SECRET unset returns 401 even with a bearer token, before any database access`, async () => {
    setEnv({ CRON_SECRET: undefined });
    for (const headers of [{ authorization: "Bearer " }, { authorization: "Bearer undefined" }, { authorization: `Bearer ${CRON}` }, { "x-cron-secret": "" }]) {
      for (const method of ["GET", "POST"]) {
        const res = await call(Route, method, req(`/api/jobs/${name}`, { method, headers }));
        assert.equal(res.status, 401, `${method} ${JSON.stringify(headers)}`);
      }
    }
    assert.deepEqual(backend(), []);
  });

  test(`API-041: /api/jobs/${name} with the wrong secret in Authorization or x-cron-secret returns 401 (behavioural)`, async () => {
    for (const headers of [{ authorization: `Bearer ${CRON}x` }, { authorization: CRON }, { "x-cron-secret": `${CRON.slice(0, -1)}` }, { "x-cron-secret": `Bearer ${CRON}` }]) {
      const res = await call(Route, "POST", req(`/api/jobs/${name}`, { headers }));
      assert.equal(res.status, 401, JSON.stringify(headers));
    }
    assert.deepEqual(backend(), []);
  });
}

test("API-041: daily-maintenance and escalate-nudges compare CRON_SECRET in constant time (source assertion)", () => {
  for (const file of ["src/routes/api/jobs/daily-maintenance.ts", "src/routes/api/jobs/escalate-nudges.ts"]) {
    const text = src(file);
    assert.match(text, /timingSafeEqual/, `${file} must use crypto.timingSafeEqual`);
    assert.doesNotMatch(text, /===\s*`Bearer \$\{secret\}`|===\s*secret\b/, `${file} compares the secret with ===`);
  }
});

test("API-043: escalate-nudges stamps pushed_at only on rows whose push was sent, and rows beyond the first 500 are picked up on the next run", async () => {
  const rows = Array.from({ length: 600 }, (_, i) => ({ id: `n${i}`, profile_id: `p${i % 3}`, title: "Stale", body: "b", thing_id: null, kind: "auto_nudge", pushed_at: null }));
  world.rpc = () => ({ data: 1, error: null });
  world.query = (ctx) => {
    if (ctx.table === "notifications" && ctx.op === "select") {
      const limit = ctx.filters.find(([op]) => op === "limit")?.[1] ?? Infinity;
      return { data: rows.filter((r) => r.pushed_at === null).slice(0, limit), error: null };
    }
    if (ctx.table === "notifications" && ctx.op === "update") {
      const ids = ctx.filters.find(([op, col]) => op === "in" && col === "id")[2];
      for (const r of rows) if (ids.includes(r.id)) r.pushed_at = ctx.payload.pushed_at;
      return { data: null, error: null };
    }
    if (ctx.table === "device_tokens") return { data: ["p0", "p1", "p2"].map((p) => ({ profile_id: p, token: `tok-${p}` })), error: null };
    return { data: null, error: null };
  };
  // Firebase rejects every send to profile p2.
  world.pushResult = (tokens) => (tokens.includes("tok-p2") ? { sent: 0, attempted: 1, reason: "send_failed" } : { sent: tokens.length, attempted: tokens.length });
  const first = await call(escalate, "GET", req("/api/jobs/escalate-nudges", { method: "GET", headers: { authorization: `Bearer ${CRON}` } }));
  assert.equal(first.status, 200);
  const failedStamped = rows.filter((r) => r.profile_id === "p2" && r.pushed_at !== null);
  assert.equal(failedStamped.length, 0, `${failedStamped.length} rows whose push failed were stamped pushed_at and will never be retried (B-21)`);
  await call(escalate, "GET", req("/api/jobs/escalate-nudges", { method: "GET", headers: { authorization: `Bearer ${CRON}` } }));
  const delivered = rows.filter((r) => r.profile_id !== "p2");
  assert.ok(delivered.every((r) => r.pushed_at !== null), "rows beyond the first 500 are processed by the next run");
});

test("API-044: /api/jobs/coey-followups authorises with COEY_SCHEDULER_SECRET or CRON_SECRET, in Authorization: Bearer or x-cron-secret", async () => {
  setEnv({ COEY_SCHEDULER_SECRET: SCHED });
  world.query = () => ({ data: [], error: null });
  for (const headers of [{ authorization: `Bearer ${SCHED}` }, { "x-cron-secret": SCHED }, { authorization: `Bearer ${CRON}` }, { "x-cron-secret": CRON }]) {
    const res = await call(followups, "POST", req("/api/jobs/coey-followups", { headers }));
    assert.equal(res.status, 200, JSON.stringify(headers));
  }
  for (const headers of [{ authorization: `Bearer ${SCHED}x` }, { "x-cron-secret": CRON.slice(1) }, {}]) {
    const res = await call(followups, "POST", req("/api/jobs/coey-followups", { headers }));
    assert.equal(res.status, 401, JSON.stringify(headers));
  }
});

test("API-044: /api/jobs/coey-followups with both secrets unset returns 401 for any presented value, before database access", async () => {
  setEnv({ COEY_SCHEDULER_SECRET: undefined, CRON_SECRET: undefined });
  for (const headers of [{}, { authorization: "Bearer " }, { "x-cron-secret": "" }, { authorization: "Bearer undefined" }]) {
    const res = await call(followups, "GET", req("/api/jobs/coey-followups", { method: "GET", headers }));
    assert.equal(res.status, 401, JSON.stringify(headers));
  }
  assert.deepEqual(backend(), []);
});

test("API-044: coey-followups compares with timingSafeEqual only after a length check (source assertion)", () => {
  const text = src("src/routes/api/jobs/coey-followups.ts");
  assert.match(text, /secret!?\.length === presented\.length && timingSafeEqual\(/);
});

test("API-046: /api/qa/evidence/cleanup with the wrong bearer token returns 401 not_authenticated before any database access (behavioural)", async () => {
  for (const headers of [{ authorization: `Bearer ${CRON}x` }, { authorization: CRON }, {}]) {
    const res = await call(cleanup, "POST", req("/api/qa/evidence/cleanup", { headers }));
    assert.equal(res.status, 401, JSON.stringify(headers));
    const body = await res.json();
    assert.equal(body.data?.code, "not_authenticated");
  }
  assert.deepEqual(backend(), []);
});

test("API-046: /api/qa/evidence/cleanup compares CRON_SECRET in constant time (source assertion)", () => {
  const text = src("server/handlers/qa/evidence/cleanup.post.ts");
  assert.match(text, /timingSafeEqual/, "cleanup must use crypto.timingSafeEqual");
  assert.doesNotMatch(text, /!==\s*`Bearer \$\{secret\}`/, "cleanup compares the secret with !==");
});

for (const [name, Route] of [["daily-maintenance", daily], ["escalate-nudges", escalate]]) {
  test(`API-048: a 500 from /api/jobs/${name} carries no raw database error.message`, async () => {
    world.rpc = () => ({ data: null, error: { message: "SECRET_SENTINEL relation kp.x does not exist" } });
    const res = await call(Route, "GET", req(`/api/jobs/${name}`, { method: "GET", headers: { authorization: `Bearer ${CRON}` } }));
    assert.equal(res.status, 500);
    assert.ok(!(await res.text()).includes("SECRET_SENTINEL"));
  });
}
