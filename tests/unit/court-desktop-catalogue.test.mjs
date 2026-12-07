import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createElement as h } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 02 (Court and Things), desktop Court rows: COURT-013 (load
 * error copy and Retry), COURT-016 (refresh notice, web), COURT-023 (Search
 * Court by KT number, Clear search), COURT-029 (person filter row),
 * LANE-011 (Buckets panel opens on drag start and hides With Others) and
 * LANE-012 (panel closes on drag end and on its close control).
 *
 * Renders the real CourtDesktop. Child surfaces that own their own data
 * (lanes, With Others, Magic Box, detail, Catch Up, Toss receipt) are
 * replaced by small stubs that expose what CourtDesktop passes them.
 */

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const stub = (testId) => (props) => h("div", { "data-testid": testId }, props.children ?? null);

mock.module("@/features/court/coey/CoeyInbox", { namedExports: { CoeyInbox: () => null } });
mock.module("@/features/catchup/CatchUpOverlay", { namedExports: { CatchUpOverlay: () => null } });
mock.module("@/features/court/MagicBox", { namedExports: { MagicBox: () => null } });
mock.module("@/features/things/InlineThingDetailWorkspace", {
  namedExports: { InlineThingDetailWorkspace: ({ children }) => children ?? null },
});
mock.module("@/features/things/ThingDetailContent", { namedExports: { ThingDetailContent: () => null } });
mock.module("@/features/court/TossReceipt", { namedExports: { TossReceipt: () => null } });
mock.module("@/features/court/CourtDetailModal", { namedExports: { CourtDetailModal: () => null } });
mock.module("@/features/court/KatalistIcon", { namedExports: { KatalistIcon: () => h("span", { "data-icon": "" }) } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: () => h("span", { "data-avatar": "" }) } });
mock.module("@/features/people/directory", {
  namedExports: {
    useProfileDirectory: () => [],
    matchProfile: () => null,
    useAvatarUrl: () => null,
    matchAvatarByName: () => null,
  },
});
mock.module("@/features/things/personal-shred", {
  namedExports: { invalidatePersonalSurfaces: async () => {} },
});
mock.module("@/lib/telemetry", { namedExports: { logTelemetryEvent: () => {} } });
mock.module("@/features/context/use-app-context", {
  namedExports: { useAppContext: () => ({ context: "work", setContext: () => {} }) },
});
mock.module("@/features/court/use-toss-feedback", {
  namedExports: {
    useTossFeedback: () => ({
      feedbackByThingId: {},
      announcement: "",
      items: [],
      collapsed: false,
      expandedDetails: false,
      setExpandedDetails: () => {},
      dismissReceipt: () => {},
      setIsHovered: () => {},
      setIsFocused: () => {},
      recordCommit: () => {},
      triggerCardEmphasis: () => {},
      clearEmphasis: () => {},
    }),
  },
});
mock.module("@/features/court/CourtWorkspace", {
  namedExports: {
    CourtWorkspace: ({ lanes }) =>
      h(
        "div",
        { "data-testid": "workspace" },
        ["now", "next", "later"].map((lane) =>
          h(
            "ul",
            { key: lane, "data-testid": `lane-${lane}` },
            lanes[lane].map((thing) => h("li", { key: thing.id }, thing.id)),
          ),
        ),
      ),
  },
});
mock.module("@/features/court/CourtBucketsSidePanel", {
  namedExports: {
    CourtBucketsSidePanel: ({ onClose }) =>
      h(
        "aside",
        { "data-testid": "buckets-panel" },
        h("button", { type: "button", "aria-label": "Close Buckets panel", onClick: onClose }, "x"),
      ),
  },
});
mock.module("@/features/court/CourtWithOthersSidebar", {
  namedExports: { CourtWithOthersSidebar: stub("with-others") },
});
mock.module("@/features/court/CourtSidebarPane", {
  namedExports: {
    CourtSidebarPane: ({ className, children }) =>
      h("div", { "data-testid": "with-others-pane", className }, children),
  },
});

