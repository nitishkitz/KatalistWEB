// A zone with daylight saving, set before any Date is built.
process.env.TZ = "America/New_York";

import assert from "node:assert/strict";
import { test } from "node:test";

/**
 * Catalogue 02 (Court and Things), web rows SNOOZE-002 (snooze preset
 * times, month end and DST), COURT-023 (Search Court, KT-number match),
 * COURT-026 (Overdue filter) and COURT-029 (person filter, model half).
 * Pure functions only; runs in America/New_York so DST really happens
 * (US 2027: starts 14 Mar, ends 7 Nov).
 */

const { snoozeUntilFor } = await import("@/features/things/personal-snooze");
const { filterCourtThings, DEFAULT_COURT_FILTERS } = await import("@/features/court/court-view-model");

const HOUR = 60 * 60 * 1000;
const local = (y, m, d, hh = 0, mm = 0) => new Date(y, m - 1, d, hh, mm, 0, 0);
const parts = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes()];

test("SNOOZE-002: the test zone really has DST (guard)", () => {
  assert.notEqual(local(2027, 1, 15).getTimezoneOffset(), local(2027, 7, 15).getTimezoneOffset());
});

test("SNOOZE-002: 1 hour adds one hour on an ordinary day", () => {
  const from = local(2027, 6, 10, 14, 20);
  assert.equal(snoozeUntilFor("1h", from).getTime() - from.getTime(), HOUR);
});

test("SNOOZE-002: 6 hours adds six hours on an ordinary day", () => {
  const from = local(2027, 6, 10, 14, 20);
  assert.equal(snoozeUntilFor("6h", from).getTime() - from.getTime(), 6 * HOUR);
});

test("SNOOZE-002: 6 hours is six real hours across the DST start night", () => {
  const from = local(2027, 3, 13, 23, 0); // 23:00 EST; clocks jump 02:00 -> 03:00
  const until = snoozeUntilFor("6h", from);
  assert.equal((until.getTime() - from.getTime()) / HOUR, 6, `woke at ${until.toString()}`);
});

test("SNOOZE-002: 6 hours is six real hours across the DST end night", () => {
  const from = local(2027, 11, 6, 22, 0); // 22:00 EDT; clocks fall back 02:00 -> 01:00
  const until = snoozeUntilFor("6h", from);
  assert.equal((until.getTime() - from.getTime()) / HOUR, 6, `woke at ${until.toString()}`);
});

test("SNOOZE-002: Next day is 09:00 local on the next calendar day", () => {
  assert.deepEqual(parts(snoozeUntilFor("next_day", local(2027, 6, 10, 14, 20))), [2027, 6, 11, 9, 0]);
});

test("SNOOZE-002: Next day rolls over the month end and the year end", () => {
  assert.deepEqual(parts(snoozeUntilFor("next_day", local(2027, 1, 31, 22, 0))), [2027, 2, 1, 9, 0]);
  assert.deepEqual(parts(snoozeUntilFor("next_day", local(2027, 2, 28, 8, 0))), [2027, 3, 1, 9, 0]);
  assert.deepEqual(parts(snoozeUntilFor("next_day", local(2027, 12, 31, 23, 30))), [2028, 1, 1, 9, 0]);
});

test("SNOOZE-002: Next day is 09:00 local across both DST changes", () => {
  assert.deepEqual(parts(snoozeUntilFor("next_day", local(2027, 3, 13, 20, 0))), [2027, 3, 14, 9, 0]);
  assert.deepEqual(parts(snoozeUntilFor("next_day", local(2027, 3, 14, 0, 30))), [2027, 3, 15, 9, 0]);
  assert.deepEqual(parts(snoozeUntilFor("next_day", local(2027, 11, 6, 21, 0))), [2027, 11, 7, 9, 0]);
});

test("SNOOZE-002: snoozeUntilFor does not change the date it is given", () => {
  const from = local(2027, 6, 10, 14, 20);
  const copy = from.getTime();
  snoozeUntilFor("next_day", from);
  assert.equal(from.getTime(), copy);
});

// ─── Court view model ────────────────────────────────────────────────────

