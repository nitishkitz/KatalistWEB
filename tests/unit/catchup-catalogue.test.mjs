import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, afterEach } from "node:test";
import { createElement as h } from "react";
import { act } from "react";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 02 (Court and Things): Catch Up empty copy (CUP-011) and the
 * Morning Digest category tiles (CUP-015). The REAL CatchUpBanner,
 * CatchUpOverlay and CatchUpStack render; only the WebGL genie effect,
 * action runner, doorman and inline Thing detail are stubbed.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

mock.module("@/features/catchup/use-brief-genie", {
  namedExports: { useBriefGenie: () => ({ panelRef: () => {}, capture: () => {} }) },
});
mock.module("@/features/things/run-thing-action", {
  namedExports: { runThingAction: async () => ({ status: "performed" }) },
});
mock.module("@/features/doorman/use-doorman", {
  namedExports: { useDoorman: () => ({ dismiss: { mutateAsync: async () => {} } }), isDoormanEnabled: () => false },
});
mock.module("@/features/things/ThingDetailContent", {
  namedExports: { ThingDetailContent: ({ initialThing }) => h("h1", null, initialThing.title) },
});

const { CatchUpBanner } = await import("@/features/catchup/CatchUpBanner");
const { CatchUpOverlay } = await import("@/features/catchup/CatchUpOverlay");

afterEach(() => cleanup());

const DUES_ON_COURT = /dues stay on Court|Work that is due or past its date stays on your Court/i;

function makeThing(id, overrides = {}) {
  return {
    id,
    title: `Thing ${id}`,
    workStatus: "not_started",
    acknowledgement: "caught",
    personalPace: null,
    ownerImportance: "next",
    assignee: { id: "me", name: "Me", initials: "M", avatarUrl: null },
    owner: { id: "owner-1", name: "Owner", initials: "O", avatarUrl: null },
    listName: "Standalone",
    dueAt: null,
    commentCount: 0,
    attachmentCount: 0,
    files: [],
    description: null,
    ...overrides,
  };
}

const moment = (thingId, kind, reason, thingOverrides = {}) => ({
  momentKey: `${kind}:${thingId}`,
  kind,
  thing: makeThing(thingId, thingOverrides),
  occurredAt: new Date().toISOString(),
  actor: null,
  reason,
});

function renderOverlay(props) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    h(
      QueryClientProvider,
      { client: qc },
      h(CatchUpOverlay, {
        open: true,
        onClose: () => {},
        myActorId: "me",
        surfaceMoment: async () => {},
        onOpenThing: () => {},
        onRefresh: () => {},
        isLoading: false,
        error: null,
        hasFetchedOnce: true,
        ...props,
      }),
    ),
  );
}

/* CUP-011 */

test("CUP-011: the empty Morning Brief banner does not claim dues stay on Court", () => {
  const { container } = render(h(CatchUpBanner, { moments: [], onReview: () => {}, hasFetchedOnce: true }));
  assert.match(container.textContent, /No Catch Up moments/);
  assert.doesNotMatch(container.textContent, DUES_ON_COURT, "personal dues are now Catch Up moments, so the copy must not send them to Court");
});

test("CUP-011: the empty Morning Digest does not claim due and overdue work stays on Court", () => {
  renderOverlay({ moments: [], isEmpty: true });
  const text = document.body.textContent;
  assert.match(text, /No Catch Up moments/);
  assert.doesNotMatch(text, DUES_ON_COURT, "personal dues are now Catch Up moments, so the copy must not send them to Court");
});

/* CUP-015 */

const MOMENTS = [
  moment("t-catch", "nudge", "waiting_for_catch", { acknowledgement: "waiting_for_catch" }),
  moment("t-stale-1", "follow_up", "stale"),
  moment("t-stale-2", "nudge", "quiet"),
];

const tile = (category) => document.querySelector(`[data-testid="digest-tile-${category}"]`);
const queueRows = () => [...document.querySelectorAll('nav[aria-label="Moments in this review"] button.brief-queue-row')];

test("CUP-015: each digest tile announces its count", () => {
  renderOverlay({ moments: MOMENTS, isEmpty: false });
  assert.equal(tile("catch").getAttribute("aria-label"), "1 To catch");
  assert.equal(tile("stale").getAttribute("aria-label"), "2 Stale");
  assert.equal(tile("due").getAttribute("aria-label"), "0 Due soon");
});

test("CUP-015: an empty tile is disabled; tiles with moments are not", () => {
  renderOverlay({ moments: MOMENTS, isEmpty: false });
  assert.equal(tile("due").disabled, true);
  assert.equal(tile("catch").disabled, false);
  assert.equal(tile("stale").disabled, false);
});

test("CUP-015: pressing a tile filters the queue to that category, and pressing it again shows everything", async () => {
  renderOverlay({ moments: MOMENTS, isEmpty: false });
  assert.equal(queueRows().length, 3);

  await act(async () => fireEvent.click(tile("stale")));
  assert.equal(tile("stale").getAttribute("aria-pressed"), "true");
  assert.equal(tile("stale").getAttribute("aria-label"), "2 Stale, filtering the queue");
  const filtered = queueRows().map((row) => row.textContent);
  assert.equal(filtered.length, 2);
  assert.ok(filtered.every((text) => !text.includes("Thing t-catch")), "the To catch moment is filtered out");

  await act(async () => fireEvent.click(tile("stale")));
  assert.equal(tile("stale").getAttribute("aria-pressed"), "false");
  assert.equal(queueRows().length, 3);
});
