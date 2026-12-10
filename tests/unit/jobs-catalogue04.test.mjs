// Catalogue 04 · section 17 (Jobs and cron). Route-level tests for
// /api/jobs/daily-maintenance, /api/jobs/escalate-nudges and
// /api/jobs/coey-followups with a fake service-role client and a fake FCM
// sender. Nothing here reaches a database or Firebase.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, mock, beforeEach, after } from "node:test";
import { fakeSupabase, inValue } from "../support/fake-supabase-client.mjs";

let admin = fakeSupabase();
const pushes = [];
let pushResult = () => 1;
let detailedResult = () => ({ sent: 1, attempted: 1 });
let planned = { due: [], deferredUntil: [] };
let planInput = null;

mock.module("@tanstack/react-router", { namedExports: { createFileRoute: () => (config) => config } });
mock.module("@/integrations/supabase/client.server", {
  namedExports: { supabaseAdmin: new Proxy({}, { get: (_, key) => admin[key] }) },
});
mock.module("@/lib/fcm.server", {
  namedExports: {
    sendPush: async (tokens, notification, data) => {
      pushes.push({ tokens, notification, data });
      return tokens.length ? pushResult(tokens) : 0;
    },
    sendPushDetailed: async (tokens, notification, data) => {
      pushes.push({ tokens, notification, data });
      return detailedResult(tokens);
    },
  },
});
mock.module("@/features/court/coey/schedules", {
  namedExports: {
    scheduleFromRow: (r) => ({ thingId: r.thing_id, holderProfileId: r.holder_profile_id, senderProfileId: r.sender_profile_id }),
  },
});
mock.module("@/domain/coey/followup", {
  namedExports: {
    planFollowUps: (items, now) => { planInput = { items, now }; return planned; },
    batchByHolder: (due) => {
      const map = new Map();
      for (const f of due) map.set(f.holderProfileId, [...(map.get(f.holderProfileId) ?? []), f]);
      return map;
    },
  },
});

const { Route: daily } = await import("../../src/routes/api/jobs/daily-maintenance.ts");
const { Route: escalate } = await import("../../src/routes/api/jobs/escalate-nudges.ts");
const { Route: followups } = await import("../../src/routes/api/jobs/coey-followups.ts");

const keys = ["KATALIST_MAINTENANCE", "KATALIST_BACKGROUND_JOBS_ENABLED", "KATALIST_OUTBOUND_DELIVERY_ENABLED", "CRON_SECRET", "COEY_SCHEDULER_SECRET"];
const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
after(() => { for (const k of keys) saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]); });

const SECRET = "cron-secret-for-tests-0123456789";
beforeEach(() => {
  process.env.KATALIST_BACKGROUND_JOBS_ENABLED = "true";
  delete process.env.KATALIST_MAINTENANCE;
  delete process.env.KATALIST_OUTBOUND_DELIVERY_ENABLED;
  process.env.CRON_SECRET = SECRET;
  delete process.env.COEY_SCHEDULER_SECRET;
  admin = fakeSupabase();
  pushes.length = 0;
  pushResult = () => 1;
  detailedResult = () => ({ sent: 1, attempted: 1 });
  planned = { due: [], deferredUntil: [] };
  planInput = null;
});

function call(route, { method = "GET", headers = {} } = {}) {
  return route.server.handlers[method]({ request: new Request("https://example.test/api/jobs/x", { method, headers }) });
}
const bearer = { authorization: `Bearer ${SECRET}` };

// ---------------------------------------------------------------- auth -----

test("JOB-003: coey-followups answers 503 background_jobs_disabled when jobs are off, before any backend access", async () => {
  delete process.env.KATALIST_BACKGROUND_JOBS_ENABLED;
  admin = new Proxy({}, { get() { throw new Error("disabled handler accessed backend"); } });
  for (const method of ["GET", "POST"]) {
    const response = await call(followups, { method, headers: bearer });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "background_jobs_disabled" });
  }
});

test("JOB-005: with jobs on and CRON_SECRET unset, daily-maintenance and escalate-nudges answer 401 unauthorized", async () => {
  delete process.env.CRON_SECRET;
  for (const route of [daily, escalate]) {
    for (const headers of [{}, { authorization: "Bearer " }, { authorization: "Bearer undefined" }, { "x-cron-secret": "" }]) {
      const response = await call(route, { headers });
      assert.equal(response.status, 401);
      assert.deepEqual(await response.json(), { error: "unauthorized" });
    }
  }
  assert.equal(admin.rpcCalls.length, 0);
});