const { CourtDesktop } = await import("@/features/court/CourtDesktop");
const { withReadDeadline } = await import("@/lib/read-request");

const ME = "actor-me";

function person(id, name) {
  return { id, name, initials: name.slice(0, 2).toUpperCase(), avatarUrl: null };
}

function makeThing(id, title, overrides = {}) {
  return {
    id,
    title,
    referenceNumber: null,
    owner: person(ME, "Maya Me"),
    creator: person(ME, "Maya Me"),
    assignee: person(ME, "Maya Me"),
    acknowledgement: "caught",
    workStatus: "under_progress",
    ownerImportance: "now",
    personalPace: "now",
    dueAt: null,
    dueHasTime: false,
    files: [],
    updatedAt: "2026-12-01T10:00:00.000Z",
    createdAt: "2026-12-01T09:00:00.000Z",
    ...overrides,
  };
}

const catchup = {
  moments: [],
  surfaceMoment: () => {},
  isLoading: false,
  error: null,
  isEmpty: true,
  hasFetchedOnce: true,
  refresh: () => {},
};
const morningBrief = { open: false, dismiss: () => {}, reopen: () => {} };

function renderDesktop(props = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    h(
      QueryClientProvider,
      { client: qc },
      h(CourtDesktop, {
        now: [],
        next: [],
        later: [],
        theirs: [],
        isLoading: false,
        error: null,
        refreshError: null,
        refetch: () => {},
        myActorId: ME,
        onSelect: () => {},
        catchup,
        morningBrief,
        permalinkThing: null,
        onPermalinkHandled: () => {},
        ...props,
      }),
    ),
  );
}

const laneIds = (lane) =>
  within(screen.getByTestId(`lane-${lane}`))
    .queryAllByRole("listitem")
    .map((item) => item.textContent);

afterEach(() => cleanup());

// ─── COURT-013 ───────────────────────────────────────────────────────────

test("COURT-013: a failed first load shows the error, its details and a Retry that calls refetch", async () => {
  let refetches = 0;
  const error = Object.assign(new Error("Internal server error"), { status: 500 });
  const errorLog = console.error;
  console.error = () => {};
  try {
    renderDesktop({ error, refetch: () => (refetches += 1) });
  } finally {
    console.error = errorLog;
  }

  assert.ok(screen.getByText("The Court could not be loaded."));
  assert.ok(screen.getByText("Details: Internal server error"));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Retry" })));
  assert.equal(refetches, 1);
  assert.equal(screen.queryAllByTestId("workspace").length, 0, "no lanes behind the error");
});

test("COURT-013: a load that hits the 15 s deadline says the server took longer than 15 seconds", async () => {
  const timeout = await withReadDeadline(undefined, () => new Promise(() => {}), 5).catch((err) => err);
  const errorLog = console.error;
  console.error = () => {};
  try {
    renderDesktop({ error: timeout });
  } finally {
    console.error = errorLog;
  }

  assert.ok(screen.getByText("The Court could not be loaded."));
  assert.ok(screen.getByText("Details: The server took longer than 15 seconds to answer."));
  assert.ok(screen.getByRole("button", { name: "Retry" }));
});

// ─── COURT-016 (web) ─────────────────────────────────────────────────────

test("COURT-016: a background refresh failure keeps the lanes and shows the refresh notice with Retry", async () => {
  let refetches = 0;
  renderDesktop({
    now: [makeThing("thing-a", "Send the board pack")],
    refreshError: new Error("Failed to fetch"),
    refetch: () => (refetches += 1),
  });

  const notice = screen.getByRole("status");
  assert.match(notice.textContent, /Could not refresh the Court\. Showing your last loaded Things\./);
  assert.deepEqual(laneIds("now"), ["thing-a"]);
  await act(async () => fireEvent.click(within(notice).getByRole("button", { name: "Retry" })));
  assert.equal(refetches, 1);
});

