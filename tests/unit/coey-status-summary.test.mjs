import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { summarizeThingStatus } from "../../src/features/things/coey-status-summary.ts";
import { CoeyStatusComment } from "../../src/features/things/components/CoeyStatusComment.tsx";

const at = "2026-10-21T10:00:00Z";
const later = "2026-10-21T11:00:00Z";
const person = { id: "nithesh", name: "Nithesh", initials: "N" };
const thing = {
  id: "thing-1",
  title: "Get all the docs required",
  creator: person,
  owner: person,
  assignee: person,
  acknowledgement: "caught",
  workStatus: "under_progress",
  ownerImportance: "next",
  personalPace: "next",
  dueAt: null,
  dueHasTime: false,
  context: "work",
  listId: null,
  listName: null,
  cancelledAt: null,
  sortedAt: null,
  caughtAt: at,
  updatedAt: at,
  detailLevel: "detail",
  files: [],
};

test("the default summary reflects current status and offers an explicitly labeled document suggestion", () => {
  const summary = summarizeThingStatus(thing);
  assert.match(summary.current, /In progress with Nithesh · Next/);
  assert.equal(summary.next, "Suggested next: attach the required documents.");
  assert.equal(summary.updatedAt, at);
  assert.equal(thing.files.length, 0);
});

test("uploads update the suggestion without claiming all documents are complete", () => {
  const summary = summarizeThingStatus(
    { ...thing, files: [{ id: "file-1", name: "spec.pdf", type: "pdf" }], updatedAt: later },
    [],
    [{ event: "file_added", at: later }],
  );
  assert.match(summary.current, /A file was added/);
  assert.match(summary.current, /1 file attached/);
  assert.equal(summary.next, "Suggested next: confirm all required documents are included.");
  assert.doesNotMatch(summary.current, /Nithesh added/);
});

test("unknown or failed file reads never become a claim that there are no files", () => {
  for (const patch of [
    { attachmentsUnavailable: true },
    { overviewStatsUnavailable: true },
    { detailLevel: "overview", attachmentCount: undefined },
  ]) {
    assert.doesNotMatch(summarizeThingStatus({ ...thing, ...patch }).next, /attach the required/);
  }
});

test("terminal states win over old comments and stale work suggestions", () => {
  const comments = [{ author: "Sudheer", body: "Next: attach the documents", at: later }];
  assert.match(
    summarizeThingStatus({ ...thing, workStatus: "sorted" }, comments).next,
    /No further action/,
  );
  assert.match(
    summarizeThingStatus({ ...thing, workStatus: "cancelled" }, comments).next,
    /No next action/,
  );
});

test("waiting handoffs, blockers, snoozes and returned work get state-specific next steps", () => {
  assert.match(
    summarizeThingStatus({ ...thing, acknowledgement: "waiting_for_catch" }).next,
    /Nithesh needs to accept/,
  );
  const scheduled = (state) => ({
    ...thing,
    coey: { schedule: { state, blockedOn: { note: "Waiting for approval" } } },
  });
  assert.match(summarizeThingStatus(scheduled("blocked")).current, /Waiting for approval/);
  assert.match(summarizeThingStatus(scheduled("snoozed")).next, /resume when the snooze ends/);
  assert.match(summarizeThingStatus(scheduled("with_sender")).next, /review the latest handoff/);
});

test("latest confirmed comments take precedence over optimistic sends and input order", () => {
  const summary = summarizeThingStatus(thing, [
    { author: "Nithesh", body: "Next: share the final pack", at: later },
    { author: "Sudheer", body: "Next: old request", at },
    { author: "Someone", body: "Next: unsent request", at: "2026-10-21T12:00:00Z", sending: true },
  ]);
  assert.match(summary.current, /Nithesh commented/);
  assert.equal(summary.next, "Nithesh requested: share the final pack");
  assert.equal(summary.updatedAt, later);
});

test("ordinary discussion is not invented into a commitment; old history is not labeled the latest event", () => {
  const summary = summarizeThingStatus(thing, [
    { author: "Sudheer", body: "Looks interesting", at: later },
  ]);
  assert.match(summary.next, /Suggested next: review Sudheer/);
  const newer = summarizeThingStatus(
    { ...thing, updatedAt: later },
    [],
    [{ event: "file_removed", at }],
  );
  assert.doesNotMatch(newer.current, /file was removed/);
  assert.equal(
    summarizeThingStatus({ ...thing, title: "Review the proposal" }).next,
    "Next step isn’t recorded yet. Add it in a comment.",
  );
});

