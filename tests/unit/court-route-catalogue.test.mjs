import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement as h } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

/**
 * Catalogue 02 (Court and Things), Court route rows: COURT-007 (first
 * load), COURT-009 (mobile-web empty copy), COURT-014 (mobile-web load
 * error), COURT-031 / COURT-032 / COURT-033 (the /?thing= permalink).
 *
 * Renders the real CourtPage from src/routes/index.tsx. useCourt, useThing,
 * the router and every child surface are mocked; the desktop tree is a stub
 * so only the page's own branches are asserted.
 */

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let currentSearch = {};
const navigations = [];
mock.module("@tanstack/react-router", {
  namedExports: {
    createFileRoute: () => (options) => ({ options, ...options, useSearch: () => currentSearch }),
    useNavigate: () => (args) => {
      navigations.push(args);
    },
    Link: ({ children }) => children,
  },
});

const toastCalls = [];
const rec = (kind) => (...args) => toastCalls.push({ kind, args });
mock.module("sonner", {
  namedExports: {
    toast: Object.assign(rec("default"), { success: rec("success"), error: rec("error"), info: rec("info") }),
  },
});

let courtState;
mock.module("@/features/court/use-court", { namedExports: { useCourt: () => courtState } });

let thingFor = () => ({ thing: null, isLoading: false });
const thingRequests = [];
mock.module("@/features/things/use-thing", {
  namedExports: {
    useThing: (id) => {
      thingRequests.push(id);
      return id ? thingFor(id) : { thing: null, isLoading: false };
    },
  },
});

let appContext = "work";
mock.module("@/features/context/use-app-context", {
  namedExports: { useAppContext: () => ({ context: appContext, setContext: () => {} }) },
});

const desktopProps = [];
mock.module("@/features/court/CourtDesktop", {
  namedExports: {
    CourtDesktop: (props) => {
      desktopProps.push(props);
      return h("div", { "data-testid": "court-desktop" });
    },
  },
});
mock.module("@/components/layout/AppShell", { namedExports: { AppShell: ({ children }) => h("main", null, children) } });
mock.module("@/components/katalist/ScreenSkeletons", {
  namedExports: { CourtSkeleton: () => h("div", { "data-testid": "court-skeleton" }) },
});
mock.module("@/features/court/MagicBox", { namedExports: { MagicBox: () => null } });
mock.module("@/features/court/coey/CoeyInbox", { namedExports: { CoeyInbox: () => null } });
mock.module("@/components/katalist/ThingRow", {
  namedExports: { ThingRow: () => null, ThingTableHeader: () => null },
});
mock.module("@/features/court/ThingCard", {
  namedExports: { ThingCard: ({ thing }) => h("div", { "data-testid": "thing-card" }, thing.title) },
});
mock.module("@/features/things/InlineThingDetailWorkspace", {
  namedExports: { InlineThingDetailWorkspace: ({ children }) => h("div", null, children) },
});
mock.module("@/lib/telemetry", { namedExports: { logTelemetryEvent: () => {} } });
mock.module("@/features/catchup/use-catchup", {
  namedExports: {
    useCatchup: () => ({
      moments: [],
      surfaceMoment: () => {},
      isLoading: false,
      error: null,
      isEmpty: true,
      hasFetchedOnce: true,
      refresh: () => {},
    }),
  },
});
mock.module("@/features/catchup/use-morning-brief", {
  namedExports: { useMorningBrief: () => ({ open: false, dismiss: () => {}, reopen: () => {} }) },
});
mock.module("@/features/catchup/CatchUpOverlay", { namedExports: { CatchUpOverlay: () => null } });
mock.module("@/features/catchup/CatchUpBanner", { namedExports: { CatchUpBanner: () => null } });
mock.module("@/features/catchup/catchup-entry", {
  namedExports: { consumeCatchupOpen: () => false, CATCHUP_OPEN_EVENT: "katalist-catchup-open" },
});

const { Route } = await import("@/routes/index");
const CourtPage = Route.component;

const THING_ID = "3f2c1d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";

function emptyCourt(overrides = {}) {
  return {
    now: [],
    next: [],
    later: [],
    theirs: [],
    theirGroups: { waiting_for_catch: [], moving: [], needs_attention: [] },
    isLoading: false,
    all: [],
    error: null,
    refreshError: null,
    refetch: () => {},
    myActorId: "actor-me",
    completedCount: 0,
    ...overrides,
  };
}

async function renderPage() {
  let utils;
  await act(async () => {
    utils = render(h(CourtPage));
  });
  return utils;
}

const toastsOf = (kind) => toastCalls.filter((c) => c.kind === kind).map((c) => c.args[0]);

beforeEach(() => {
  currentSearch = {};
  navigations.length = 0;
  toastCalls.length = 0;
  thingRequests.length = 0;
  desktopProps.length = 0;
  appContext = "work";
  courtState = emptyCourt();
  thingFor = () => ({ thing: null, isLoading: false });
});

