import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

/**
 * Step 3 (7 Dec review): the daily jobs are scheduled again. The Vercel Hobby
 * plan accepts at most one run per day per cron, and each job still answers
 * 503 until KATALIST_BACKGROUND_JOBS_ENABLED=true, so the schedule is inert
 * until the operator turns jobs on. Follow-ups run on the Supabase pg_cron
 * tick instead (20261013220000_coey_scheduler_and_push.sql).
 */

const config = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8"));

test("every cron points at an existing job route", () => {
  assert.ok(config.crons.length >= 2);
  for (const cron of config.crons) {
    const file = new URL(`../../src/routes${cron.path}.ts`, import.meta.url);
    assert.ok(existsSync(file), `${cron.path} has a route file`);
    const source = readFileSync(file, "utf8");
    assert.match(source, /backgroundJobsEnabled\(\)/, `${cron.path} is gated by the background-jobs switch`);
    assert.match(source, /CRON_SECRET/, `${cron.path} checks the cron secret`);
  }
});

test("schedules run at most once a day (Hobby plan limit)", () => {
  for (const cron of config.crons) {
    const [minute, hour, ...rest] = cron.schedule.split(" ");
    assert.match(minute, /^\d+$/, `${cron.path} runs at a fixed minute`);
    assert.match(hour, /^\d+$/, `${cron.path} runs at a fixed hour`);
    assert.deepEqual(rest, ["*", "*", "*"]);
  }
});

test("the five-minute follow-up job is not on Vercel", () => {
  assert.ok(!config.crons.some((cron) => cron.path === "/api/jobs/coey-followups"));
});