test("the pinned Coey card shows Coey's avatar and the two status rows, with no assistant chrome", () => {
  const html = renderToStaticMarkup(
    createElement(CoeyStatusComment, { summary: summarizeThingStatus(thing) }),
  );
  assert.match(html, /Coey status summary/);
  assert.match(html, /coey-catchup/);
  // Quip, current state, next step.
  assert.equal((html.match(/<p class=/g) || []).length, 3);
  assert.doesNotMatch(html, /sparkles|Live status|just now/);
});

test("the pinned Coey card shows no time when the summary has none", () => {
  const html = renderToStaticMarkup(
    createElement(CoeyStatusComment, { summary: { current: "A.", next: "B." } }),
  );
  assert.doesNotMatch(html, /<time/);
});

test("recorded description steps and comment attachments are reflected without reading file contents", () => {
  assert.equal(
    summarizeThingStatus({
      ...thing,
      description: "- [ ] Request signed forms\n- [ ] Archive them",
    }).next,
    "Next: Request signed forms",
  );
  assert.equal(
    summarizeThingStatus({ ...thing, description: "Next: review the pack" }).next,
    "Next: review the pack",
  );
  const summary = summarizeThingStatus(thing, [
    { author: "Sudheer", body: "", at: later, attachments: [{}] },
  ]);
  assert.match(summary.current, /Sudheer shared a file/);
  assert.equal(summary.next, "Suggested next: confirm all required documents are included.");
  assert.match(
    summarizeThingStatus({ ...thing, dueAt: "2026-10-25T12:00:00Z" }).current,
    /Due Oct 25/,
  );
});

test("Coey's quip follows the Thing's situation and stays stable for the same Thing", () => {
  const now = Date.parse("2026-10-25T10:00:00Z");
  const quip = (patch) => summarizeThingStatus({ ...thing, ...patch }, [], [], now).quip;
  assert.match(quip({ workStatus: "sorted" }), /bow|dusted/);
  assert.match(quip({ acknowledgement: "waiting_for_catch" }), /catch|mid-air/i);
  assert.match(quip({ dueAt: "2026-10-24T10:00:00Z" }), /Past due|late/);
  assert.match(quip({ dueAt: "2026-10-25T18:00:00Z" }), /Due soon|Deadline/);
  assert.equal(quip({}), quip({}));
  // The factual lines never carry the joke.
  const summary = summarizeThingStatus({ ...thing, workStatus: "sorted" }, [], [], now);
  assert.equal(summary.current, "This Thing is sorted.");
});

test("the card's intensity follows urgency, and a sorted Thing gets a short success line", () => {
  const now = Date.parse("2026-10-25T10:00:00Z");
  const overdue = summarizeThingStatus({ ...thing, dueAt: "2026-10-25T08:00:00Z", dueHasTime: true }, [], [], now);
  assert.equal(overdue.mood, "overdue");
  assert.equal(overdue.badge, "Past its date · 2h");
  assert.equal(summarizeThingStatus({ ...thing, dueAt: "2026-10-25T13:00:00Z" }, [], [], now).badge, "Due in 3h");
  const overdueHtml = renderToStaticMarkup(createElement(CoeyStatusComment, { summary: overdue }));
  assert.match(overdueHtml, /data-mood="overdue"/);
  assert.match(overdueHtml, /bg-rose-500/);
  assert.match(overdueHtml, /animate-ping/);

  const sorted = summarizeThingStatus({ ...thing, workStatus: "sorted" }, [], [], now);
  const sortedHtml = renderToStaticMarkup(createElement(CoeyStatusComment, { summary: sorted }));
  assert.match(sortedHtml, /emerald/);
  assert.match(sortedHtml, new RegExp(sorted.quip.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.doesNotMatch(sortedHtml, /This Thing is sorted|No further action/);
});

test("a date-only due is not overdue during its own day (review 7 Dec 2026, D5)", () => {
  const now = Date.parse("2026-10-25T10:00:00Z");
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const today = summarizeThingStatus({ ...thing, dueAt: dayStart.toISOString(), dueHasTime: false }, [], [], now);
  assert.notEqual(today.mood, "overdue");
  const yesterday = summarizeThingStatus({ ...thing, dueAt: new Date(dayStart.getTime() - 86_400_000).toISOString(), dueHasTime: false }, [], [], now);
  assert.equal(yesterday.mood, "overdue");
});
