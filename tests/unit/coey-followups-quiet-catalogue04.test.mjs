// Catalogue 04 · QUIET-007 (web-unit layer). /api/jobs/coey-followups runs
// with the real planner (planFollowUps) and the real scheduleFromRow, against
// a fake service-role client. Two holders have an all-day working window and
// an overdue follow-up; one of them is inside their notification_prefs quiet
// window right now. The documented rule is that Coey's automatic follow-ups
// pause during quiet hours, so only the other holder's batch may be
// delivered. The SQL side (coey_apply_followups) is covered in
// tests/unit/backend/escalation-catalogue04.test.mjs.
import assert from "node:assert/strict";
import { test, mock, after } from "node:test";
import { fakeSupabase } from "../support/fake-supabase-client.mjs";

let admin = fakeSupabase();
mock.module("@tanstack/react-router", { namedExports: { createFileRoute: () => (config) => config } });
mock.module("@/integrations/supabase/client.server", {
  namedExports: { supabaseAdmin: new Proxy({}, { get: (_, key) => admin[key] }) },
});
// schedules.ts also exports a browser read helper; the browser client is never used here.
mock.module("@/integrations/supabase/client", { namedExports: { supabase: { rpc: async () => ({ data: null, error: { message: "not in this test" } }) } } });

const { Route: followups } = await import("../../src/routes/api/jobs/coey-followups.ts");

const saved = { jobs: process.env.KATALIST_BACKGROUND_JOBS_ENABLED, secret: process.env.CRON_SECRET, sched: process.env.COEY_SCHEDULER_SECRET, maint: process.env.KATALIST_MAINTENANCE };
after(() => {
  for (const [k, v] of [["KATALIST_BACKGROUND_JOBS_ENABLED", saved.jobs], ["CRON_SECRET", saved.secret], ["COEY_SCHEDULER_SECRET", saved.sched], ["KATALIST_MAINTENANCE", saved.maint]]) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});
const SECRET = "cron-secret-for-tests-0123456789";

const QUIET = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const AWAKE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SENDER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const scheduleRow = (thing, holder) => ({
  thing_id: thing, text_raw: thing, kind: "task", mode: "work", sender_profile_id: SENDER, holder_profile_id: holder, tracked_profile_id: null,
  state: "caught", inbox_reason: null, private_wait: false, group_id: null, chain: [], pace: "urgent", pace_resolution: null,
  action_time: null, event_time: null, activity_type: null, recurrence: null, promise_at: null, snooze_until: null, blocked_on: null,
  last_activity_at: "2026-01-01T00:00:00Z", last_nudge_at: null, nudge_count_cycle: 0, breakthrough_used: false,
  created_at: "2026-01-01T00:00:00Z", revision: 1,
});
const allDay = (id) => ({ profile_id: id, work_days: [0, 1, 2, 3, 4, 5, 6], work_start: 0, work_end: 1440, off_saturdays: [], holidays: [], festivals: [], leave: [], home_start: 0, home_end: 1440, revision: 1 });

test("QUIET-007 (web): the coey-followups tick holds a due follow-up for a holder inside their quiet hours, even inside working time", async () => {
  process.env.KATALIST_BACKGROUND_JOBS_ENABLED = "true";
  delete process.env.KATALIST_MAINTENANCE;
  delete process.env.COEY_SCHEDULER_SECRET;
  process.env.CRON_SECRET = SECRET;
  const utcHour = new Date().getUTCHours();
  admin = fakeSupabase({
    tables: {
      thing_schedules: () => ({ data: [scheduleRow("t-quiet", QUIET), scheduleRow("t-awake", AWAKE)] }),
      profiles: () => ({ data: [{ id: QUIET, timezone: "UTC" }, { id: AWAKE, timezone: "UTC" }] }),
      profile_calendars: () => ({ data: [allDay(QUIET), allDay(AWAKE)] }),
      // QUIET is inside a two-hour quiet window that covers the current UTC hour; AWAKE has no quiet hours.
      notification_prefs: () => ({ data: [{ profile_id: QUIET, quiet_start: utcHour, quiet_end: (utcHour + 2) % 24 }, { profile_id: AWAKE, quiet_start: 0, quiet_end: 0 }] }),
      device_tokens: () => ({ data: [] }),
    },
    rpc: {
      coey_apply_followups: (args) => ({ data: { delivered: args.p_items.length, deferred: false, notification_id: `n-${args.p_holder}` } }),
      claim_coey_pushes: () => ({ data: [] }),
      finish_coey_push: () => ({ data: null }),
    },
  });
  const response = await followups.server.handlers.POST({ request: new Request("https://example.test/api/jobs/coey-followups", { method: "POST", headers: { authorization: `Bearer ${SECRET}` } }) });
  assert.equal(response.status, 200);
  const applied = admin.rpcCalls.filter((c) => c.fn === "coey_apply_followups").map((c) => c.args.p_holder);
  assert.ok(applied.includes(AWAKE), `control: the holder outside quiet hours got a follow-up (applied: ${JSON.stringify(applied)})`);
  assert.ok(!applied.includes(QUIET), "Coey delivered an automatic follow-up during the holder's quiet hours");
});