test("JOB-006: a wrong bearer, a wrong x-cron-secret or the secret without the Bearer prefix is refused with 401", async () => {
  for (const route of [daily, escalate, followups]) {
    for (const headers of [{ authorization: "Bearer wrong" }, { "x-cron-secret": "wrong" }, { authorization: SECRET }]) {
      const response = await call(route, { method: "POST", headers });
      if (route === followups && headers.authorization === SECRET) {
        // coey-followups strips an optional "Bearer " prefix, so a bare secret in Authorization is accepted there.
        continue;
      }
      assert.equal(response.status, 401, JSON.stringify(headers));
    }
  }
  assert.equal(admin.rpcCalls.filter((c) => c.fn !== "claim_coey_pushes").length, 0);
});

test("JOB-007: the Vercel GET with Bearer and a manual POST with x-cron-secret both run run_daily_maintenance and return {emitted}", async () => {
  admin = fakeSupabase({ rpc: { run_daily_maintenance: () => ({ data: 4, error: null }) } });
  const viaGet = await call(daily, { headers: bearer });
  assert.equal(viaGet.status, 200);
  assert.deepEqual(await viaGet.json(), { emitted: 4 });
  const viaPost = await call(daily, { method: "POST", headers: { "x-cron-secret": SECRET } });
  assert.deepEqual(await viaPost.json(), { emitted: 4 });
  assert.deepEqual(admin.rpcCalls.map((c) => c.fn), ["run_daily_maintenance", "run_daily_maintenance"]);
});

test("JOB-008: a run_daily_maintenance error returns 500 without exposing the database message", async () => {
  admin = fakeSupabase({ rpc: { run_daily_maintenance: () => ({ data: null, error: { message: 'relation "notification_log" does not exist' } }) } });
  const response = await call(daily, { headers: bearer });
  assert.equal(response.status, 500);
  const body = await response.json();
  assert.doesNotMatch(JSON.stringify(body), /notification_log|relation/);
});

test("JOB-024: daily-maintenance and escalate-nudges compare the cron secret in constant time, like coey-followups", () => {
  for (const name of ["daily-maintenance", "escalate-nudges"]) {
    const source = readFileSync(new URL(`../../src/routes/api/jobs/${name}.ts`, import.meta.url), "utf8");
    assert.match(source, /timingSafeEqual/, `${name} uses a constant-time comparison`);
  }
});

test("JOB-014: daily-maintenance is scheduled before escalate-nudges on the same day, so the brief is swept the same morning", () => {
  const { crons } = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8"));
  const at = (path) => {
    const [m, h] = crons.find((c) => c.path === path).schedule.split(" ").map(Number);
    return h * 60 + m;
  };
  assert.ok(at("/api/jobs/daily-maintenance") < at("/api/jobs/escalate-nudges"));
});

// ------------------------------------------------------ escalate-nudges ----

function sweepClient({ pending, tokens = [], throwOn } = {}) {
  return fakeSupabase({
    rpc: { run_nudge_escalation: () => ({ data: 0, error: null }) },
    tables: {
      notifications: (q) => {
        if (throwOn === "notifications") throw new Error("boom");
        return q.op === "select" ? { data: pending } : { data: null, error: null };
      },
      device_tokens: () => ({ data: tokens }),
    },
  });
}
const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";
const pendingRows = [
  { id: "n-brief", profile_id: P1, title: "Morning!", body: "3 things in your court today.", thing_id: null, kind: "morning_brief" },
  { id: "n-stale", profile_id: P1, title: "Gone cold", body: null, thing_id: "t1", kind: "auto_nudge_stale" },
  { id: "n-notoken", profile_id: P2, title: "A quick tidy-up?", body: "2 items gathering dust.", thing_id: null, kind: "spring_clean" },
];