afterEach(() => cleanup());

// ─── COURT-007 ───────────────────────────────────────────────────────────

test("COURT-007: while the first live load is pending, mobile web shows the Court skeleton and no empty copy", async () => {
  courtState = emptyCourt({ isLoading: true });
  await renderPage();

  assert.equal(screen.queryAllByTestId("court-skeleton").length, 1);
  assert.equal(screen.queryAllByText(/Your Court is clear/).length, 0);
});

test("COURT-007: while the first live load is pending, desktop announces \"Loading your Court…\" in a polite live region", async () => {
  courtState = emptyCourt({ isLoading: true });
  const { container } = await renderPage();

  const regions = [...container.querySelectorAll('[aria-live="polite"]')];
  assert.ok(
    regions.some((node) => node.textContent.includes("Loading your Court…")),
    "expected a polite live region saying \"Loading your Court…\" (CourtDesktop's loading line)",
  );
});

// ─── COURT-009 (mobile web) ──────────────────────────────────────────────

test("COURT-009: an empty Work Court on mobile web says \"Your Court is clear. Toss something when you’re ready.\"", async () => {
  await renderPage();
  assert.ok(screen.getByText("Your Court is clear. Toss something when you’re ready."));
});

test("COURT-009: an empty Home Court on mobile web says \"A little breathing room…\"", async () => {
  appContext = "home";
  await renderPage();
  assert.ok(screen.getByText("A little breathing room. Toss a personal thought when you’re ready."));
});

// ─── COURT-014 ───────────────────────────────────────────────────────────

test("COURT-014: a failed first load on mobile web shows \"The Court could not be loaded.\", not the empty Court", async () => {
  let refetches = 0;
  courtState = emptyCourt({
    error: Object.assign(new Error("Internal server error"), { status: 500 }),
    refetch: () => (refetches += 1),
  });
  await renderPage();

  assert.ok(screen.getByText("The Court could not be loaded."));
  assert.equal(screen.queryAllByText(/Your Court is clear/).length, 0, "no false empty state");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Retry" })));
  assert.equal(refetches, 1);
});

// ─── COURT-031 / COURT-032 / COURT-033 ───────────────────────────────────

test("COURT-031: a permalink to a deleted or inaccessible Thing toasts and replaces the URL with /", async () => {
  currentSearch = { thing: THING_ID };
  thingFor = () => ({ thing: null, isLoading: false, error: null });
  await renderPage();

  assert.ok(thingRequests.includes(THING_ID), "the permalinked Thing is read");
  assert.deepEqual(toastsOf("error"), ["That Thing was deleted or you no longer have access."]);
  assert.deepEqual(navigations, [{ to: "/", search: {}, replace: true }]);
});

test("COURT-031: a permalink to a readable Thing is handed to the desktop Court and no error shows", async () => {
  currentSearch = { thing: THING_ID };
  const thing = { id: THING_ID, title: "Renew the lease", assignee: { id: "actor-me" }, owner: { id: "actor-me" } };
  thingFor = () => ({ thing, isLoading: false, error: null });
  await renderPage();

  assert.equal(toastsOf("error").length, 0);
  assert.equal(navigations.length, 0, "the URL is left for CourtDesktop to clear once it opens the Thing");
  assert.equal(typeof desktopProps.at(-1).onPermalinkHandled, "function");
});

test("COURT-032: validateSearch drops a malformed thing id and keeps a well-formed one", () => {
  const validate = Route.options.validateSearch;
  assert.deepEqual(validate({ thing: "not-an-id" }), {});
  assert.deepEqual(validate({ thing: "1; drop table things" }), {});
  assert.deepEqual(validate({ thing: 42 }), {});
  assert.deepEqual(validate({}), {});
  assert.deepEqual(validate({ thing: THING_ID }), { thing: THING_ID });
});

test("COURT-032: with no valid permalink nothing is fetched and no toast shows", async () => {
  currentSearch = {};
  await renderPage();

  assert.ok(thingRequests.every((id) => id === null), `expected only null reads, got ${JSON.stringify(thingRequests)}`);
  assert.equal(toastCalls.length, 0);
  assert.equal(navigations.length, 0);
});

test("COURT-033: a permalink read that fails with a network error is not reported as deleted and keeps the link", async () => {
  currentSearch = { thing: THING_ID };
  thingFor = () => ({ thing: null, isLoading: false, error: new TypeError("Failed to fetch") });
  await renderPage();

  assert.ok(
    !toastsOf("error").includes("That Thing was deleted or you no longer have access."),
    "a transient failure must not claim the Thing is gone",
  );
  assert.equal(navigations.length, 0, "the permalink must be kept so the read can be retried");
});
