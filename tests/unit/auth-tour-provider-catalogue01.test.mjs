import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, act, useSyncExternalStore } from "react";
import { render, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 01, product tour: the real TourProvider, TourOverlay, tour state hook and Me → Help & tours panel.
 * Router path, session, viewport width (matchMedia), target tracking, telemetry and toasts are controlled here.
 * TOUR-001, 003, 004, 006, 007, 009, 011.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
// jsdom reports "prerender" unless pretendToBeVisual is set; a real foreground tab is "visible".
Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
};

const state = {};
const listeners = { path: new Set(), media: new Set() };
function reset() {
  Object.assign(state, {
    path: "/",
    wide: true,
    user: { id: "u1", app_metadata: {} },
    preview: true,
    toasts: [],
    navigations: [],
    remoteError: null,
    remoteRow: null,
    remoteUpdates: [],
  });
}
reset();
const setPath = (p) => {
  state.path = p;
  for (const l of listeners.path) l();
};
const setWide = (w) => {
  state.wide = w;
  for (const l of listeners.media) l();
};
window.matchMedia = (query) => ({
  get matches() {
    return /min-width:\s*1024px/.test(query) ? state.wide : false;
  },
  media: query,
  addEventListener: (_e, cb) => listeners.media.add(cb),
  removeEventListener: (_e, cb) => listeners.media.delete(cb),
  addListener: (cb) => listeners.media.add(cb),
  removeListener: (cb) => listeners.media.delete(cb),
});

const stableNavigate = (opts) => {
  state.navigations.push(opts);
  if (opts?.to) setPath(opts.to);
};
mock.module("@tanstack/react-router", {
  namedExports: {
    useNavigate: () => stableNavigate,
    useRouterState: ({ select }) => {
      const path = useSyncExternalStore((cb) => (listeners.path.add(cb), () => listeners.path.delete(cb)), () => state.path);
      return select({ location: { pathname: path } });
    },
  },
});
const sessionCache = new WeakMap();
mock.module("@/hooks/useSession", {
  namedExports: {
    useSession: () => {
      if (!sessionCache.has(state.user)) sessionCache.set(state.user, { user: state.user, session: state.user ? { user: state.user } : null });
      return sessionCache.get(state.user);
    },
  },
});
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => state.preview, isPreviewMode: () => state.preview, demoEnabled: () => false } });
mock.module("@/hooks/use-motion-preference", { namedExports: { useMotionPreference: () => ({ reduceMotion: true }) } });
const noBlockers = { blockedReasons: [] };
mock.module("@/components/katalist/use-interaction-blocker", { namedExports: { useInteractionBlocker: () => noBlockers, useBlockWhile: () => {} } });
mock.module("@/lib/telemetry", { namedExports: { logTelemetryEvent: () => {} } });
const toast = (m) => state.toasts.push(m);
toast.success = (m) => state.toasts.push(m);
toast.error = (m) => state.toasts.push(m);
mock.module("sonner", { namedExports: { toast } });
const settledTarget = { element: null, box: null, settled: true, radius: 12 };
mock.module(new URL("../../src/features/tour/use-tour-target.ts", import.meta.url).href, { namedExports: { useTourTarget: () => settledTarget, TARGET_TIMEOUT_MS: 1500 } });
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      from: () => {
        const b = {};
        b.select = () => b;
        b.eq = () => b;
        b.maybeSingle = async () => ({ data: state.remoteError ? null : state.remoteRow, error: state.remoteError });
        b.update = (row) => ({ eq: () => ({ then: (r) => (state.remoteUpdates.push(row), r({ error: null })) }) });
        return b;
      },
    },
  },
});

const { TourProvider } = await import("@/features/tour/TourProvider");
const { useTour } = await import("@/features/tour/use-tour");
const { TourSettings } = await import("@/features/me/TourSettings");
const { loadLocalTourState, withTourProgress, EMPTY_TOUR_STATE, saveLocalTourState } = await import("@/features/tour/tour-state");
const { tourSteps } = await import("@/features/tour/tour-steps");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const saved = () => loadLocalTourState(localStorage, "u1").tours.court ?? null;
let tour;
function Grab() {
  tour = useTour();
  return null;
}
async function mount(extra = null) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await act(async () => {
    render(h(QueryClientProvider, { client: qc }, h(TourProvider, null, h(Grab), extra)));
  });
}
async function wait(ms) {
  await act(async () => {
    await sleep(ms);
  });
}
const card = () => screen.queryByRole("dialog");
const press = async (key) => act(async () => fireEvent.keyDown(document, { key }));

beforeEach(() => {
  reset();
  localStorage.clear();
});
afterEach(() => cleanup());

test("TOUR-001: on Court at desktop width the welcome card is offered once, after two settled 800 ms polls", async () => {
  await mount();
  await wait(900);
  assert.ok(!card(), "not after one poll");
  await wait(1000);
  assert.ok(card(), "offered after two settled polls");
  assert.ok(within(card()).getByRole("button", { name: /Start tour/ }));
  await act(async () => fireEvent.click(within(card()).getByRole("button", { name: "Not now" })));
  await wait(2000);
  assert.ok(!card(), "never offered again in the same visit");
});

