// Pin a zone with daylight saving before any Date is built (US DST 2026:
// starts Sun 8 Mar, ends Sun 1 Nov). Node re-reads TZ when it is assigned.
process.env.TZ = "America/New_York";

import assert from "node:assert/strict";
import test from "node:test";

/**
 * Catalogue 02 (Court and Things), web due labels and due filters:
 * DUE-006 (a date-only due is "today" until the local day ends, then
 * overdue; a timed due is overdue once its moment passes) and DUE-008
 * (day labels stay right across a DST change). Exercises the real
 * formatCourtDue / filterCourtThings that the Court cards and Thing detail
 * use, with date-only dues stored the way the detail stores them
 * (calendarDate → local midnight → ISO).
 */
const { formatCourtDue, filterCourtThings, DEFAULT_COURT_FILTERS } = await import("@/features/court/court-view-model");
const { calendarDate } = await import("@/components/ui/date-time-value");

const person = (id) => ({ id, name: id, initials: id.slice(0, 2).toUpperCase() });
function thing(id, dueAt, dueHasTime) {
  return {
    id, title: id, creator: person("me"), owner: person("me"), assignee: person("me"),
    acknowledgement: "caught", workStatus: "under_progress", ownerImportance: "next", personalPace: "next",
    dueAt, dueHasTime, context: "work", listId: null, listName: null, cancelledAt: null, sortedAt: null,
    caughtAt: null, updatedAt: "2026-12-01T00:00:00.000Z",
  };
}
const dateOnly = (ymd) => calendarDate(ymd).toISOString();
const local = (y, m, d, hh = 0, mm = 0) => new Date(y, m - 1, d, hh, mm);
const ids = (list) => list.map((t) => t.id);
const due = (filter, things, now) => ids(filterCourtThings(things, { ...DEFAULT_COURT_FILTERS, due: filter }, "", now));

test("DUE-008: the test zone really has DST (guard)", () => {
  assert.notEqual(local(2026, 1, 15).getTimezoneOffset(), local(2026, 7, 15).getTimezoneOffset());
});

/* DUE-006 */

test("DUE-006: a date-only due today is labelled \"Today\" all day, with no time", () => {
  const t = thing("d", dateOnly("2026-12-07"), false);
  for (const now of [local(2026, 12, 7, 0, 5), local(2026, 12, 7, 15, 0), local(2026, 12, 7, 23, 59)]) {
    assert.equal(formatCourtDue(t, now).label, "Today", now.toString());
  }
});

test("DUE-006: a date-only due today is not overdue later that day, and is due today", () => {
  const things = [thing("d", dateOnly("2026-12-07"), false)];
  const lateToday = local(2026, 12, 7, 23, 30);
  assert.deepEqual(due("overdue", things, lateToday), [], "not overdue before the day ends");
  assert.deepEqual(due("today", things, lateToday), ["d"]);
});

test("DUE-006: a date-only due becomes overdue once the local day has ended", () => {
  const things = [thing("d", dateOnly("2026-12-07"), false)];
  const nextMorning = local(2026, 12, 8, 0, 1);
  assert.deepEqual(due("overdue", things, nextMorning), ["d"]);
  assert.deepEqual(due("today", things, nextMorning), []);
  assert.equal(formatCourtDue(things[0], nextMorning).label, "Yesterday");
});

test("DUE-006: a timed due is overdue as soon as its moment passes, even the same day", () => {
  const t = thing("t", local(2026, 12, 7, 10, 0).toISOString(), true);
  assert.deepEqual(due("overdue", [t], local(2026, 12, 7, 9, 59)), [], "not yet");
  assert.deepEqual(due("overdue", [t], local(2026, 12, 7, 10, 1)), ["t"], "just passed");
  assert.equal(formatCourtDue(t, local(2026, 12, 7, 9, 0)).label, "Today, 10:00 AM");
});

test("DUE-006: an older date-only due is overdue and shown by date", () => {
  const t = thing("old", dateOnly("2026-12-01"), false);
  const now = local(2026, 12, 7, 12, 0);
  assert.deepEqual(due("overdue", [t], now), ["old"]);
  assert.deepEqual(formatCourtDue(t, now), { label: "Dec 1", urgent: true });
});

test("DUE-006: a future date-only due is neither overdue nor urgent", () => {
  const t = thing("later", dateOnly("2026-12-20"), false);
  const now = local(2026, 12, 7, 12, 0);
  assert.deepEqual(due("overdue", [t], now), []);
  assert.deepEqual(formatCourtDue(t, now), { label: "Dec 20", urgent: false });
});

/* DUE-008 */

test("DUE-008: Tomorrow is right on the evening before DST starts (the night is 23 h long)", () => {
  const t = thing("d", dateOnly("2026-03-08"), false);
  assert.equal(formatCourtDue(t, local(2026, 3, 7, 23, 30)).label, "Tomorrow");
});

test("DUE-008: Yesterday is right just after midnight following the short DST-start day", () => {
  // now − 24 h would land on 7 Mar here, so a ±24 h rule calls 8 Mar a plain date.
  const t = thing("d", dateOnly("2026-03-08"), false);
  assert.equal(formatCourtDue(t, local(2026, 3, 9, 0, 30)).label, "Yesterday");
});

test("DUE-008: Tomorrow is right just after midnight on the long DST-end day", () => {
  // now + 24 h would still be 1 Nov here (the day is 25 h long).
  const t = thing("d", dateOnly("2026-11-02"), false);
  assert.equal(formatCourtDue(t, local(2026, 11, 1, 0, 30)).label, "Tomorrow");
});

test("DUE-008: Today holds for a date-only due on both DST change days", () => {
  assert.equal(formatCourtDue(thing("s", dateOnly("2026-03-08"), false), local(2026, 3, 8, 23, 30)).label, "Today");
  assert.equal(formatCourtDue(thing("e", dateOnly("2026-11-01"), false), local(2026, 11, 1, 23, 30)).label, "Today");
});

test("DUE-008: the today and overdue filters agree with the labels across DST changes", () => {
  const start = [thing("s", dateOnly("2026-03-08"), false)];
  assert.deepEqual(due("today", start, local(2026, 3, 8, 23, 30)), ["s"]);
  assert.deepEqual(due("overdue", start, local(2026, 3, 8, 23, 30)), []);
  assert.deepEqual(due("overdue", start, local(2026, 3, 9, 0, 30)), ["s"]);
  const end = [thing("e", dateOnly("2026-11-01"), false)];
  assert.deepEqual(due("today", end, local(2026, 11, 1, 23, 30)), ["e"]);
  assert.deepEqual(due("overdue", end, local(2026, 11, 1, 23, 30)), []);
});
