// Catalogue 07 §8 (TIME): dates, time zones, DST and midnight boundaries on web.
// Each test sets process.env.TZ before it computes anything; Node re-reads TZ when it changes,
// so the same process can act as a viewer in Kolkata and in New York.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { DEFAULT_COURT_FILTERS, filterCourtThings, formatCourtDue } from "@/features/court/court-view-model";
import { snoozeUntilFor } from "@/features/things/personal-snooze";

const originalTz = process.env.TZ;
afterEach(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

const person = (id, name) => ({ id, name, initials: name.slice(0, 2).toUpperCase() });
const thing = (overrides = {}) => ({
  id: "t1",
  title: "Pay rent",
  creator: person("c", "Priya"),
  owner: person("o", "Priya"),
  assignee: person("a", "Arjun"),
  acknowledgement: "caught",
  workStatus: "not_started",
  ownerImportance: "next",
  personalPace: "next",
  dueAt: null,
  dueHasTime: false,
  context: "work",
  listId: null,
  listName: null,
  starred: false,
  cancelledAt: null,
  sortedAt: null,
  caughtAt: null,
  updatedAt: "2026-12-01T00:00:00.000Z",
  ...overrides,
});

test("XC-TIME-002: a date-only due set in IST for 10 Dec reads as Dec 10 for an assignee in New York", () => {
  // Start of 10 Dec in Asia/Kolkata, the way mobile and SQL store a date-only due.
  const due = thing({ dueAt: "2026-12-09T18:30:00.000Z", dueHasTime: false });
  process.env.TZ = "Asia/Kolkata";
  const now = new Date("2026-12-01T06:00:00.000Z");
  assert.equal(formatCourtDue(due, now).label, "Dec 10", "control: the owner in IST sees Dec 10");
  process.env.TZ = "America/New_York";
  assert.equal(formatCourtDue(due, now).label, "Dec 10", "a date-only due must show the same calendar date to everyone");
});

test("XC-TIME-002: on 10 Dec in New York the IST date-only due is 'Today', not 'Tomorrow' or 'Yesterday'", () => {
  process.env.TZ = "America/New_York";
  const due = thing({ dueAt: "2026-12-09T18:30:00.000Z", dueHasTime: false });
  const noonInNewYork = new Date("2026-12-10T17:00:00.000Z");
  assert.equal(formatCourtDue(due, noonInNewYork).label, "Today");
});

test("XC-TIME-005: Snooze '1 hour' wakes exactly 60 minutes later across the US fall-back change", () => {
  process.env.TZ = "America/New_York";
  // 1 Nov 2026 01:30 EDT (05:30Z), half an hour before clocks go back.
  const from = new Date("2026-11-01T05:30:00.000Z");
  const until = snoozeUntilFor("1h", from);
  assert.equal((until.getTime() - from.getTime()) / 60_000, 60);
});

test("XC-TIME-005: Snooze '1 hour' is 60 minutes on an ordinary day (control)", () => {
  process.env.TZ = "Asia/Kolkata";
  const from = new Date("2026-12-07T10:15:00.000Z");
  assert.equal((snoozeUntilFor("1h", from).getTime() - from.getTime()) / 60_000, 60);
});

test("XC-TIME-006: Snooze '6 hours' is 360 minutes across the spring-forward and fall-back changes", () => {
  process.env.TZ = "America/New_York";
  const spring = new Date("2026-03-08T05:00:00.000Z"); // 8 Mar 00:00 EST
  const fall = new Date("2026-11-01T04:00:00.000Z"); // 1 Nov 00:00 EDT
  assert.equal((snoozeUntilFor("6h", spring).getTime() - spring.getTime()) / 60_000, 360, "spring forward");
  assert.equal((snoozeUntilFor("6h", fall).getTime() - fall.getTime()) / 60_000, 360, "fall back");
});

test("XC-TIME-007: Snooze 'Next day' is 09:00 local on the next calendar date at 23:59, at 00:01 and on a DST day", () => {
  process.env.TZ = "America/New_York";
  const cases = [
    ["2026-12-08T04:59:00.000Z", 8], // 7 Dec 23:59 local -> 8 Dec 09:00
    ["2026-12-07T05:01:00.000Z", 8], // 7 Dec 00:01 local -> 8 Dec 09:00
    ["2026-10-31T16:00:00.000Z", 1], // 31 Oct 12:00 EDT -> 1 Nov 09:00 EST (DST day)
  ];
  for (const [iso, expectedDate] of cases) {
    const until = snoozeUntilFor("next_day", new Date(iso));
    assert.equal(until.getHours(), 9, `${iso}: wakes at 09:00 local`);
    assert.equal(until.getMinutes(), 0);
    assert.equal(until.getDate(), expectedDate, `${iso}: wakes on the next calendar date`);
  }
});

test("XC-TIME-008: a date-only due for today is 'Today' at 23:59:59 and 'Yesterday' at 00:00 local", () => {
  process.env.TZ = "Asia/Kolkata";
  // Start of 7 Dec IST.
  const due = thing({ dueAt: "2026-12-06T18:30:00.000Z", dueHasTime: false });
  const lastSecond = new Date("2026-12-07T18:29:59.000Z"); // 7 Dec 23:59:59 IST
  const midnight = new Date("2026-12-07T18:30:00.000Z"); // 8 Dec 00:00 IST
  assert.deepEqual(formatCourtDue(due, lastSecond), { label: "Today", urgent: true });
  assert.equal(formatCourtDue(due, midnight).label, "Yesterday");
});

test("XC-TIME-008: the 'Due today' and 'Overdue' filters switch at local midnight for a date-only due", () => {
  process.env.TZ = "Asia/Kolkata";
  const due = thing({ dueAt: "2026-12-06T18:30:00.000Z", dueHasTime: false });
  const today = { ...DEFAULT_COURT_FILTERS, due: "today" };
  const overdue = { ...DEFAULT_COURT_FILTERS, due: "overdue" };
  const lastSecond = new Date("2026-12-07T18:29:59.000Z");
  const midnight = new Date("2026-12-07T18:30:00.000Z");
  assert.equal(filterCourtThings([due], today, "", lastSecond).length, 1, "due today until 23:59:59");
  assert.equal(filterCourtThings([due], overdue, "", lastSecond).length, 0, "not overdue during its own day");
  assert.equal(filterCourtThings([due], today, "", midnight).length, 0, "no longer today at 00:00");
  assert.equal(filterCourtThings([due], overdue, "", midnight).length, 1, "overdue from 00:00 the next day");
});

test("XC-TIME-008: a timed due is overdue one minute after its time on the same day", () => {
  process.env.TZ = "Asia/Kolkata";
  const due = thing({ dueAt: "2026-12-07T09:30:00.000Z", dueHasTime: true }); // 15:00 IST
  const overdue = { ...DEFAULT_COURT_FILTERS, due: "overdue" };
  assert.equal(filterCourtThings([due], overdue, "", new Date("2026-12-07T09:29:00.000Z")).length, 0);
  assert.equal(filterCourtThings([due], overdue, "", new Date("2026-12-07T09:31:00.000Z")).length, 1);
  assert.match(formatCourtDue(due, new Date("2026-12-07T05:00:00.000Z")).label, /^Today, 3:00\sPM$/);
});