test("JOB-009: escalate-nudges runs the retired escalation (0), sweeps the four Coey kinds from the last 24 h and pushes them", async () => {
  admin = sweepClient({ pending: pendingRows, tokens: [{ profile_id: P1, token: "tok-1" }] });
  const before = Date.now();
  const response = await call(escalate, { headers: bearer });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { emitted: 0, pushed: 2 });
  const select = admin.calls.find((c) => c.table === "notifications" && c.op === "select");
  assert.deepEqual(inValue(select, "kind"), ["auto_nudge", "auto_nudge_stale", "morning_brief", "spring_clean"]);
  assert.ok(select.filters.some(([n, c, v]) => n === "is" && c === "pushed_at" && v === null));
  const since = Date.parse(select.filters.find(([n, c]) => n === "gt" && c === "created_at")[2]);
  assert.ok(Math.abs(before - 24 * 3600 * 1000 - since) < 5000);
  assert.ok(select.filters.some(([n, v]) => n === "limit" && v === 500));
  assert.equal(pushes.length, 2);
  assert.equal(pushes[0].notification.title, "Coey");
  assert.equal(pushes[0].notification.body, "Morning! 3 things in your court today.");
});

test("JOB-010: notifications that were not delivered (no tokens, delivery off, failed send) stay unpushed for a retry", async () => {
  pushResult = (tokens) => (tokens.includes("tok-fail") ? 0 : 1);
  admin = sweepClient({ pending: pendingRows, tokens: [{ profile_id: P1, token: "tok-fail" }] });
  await call(escalate, { headers: bearer });
  const update = admin.calls.find((c) => c.table === "notifications" && c.op === "update");
  const stamped = update ? inValue(update, "id") : [];
  assert.ok(!stamped.includes("n-notoken"), "a profile without device tokens was stamped pushed_at");
  assert.ok(!stamped.includes("n-brief"), "a failed send was stamped pushed_at");
});

test("JOB-011: a second sweep after every row was stamped pushes nothing", async () => {
  admin = sweepClient({ pending: [], tokens: [{ profile_id: P1, token: "tok-1" }] });
  const response = await call(escalate, { headers: bearer });
  assert.deepEqual(await response.json(), { emitted: 0, pushed: 0 });
  assert.equal(pushes.length, 0);
  assert.ok(!admin.calls.some((c) => c.op === "update"));
});

test("JOB-012: a push or token query that throws still returns 200 with the escalation result", async () => {
  admin = sweepClient({ pending: pendingRows, throwOn: "notifications" });
  const response = await call(escalate, { headers: bearer });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { emitted: 0, pushed: 0 });
});

test("JOB-013: sweep pushes open real web routes: auto_nudge_stale opens /nudges and the others open the Court at /", async () => {
  const rows = [...pendingRows, { id: "n-auto", profile_id: P1, title: "Nudge", body: "x", thing_id: "t2", kind: "auto_nudge" }];
  admin = sweepClient({ pending: rows, tokens: [{ profile_id: P1, token: "tok-1" }, { profile_id: P2, token: "tok-2" }] });
  await call(escalate, { headers: bearer });
  const urlFor = (kind) => pushes.find((p) => p.data.kind === kind).data.url;
  assert.equal(urlFor("auto_nudge_stale"), "/nudges");
  for (const kind of ["auto_nudge", "morning_brief", "spring_clean"]) assert.equal(urlFor(kind), "/", `${kind} push URL`);
});

// -------------------------------------------------------- coey-followups ---

const H1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const H2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const S1 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
function followupClient({ pages = [[]], scheduleError, applyError, claimed = [], tokens = [] } = {}) {
  let page = 0;
  return fakeSupabase({
    tables: {
      thing_schedules: () => (scheduleError ? { data: null, error: { message: "x" } } : { data: pages[page++] ?? [] }),
      profiles: () => ({ data: [{ id: H1, timezone: "Asia/Kolkata" }, { id: H2, timezone: "America/New_York" }] }),
      profile_calendars: () => ({ data: [{ profile_id: H1, work_days: [1, 2, 3, 4, 5], work_start: 9, work_end: 18, off_saturdays: [], holidays: [], festivals: [], leave: [], home_start: 18, home_end: 22, revision: 7 }] }),
      device_tokens: () => ({ data: tokens }),
    },
    rpc: {
      coey_apply_followups: (args) => (applyError?.(args) ? { data: null, error: { message: "boom" } } : { data: { delivered: args.p_items.length, deferred: false, notification_id: `n-${args.p_holder}` } }),
      claim_coey_pushes: () => ({ data: claimed }),
      finish_coey_push: () => ({ data: null }),
    },
  });
}
const row = (thing, holder, sender = S1) => ({ thing_id: thing, holder_profile_id: holder, sender_profile_id: sender });
const due = (thing, holder, dueAt, step = 2) => ({ thingId: thing, holderProfileId: holder, dueAt, step, kind: "cadence", revision: 1 });