function person(id, name) {
  return { id, name, initials: name.slice(0, 2).toUpperCase(), avatarUrl: null };
}

function makeThing(id, title, overrides = {}) {
  return {
    id,
    title,
    referenceNumber: null,
    owner: person("p-olivia", "Olivia Owner"),
    creator: person("p-olivia", "Olivia Owner"),
    assignee: person("p-maya", "Maya Me"),
    acknowledgement: "caught",
    workStatus: "under_progress",
    ownerImportance: "now",
    personalPace: "now",
    dueAt: null,
    dueHasTime: false,
    listName: null,
    ...overrides,
  };
}

const ids = (things) => things.map((t) => t.id);
const search = (things, query) => ids(filterCourtThings(things, DEFAULT_COURT_FILTERS, query));

const searchable = [
  makeThing("t-kt", "Renew the lease", { referenceNumber: 218 }),
  makeThing("t-title", "Quarterly GST filing"),
  makeThing("t-owner", "Plan the offsite", { owner: person("p-ravi", "Ravi Kumar") }),
  makeThing("t-assignee", "Fix the printer", { assignee: person("p-anita", "Anita Rao") }),
  makeThing("t-list", "Call the caterer", { listName: "Annual Day" }),
];

test("COURT-023: Search Court matches the KT number, case-insensitively", () => {
  assert.deepEqual(search(searchable, "KT-218"), ["t-kt"]);
  assert.deepEqual(search(searchable, "kt-218"), ["t-kt"]);
  assert.deepEqual(search(searchable, "  Kt-218  "), ["t-kt"], "surrounding spaces are ignored");
});

test("COURT-023: Search Court matches title, owner, assignee and List name, case-insensitively", () => {
  assert.deepEqual(search(searchable, "gst"), ["t-title"]);
  assert.deepEqual(search(searchable, "RAVI"), ["t-owner"]);
  assert.deepEqual(search(searchable, "anita"), ["t-assignee"]);
  assert.deepEqual(search(searchable, "annual day"), ["t-list"]);
});

test("COURT-023: an empty search keeps every Thing (what Clear search restores)", () => {
  assert.deepEqual(search(searchable, ""), ids(searchable));
  assert.deepEqual(search(searchable, "   "), ids(searchable));
});

test("COURT-026: a date-only due today is not overdue until the day ends; a past timed due today is", () => {
  const now = local(2027, 6, 10, 15, 0);
  const things = [
    makeThing("date-only-today", "A", { dueAt: local(2027, 6, 10, 0, 0).toISOString(), dueHasTime: false }),
    makeThing("timed-past-today", "B", { dueAt: local(2027, 6, 10, 9, 0).toISOString(), dueHasTime: true }),
    makeThing("date-only-yesterday", "C", { dueAt: local(2027, 6, 9, 0, 0).toISOString(), dueHasTime: false }),
    makeThing("timed-later-today", "D", { dueAt: local(2027, 6, 10, 18, 0).toISOString(), dueHasTime: true }),
  ];
  const overdue = filterCourtThings(things, { ...DEFAULT_COURT_FILTERS, due: "overdue" }, "", now);
  assert.deepEqual(ids(overdue), ["timed-past-today", "date-only-yesterday"]);
});

test("COURT-029: the person filter keeps Things where that person is assignee, owner or creator", () => {
  const things = [
    makeThing("as-assignee", "A", { assignee: person("p-ravi", "Ravi Kumar") }),
    makeThing("as-owner", "B", { owner: person("p-ravi", "Ravi Kumar") }),
    makeThing("as-creator", "C", { creator: person("p-ravi", "Ravi Kumar") }),
    makeThing("unrelated", "D"),
  ];
  const filtered = filterCourtThings(things, { ...DEFAULT_COURT_FILTERS, personId: "p-ravi" }, "");
  assert.deepEqual(ids(filtered), ["as-assignee", "as-owner", "as-creator"]);
  assert.deepEqual(ids(filterCourtThings(things, DEFAULT_COURT_FILTERS, "")), ids(things), "clearing restores all");
});