// ─── COURT-023 ───────────────────────────────────────────────────────────

test("COURT-023: typing KT-<number> in Search Court narrows the lanes; Clear search empties it", async () => {
  renderDesktop({
    now: [
      makeThing("thing-kt", "Renew the lease", { referenceNumber: 218 }),
      makeThing("thing-other", "Book the venue", { referenceNumber: 219 }),
    ],
  });
  const input = screen.getByRole("textbox", { name: "Search Court" });

  await act(async () => fireEvent.change(input, { target: { value: "kt-218" } }));
  assert.deepEqual(laneIds("now"), ["thing-kt"]);

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Clear search" })));
  assert.equal(input.value, "");
  assert.deepEqual(laneIds("now"), ["thing-kt", "thing-other"]);
});

// ─── COURT-029 ───────────────────────────────────────────────────────────

test("COURT-029: \"Filter by <name>\" narrows Court to that person and \"Clear person filter\" restores it", async () => {
  renderDesktop({
    now: [
      makeThing("from-ravi", "Check the GST return", { owner: person("p-ravi", "Ravi Kumar") }),
      makeThing("mine", "Book the venue"),
    ],
  });

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Filter by Ravi Kumar" })));
  assert.deepEqual(laneIds("now"), ["from-ravi"]);
  assert.equal(screen.getByRole("button", { name: "Filter by Ravi Kumar" }).getAttribute("aria-pressed"), "true");

  await act(async () => fireEvent.click(screen.getByTitle("Clear person filter")));
  assert.deepEqual(laneIds("now"), ["from-ravi", "mine"]);
});

// ─── LANE-011 / LANE-012 (desktop shell) ─────────────────────────────────

function dragEvent(type, types = ["application/katalist-thing", "text/plain"]) {
  const event = new window.Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: { types, getData: () => "" } });
  return event;
}

test("LANE-011: starting a card drag opens the Buckets side panel and hides With Others", async () => {
  renderDesktop({ now: [makeThing("thing-a", "Send the board pack")] });
  assert.equal(screen.queryAllByTestId("buckets-panel").length, 0);

  await act(async () => window.dispatchEvent(dragEvent("dragstart")));

  assert.equal(screen.queryAllByTestId("buckets-panel").length, 1);
  assert.match(screen.getByTestId("with-others-pane").className, /!hidden/);
});

test("LANE-012: the Buckets panel closes on drag end", async () => {
  renderDesktop({ now: [makeThing("thing-a", "Send the board pack")] });
  await act(async () => window.dispatchEvent(dragEvent("dragstart")));
  assert.equal(screen.queryAllByTestId("buckets-panel").length, 1);

  await act(async () => window.dispatchEvent(dragEvent("dragend")));
  assert.equal(screen.queryAllByTestId("buckets-panel").length, 0);
  assert.doesNotMatch(screen.getByTestId("with-others-pane").className, /!hidden/);
});

test("LANE-012: the Buckets panel closes shortly after a drop", async () => {
  renderDesktop({ now: [makeThing("thing-a", "Send the board pack")] });
  await act(async () => window.dispatchEvent(dragEvent("dragstart")));

  await act(async () => {
    window.dispatchEvent(dragEvent("drop"));
    await new Promise((resolve) => setTimeout(resolve, 150));
  });
  assert.equal(screen.queryAllByTestId("buckets-panel").length, 0);
});

test("LANE-012: \"Close Buckets panel\" closes the panel", async () => {
  renderDesktop({ now: [makeThing("thing-a", "Send the board pack")] });
  await act(async () => window.dispatchEvent(dragEvent("dragstart")));

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Close Buckets panel" })));
  assert.equal(screen.queryAllByTestId("buckets-panel").length, 0);
});