test("JOB-015: coey-followups accepts COEY_SCHEDULER_SECRET or CRON_SECRET by x-cron-secret or Bearer, and refuses everything else", async () => {
  process.env.COEY_SCHEDULER_SECRET = "scheduler-secret-0123456789";
  for (const headers of [{ "x-cron-secret": "scheduler-secret-0123456789" }, { authorization: "Bearer scheduler-secret-0123456789" }, { "x-cron-secret": SECRET }, bearer]) {
    admin = followupClient();
    assert.equal((await call(followups, { method: "POST", headers })).status, 200, JSON.stringify(headers));
  }
  for (const headers of [{}, { "x-cron-secret": "scheduler-secret-012345678" }, { "x-cron-secret": "x".repeat(SECRET.length) }]) {
    admin = followupClient();
    assert.equal((await call(followups, { method: "POST", headers })).status, 401, JSON.stringify(headers));
  }
  delete process.env.COEY_SCHEDULER_SECRET;
  delete process.env.CRON_SECRET;
  admin = followupClient();
  assert.equal((await call(followups, { headers: { "x-cron-secret": "" } })).status, 401);
});

test("JOB-016: coey-followups reads open, caught and promised non-private schedules page by page, skips self-held rows and plans with holder calendars", async () => {
  const page1 = Array.from({ length: 1000 }, (_, i) => row(`t${i}`, H1));
  const page2 = [row("self", S1, S1), row("t-h2", H2)];
  admin = followupClient({ pages: [page1, page2] });
  const response = await call(followups, { headers: bearer });
  assert.equal(response.status, 200);
  const reads = admin.calls.filter((c) => c.table === "thing_schedules");
  assert.equal(reads.length, 2);
  assert.deepEqual(inValue(reads[0], "state"), ["open", "caught", "promised"]);
  assert.ok(reads[0].filters.some(([n, c, v]) => n === "eq" && c === "private_wait" && v === false));
  assert.ok(reads[0].filters.some(([n, c, v]) => n === "is" && c === "inbox_reason" && v === null));
  assert.deepEqual(reads[1].filters.find(([n]) => n === "range").slice(1), [1000, 1999]);
  const thingIds = planInput.items.map((i) => i.schedule.thingId);
  assert.equal(thingIds.length, 1001);
  assert.ok(!thingIds.includes("self"));
  const h1 = planInput.items.find((i) => i.schedule.holderProfileId === H1).holderCal;
  assert.equal(h1.timezone, "Asia/Kolkata");
  assert.equal(h1.workStart, 9);
  const h2 = planInput.items.find((i) => i.schedule.holderProfileId === H2).holderCal;
  assert.equal(h2.timezone, "America/New_York");
});

test("JOB-017: a holder with more than 50 due items gets the 50 oldest; the rest are reported as carried", async () => {
  planned = { due: Array.from({ length: 53 }, (_, i) => due(`t${i}`, H1, 1000 - i)), deferredUntil: [] };
  admin = followupClient({ pages: [[row("t0", H1)]] });
  const body = await (await call(followups, { headers: bearer })).json();
  const apply = admin.rpcCalls.find((c) => c.fn === "coey_apply_followups");
  assert.equal(apply.args.p_items.length, 50);
  assert.ok(!apply.args.p_items.some((i) => ["t0", "t1", "t2"].includes(i.thing_id)), "the three newest are carried");
  assert.equal(body.carried, 3);
  assert.equal(apply.args.p_budget, 3);
  assert.equal(apply.args.p_items[0].calendar_revision, 7);
});

test("JOB-018: a schedules read error returns 500 'schedules unavailable'; one holder's apply error does not stop the others", async () => {
  admin = followupClient({ scheduleError: true });
  const failed = await call(followups, { headers: bearer });
  assert.equal(failed.status, 500);
  assert.deepEqual(await failed.json(), { error: "schedules unavailable" });

  planned = { due: [due("a", H1, 1), due("b", H2, 2)], deferredUntil: [] };
  admin = followupClient({ pages: [[row("a", H1), row("b", H2)]], applyError: (args) => args.p_holder === H1 });
  const body = await (await call(followups, { headers: bearer })).json();
  assert.equal(body.delivered, 1);
  assert.equal(admin.rpcCalls.filter((c) => c.fn === "coey_apply_followups").length, 2);
});