test("TOUR-001: no offer away from Court, below 1024 px, or once the tour was completed", async () => {
  state.path = "/lists";
  await mount();
  await wait(1900);
  assert.ok(!card(), "away from Court");
  cleanup();
  reset();
  state.wide = false;
  await mount();
  await wait(1900);
  assert.ok(!card(), "narrow screen");
  cleanup();
  reset();
  saveLocalTourState(localStorage, "u1", withTourProgress(EMPTY_TOUR_STATE, "court", "completed", 7));
  await mount();
  await wait(1900);
  assert.ok(!card(), "already completed");
});

test("TOUR-004: 'Not now' saves skipped at step 0 and toasts where to restart the tour", async () => {
  await mount();
  await wait(1800);
  await act(async () => fireEvent.click(within(card()).getByRole("button", { name: "Not now" })));
  assert.equal(saved().status, "skipped");
  assert.equal(saved().step, 0);
  assert.deepEqual(state.toasts.at(-1), "You can start the tour again anytime from Me, then Help & tours.");
});

test("TOUR-003: ArrowRight/ArrowLeft move between steps, Escape on a step skips, focus moves into the card", async () => {
  await mount();
  await wait(1800);
  await press("ArrowRight");
  const first = card();
  assert.match(first.textContent, /1 of 6/);
  assert.ok(first.contains(document.activeElement), "focus is inside the card");
  await press("ArrowRight");
  assert.match(card().textContent, /2 of 6/);
  await press("ArrowLeft");
  assert.match(card().textContent, /1 of 6/);
  await press("Escape");
  assert.ok(!card());
  assert.equal(saved().status, "skipped");
  assert.equal(saved().step, 1);
});

test("TOUR-003: Escape on the welcome card declines; Tab stays inside the card", async () => {
  await mount();
  await wait(1800);
  const buttons = within(card()).getAllByRole("button");
  buttons.at(-1).focus();
  await press("Tab");
  assert.ok(card().contains(document.activeElement), "Tab from the last control wraps inside the card");
  await press("Escape");
  assert.ok(!card());
  assert.deepEqual([saved().status, saved().step], ["skipped", 0]);
});

test("TOUR-006: leaving Court mid-tour pauses it as in_progress at the current step", async () => {
  await mount();
  await wait(1800);
  await press("ArrowRight");
  await press("ArrowRight");
  await act(async () => setPath("/lists"));
  assert.ok(!card());
  assert.deepEqual([saved().status, saved().step], ["in_progress", 2]);
});

test("TOUR-006: shrinking below 1024 px pauses the tour at the current step", async () => {
  await mount();
  await wait(1800);
  await press("ArrowRight");
  await act(async () => setWide(false));
  assert.ok(!card());
  assert.deepEqual([saved().status, saved().step], ["in_progress", 1]);
});

test("TOUR-007: Help & tours shows the status and offers Resume at the paused step, which reopens the tour there", async () => {
  saveLocalTourState(localStorage, "u1", withTourProgress(EMPTY_TOUR_STATE, "court", "in_progress", 3));
  await mount(h(TourSettings));
  await wait(20);
  assert.match(document.body.textContent, /Stopped at step 3 of 6/);
  const resume = screen.getByRole("button", { name: "Resume at step 3" });
  await act(async () => fireEvent.click(resume));
  await wait(400);
  assert.match(card().textContent, /3 of 6/);
});

test("TOUR-007: Not started and Completed statuses; Replay starts at the first counted step", async () => {
  await mount(h(TourSettings));
  await wait(20);
  assert.match(document.body.textContent, /Not started/);
  cleanup();
  reset();
  saveLocalTourState(localStorage, "u1", { ...withTourProgress(EMPTY_TOUR_STATE, "court", "completed", 7) });
  await mount(h(TourSettings));
  await wait(20);
  assert.match(document.body.textContent, /Completed on \d{1,2} [A-Z][a-z]{2} \d{4}/);
  assert.ok(!screen.queryByRole("button", { name: /^Resume/ }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Replay tour" })));
  await wait(400);
  assert.match(card().textContent, /1 of 6/);
  assert.equal(tourSteps("court").filter((s) => s.kind === "step").length, 6);
});

test("TOUR-009: below 1024 px Replay is disabled with the desktop note, and requestTour only toasts", async () => {
  state.wide = false;
  await mount(h(TourSettings));
  await wait(20);
  assert.equal(screen.getByRole("button", { name: "Replay tour" }).disabled, true);
  assert.match(document.body.textContent, /The tour runs on the desktop Court\./);
  await act(async () => tour.requestTour("court", { source: "link", mode: "restart" }));
  assert.deepEqual(state.toasts, ["The tour is available on screens 1024 px wide or larger."]);
  assert.equal(state.navigations.length, 0);
});

test("TOUR-011: when profiles.tour_state cannot be read, the tour runs on localStorage alone and still offers on Court", async () => {
  state.preview = false;
  state.remoteError = { code: "42703", message: 'column profiles.tour_state does not exist' };
  await mount();
  await wait(1900);
  assert.ok(card(), "a broken remote read never blocks the offer");
  await act(async () => fireEvent.click(within(card()).getByRole("button", { name: "Not now" })));
  assert.equal(saved().status, "skipped");
  assert.equal(state.remoteUpdates.length, 0, "no further remote writes once the column is known to be broken");
});
