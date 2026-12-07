// Catalogue 07 §10 (PERF-003, PERF-004): Court view-model cost with 500 Things.
// Budgets are generous on purpose (shared CI machines vary); they catch an accidental O(n²) or a
// per-item Date/locale allocation storm, not small regressions. Median of 20 runs after a warm-up.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_COURT_FILTERS, applyCourtView, filterCourtThings, sortCourtThings } from "@/features/court/court-view-model";

const people = ["Priya Sharma", "Arjun Rao", "సాయి కృష్ణ", "Neha Gupta", "Rahul Verma"].map((name, i) => ({
  id: `p${i}`,
  name,
  initials: name.slice(0, 2),
}));
const lanes = ["now", "next", "later"];

function makeThings(n) {
  const base = Date.UTC(2026, 11, 1);
  return Array.from({ length: n }, (_, i) => ({
    id: `t${i}`,
    referenceNumber: 1000 + i,
    title: `Thing ${i} — follow up with ${people[i % people.length].name} on the launch checklist`,
    creator: people[i % 5],
    owner: people[(i + 1) % 5],
    assignee: people[(i + 2) % 5],
    acknowledgement: i % 3 === 0 ? "waiting_for_catch" : "caught",
    workStatus: i % 4 === 0 ? "under_progress" : "not_started",
    ownerImportance: lanes[i % 3],
    personalPace: lanes[(i + 1) % 3],
    dueAt: i % 5 === 0 ? null : new Date(base + i * 3_600_000).toISOString(),
    dueHasTime: i % 2 === 0,
    context: "work",
    listId: `l${i % 12}`,
    listName: `List ${i % 12}`,
    starred: false,
    cancelledAt: null,
    sortedAt: null,
    caughtAt: null,
    updatedAt: new Date(base - i * 60_000).toISOString(),
  }));
}

function median(fn, runs = 20) {
  fn();
  const times = [];
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    fn();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return times[Math.floor(times.length / 2)];
}

const things = makeThings(500);
const split = { now: things.slice(0, 150), next: things.slice(150, 300), later: things.slice(300, 420), theirs: things.slice(420) };
const now = new Date(Date.UTC(2026, 11, 7, 6));

test("XC-PERF-003: applyCourtView over 500 Things (search, due filter, sort, lane split) runs in under 50 ms", () => {
  const filters = { ...DEFAULT_COURT_FILTERS, due: "this_week" };
  const ms = median(() => applyCourtView(split, filters, "launch", "due", now));
  const view = applyCourtView(split, DEFAULT_COURT_FILTERS, "", "importance", now);
  assert.equal(view.counts.now + view.counts.next + view.counts.later + view.counts.theirs, 500, "nothing is lost with no filters");
  assert.ok(ms < 50, `median ${ms.toFixed(1)} ms`);
});

test("XC-PERF-004: filterCourtThings with a search term and sortCourtThings by due each stay under 20 ms for 500 Things", () => {
  const filterMs = median(() => filterCourtThings(things, DEFAULT_COURT_FILTERS, "Priya", now));
  const sortMs = median(() => sortCourtThings(things, "due"));
  assert.ok(filterMs < 20, `filter median ${filterMs.toFixed(1)} ms`);
  assert.ok(sortMs < 20, `sort median ${sortMs.toFixed(1)} ms`);
});

test("XC-PERF-004: search over 500 Things finds Telugu names and KT reference numbers", () => {
  assert.equal(filterCourtThings(things, DEFAULT_COURT_FILTERS, "సాయి", now).length, 300, "every Thing that names సాయి కృష్ణ as owner, assignee or in the title");
  assert.deepEqual(filterCourtThings(things, DEFAULT_COURT_FILTERS, "KT-1042", now).map((t) => t.id), ["t42"]);
});