test("JOB-019: with delivery on, claimed coey_nudge pushes are sent to the Court and closed with finish_coey_push; with delivery off nothing is claimed", async () => {
  process.env.KATALIST_OUTBOUND_DELIVERY_ENABLED = "true";
  detailedResult = (tokens) => (tokens.length ? { sent: 1, attempted: 1 } : { sent: 0, attempted: 0, reason: "no_tokens" });
  admin = followupClient({
    claimed: [{ id: "n1", profile_id: H1, title: "A Thing is waiting in your court", body: null, thing_id: "t1" }, { id: "n2", profile_id: H2, title: "2 Things from 2 people", body: null, thing_id: null }],
    tokens: [{ profile_id: H1, token: "tok-h1" }],
  });
  const body = await (await call(followups, { headers: bearer })).json();
  assert.equal(admin.rpcCalls.find((c) => c.fn === "claim_coey_pushes").args.p_limit, 200);
  assert.deepEqual(pushes[0].data, { url: "/", kind: "coey_nudge", thingId: "t1" });
  const finishes = admin.rpcCalls.filter((c) => c.fn === "finish_coey_push").map((c) => c.args);
  assert.deepEqual(finishes, [{ p_id: "n1", p_sent: true, p_reason: null }, { p_id: "n2", p_sent: false, p_reason: "no_tokens" }]);
  assert.equal(body.pushed, 1);
  assert.equal(body.pushFailed, 1);

  delete process.env.KATALIST_OUTBOUND_DELIVERY_ENABLED;
  admin = followupClient({ claimed: [{ id: "n1", profile_id: H1, title: "x", body: null, thing_id: null }] });
  await call(followups, { headers: bearer });
  assert.ok(!admin.rpcCalls.some((c) => c.fn === "claim_coey_pushes"));
});

test("JOB-019: a sender that throws closes the push with reason send_error so it can be retried", async () => {
  process.env.KATALIST_OUTBOUND_DELIVERY_ENABLED = "true";
  detailedResult = () => { throw new Error("fcm down"); };
  admin = followupClient({ claimed: [{ id: "n1", profile_id: H1, title: "x", body: null, thing_id: null }], tokens: [{ profile_id: H1, token: "t" }] });
  await call(followups, { headers: bearer });
  assert.deepEqual(admin.rpcCalls.find((c) => c.fn === "finish_coey_push").args, { p_id: "n1", p_sent: false, p_reason: "send_error" });
});

test("JOB-020: a tick returns the seven counts and logs counts only, never names, titles or tokens", async () => {
  process.env.KATALIST_OUTBOUND_DELIVERY_ENABLED = "true";
  planned = { due: [due("a", H1, 1)], deferredUntil: [{ thingId: "z", at: 5 }] };
  admin = followupClient({ pages: [[row("a", H1)]], claimed: [{ id: "n1", profile_id: H1, title: "Secret title Ravi", body: null, thing_id: "a" }], tokens: [{ profile_id: H1, token: "device-token-xyz" }] });
  const logged = [];
  const info = mock.method(console, "info", (line) => logged.push(String(line)));
  const body = await (await call(followups, { headers: bearer })).json();
  info.mock.restore();
  assert.deepEqual(Object.keys(body).sort(), ["carried", "deferredByBudget", "deferredByWindow", "delivered", "planned", "pushFailed", "pushed"]);
  assert.equal(body.deferredByWindow, 1);
  const line = logged.find((l) => l.includes("coey_followups_tick"));
  assert.ok(line);
  assert.doesNotMatch(line, /Secret title|Ravi|device-token|aaaaaaaa/);
});

test("BRIEF-004: the single daily-maintenance run falls outside the default 21:00–08:00 quiet window for users in America/New_York and Asia/Kolkata", async () => {
  const { isQuietHour } = await import("../../src/features/nudges/escalation-logic.ts");
  const { crons } = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8"));
  const [minute, hour] = crons.find((c) => c.path === "/api/jobs/daily-maintenance").schedule.split(" ").map(Number);
  for (const day of ["2026-01-15", "2026-07-15"]) {
    const instant = new Date(`${day}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00Z`);
    for (const timeZone of ["America/New_York", "Asia/Kolkata"]) {
      const local = Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(instant));
      assert.equal(isQuietHour(local, 21, 8), false, `${timeZone} is in quiet hours (${local}:${minute}) when the brief runs on ${day}`);
    }
  }
});
