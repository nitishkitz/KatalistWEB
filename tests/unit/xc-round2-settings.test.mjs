import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, act } from "react";
import { render, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 07, round 2 (web-unit), the real Me page (src/routes/me.tsx) with the same module-boundary
 * stand-ins as tests/unit/auth-me-page-catalogue01.test.mjs, except that the REAL AppContextProvider runs:
 *  - XC-SET-001: Me -> Work / Home Context saves the default context to the profile (profiles.active_context)
 *    and the next launch (fresh provider, empty local storage) opens in it, which is the context Court
 *    reads (src/features/court/use-court.ts:24,34).
 *  - XC-SET-006: Me -> Integrations: GitHub shows as available; Google Calendar, Slack and Linear show
 *    "Coming Soon" and offer no control that could switch them on.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.HTMLFormElement = window.HTMLFormElement;

// Profiles row behind the fake Supabase client; writes are recorded.
const db = { activeContext: null, writes: [] };
function builder(table) {
  const b = {};
  for (const op of ["select", "eq", "in", "is", "order", "limit", "neq", "or"]) b[op] = () => b;
  b.maybeSingle = async () => (table === "profiles" ? { data: db.activeContext ? { active_context: db.activeContext } : null, error: null } : { data: null, error: null });
  b.single = b.maybeSingle;
  b.abortSignal = () => b;
  b.then = (res, rej) => Promise.resolve({ data: [], error: null }).then(res, rej);
  b.update = (row) => ({
    eq: async (col, val) => {
      db.writes.push({ table, row, where: [col, val] });
      if (table === "profiles" && row.active_context) db.activeContext = row.active_context;
      return { error: null };
    },
  });
  return b;
}
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      from: (t) => builder(t),
      rpc: async () => ({ data: null, error: null }),
      channel: () => ({ on() { return this; }, subscribe() { return this; } }),
      removeChannel: async () => {},
      auth: { getSession: async () => ({ data: { session: null } }), getUser: async () => ({ data: { user: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
      storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: "u" } }) }) },
    },
  },
});
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => false, isPreviewMode: () => false, demoEnabled: () => false } });
const state = {};
function reset() {
  Object.assign(state, {
    user: { id: "profile-1", email: "asha@example.test", phone: "919876543210", phone_confirmed_at: "2026-12-01T00:00:00Z", app_metadata: {} },
    profile: { display_name: "Asha Rao", occupation: "Ops", email: "asha@example.test", phone_e164: "+919876543210", created_at: "2026-11-01T00:00:00Z" },
    shredded: [],
    restoreCalls: [],
    restoreError: null,
    contextCalls: [],
    context: "work",
    toasts: [],
    updates: [],
    registerResult: { ok: true },
    permission: "default",
    profileQuery: null,
    clipboard: [],
    doormanEnabled: true,
    invalidated: [],
  });
}
reset();

mock.module("@tanstack/react-router", { namedExports: { createFileRoute: () => (opts) => opts, useNavigate: () => stableNavigate } });
const stableNavigate = () => {};
mock.module("@/components/layout/AppShell", { namedExports: { AppShell: (props) => h("div", null, props.children) } });
// Stable values per user, like the real hooks: a fresh object per render would loop effects that depend on them.
const sessionFor = new WeakMap();
const signOut = async () => {};
const setContext = (c) => state.contextCalls.push(c);
mock.module("@/hooks/useSession", {
  namedExports: {
    getStoredDemoSession: () => null,
    useSession: () => {
      if (!sessionFor.has(state.user)) sessionFor.set(state.user, { user: state.user, session: { user: state.user }, signOut });
      return sessionFor.get(state.user);
    },
  },
});
mock.module("@/features/people/directory", { namedExports: { useAvatarUrl: () => null, matchAvatarByName: () => null } });
mock.module("@/features/doorman/use-doorman", { namedExports: { isDoormanEnabled: () => state.doormanEnabled } });
mock.module("@/features/push/push-registration", {
  namedExports: { sendTestPush: async () => ({ ok: true }), getPushPermissionState: () => state.permission, registerPushForUser: async () => state.registerResult },
});
mock.module("@/features/me/SolvedThingsDialog", { namedExports: { SolvedThingsDialog: () => null } });
mock.module("@/features/me/QuietHoursSettings", { namedExports: { QuietHoursSettings: () => null } });
mock.module("@/features/me/BlockedPeopleSettings", { namedExports: { BlockedPeopleSettings: () => null } });
mock.module("@/features/me/devices/LoggedInDevices", { namedExports: { LoggedInDevices: () => null } });
mock.module("@/features/me/WorkingTimeSettings", { namedExports: { WorkingTimeSettings: () => null } });
// CoeyPresenceSettings is left real: mocking it (or its hook) together with sonner deadlocks the module-mock loader.
// It only renders on the Coey tab, which these tests never open.
mock.module("@/features/me/use-trophy", {
  namedExports: {
    useTrophy: () => trophyFor(state.shredded),
  },
});
mock.module("@/features/me/use-profile", {
  namedExports: {
    useProfile: () => profileResult(),
    useUploadAvatar: () => uploadFake,
    useUpdateProfile: () => updateFake,
  },
});
const trophies = new WeakMap();
const trophyRetry = () => {};
const trophyRestore = async (id, kind) => {
  state.restoreCalls.push([id, kind]);
  if (state.restoreError) throw state.restoreError;
};
function trophyFor(shredded) {
  if (!trophies.has(shredded)) {
    trophies.set(shredded, { stats: { sorted: 3, caught: 5, streak: 2, weekly: 4, achievement: null, shredded }, restore: trophyRestore, readState: "ready", retry: trophyRetry, sortedCount: 3 });
  }
  return trophies.get(shredded);
}
const profileResults = new WeakMap();
const profileResult = () => {
  if (state.profileQuery) return state.profileQuery;
  if (!profileResults.has(state.profile)) profileResults.set(state.profile, { data: state.profile, isLoading: false });
  return profileResults.get(state.profile);
};
const uploadFake = { mutate: () => {} };
const updateFake = { mutate: (payload, opts) => (state.updates.push(payload), opts.onSuccess?.()) };
const toast = (m) => state.toasts.push(["info", m]);
toast.success = (m) => state.toasts.push(["ok", m]);
toast.error = (m) => state.toasts.push(["error", m]);
mock.module("sonner", { namedExports: { toast, Toaster: () => null } });

const { Route } = await import("@/routes/me");
const MePage = Route.component;
const { AppContextProvider } = await import("@/features/context/AppContextProvider");
const { useAppContext } = await import("@/features/context/use-app-context");

let qc;
async function renderMe() {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { gcTime: 0 } } });
  await act(async () => {
    render(h(QueryClientProvider, { client: qc }, h(AppContextProvider, null, h(MePage))));
  });
}
const rail = () => screen.getByRole("complementary", { name: "Profile and settings" });
async function openTab(title) {
  await act(async () => fireEvent.click(within(rail()).getByRole("button", { name: title })));
}
beforeEach(() => {
  reset();
  db.activeContext = null;
  db.writes = [];
  localStorage.clear();
});
afterEach(() => { cleanup(); qc?.clear(); });

// ── XC-SET-001 ──────────────────────────────────────────────────────────────
test("XC-SET-001: Me -> Work / Home Context saves Home to the profile, and the next launch opens Court in Home", async () => {
  db.activeContext = "work";
  await renderMe();
  await openTab("Work / Home Context");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Home Context" })));
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  assert.deepEqual(db.writes.filter((w) => w.table === "profiles"), [{ table: "profiles", row: { active_context: "home" }, where: ["id", "profile-1"] }],
    "the default context is written to the signed-in person's profile");
  cleanup();
  qc.clear();

  // Next launch on a fresh device: no local copy, only the profile.
  localStorage.clear();
  let seen = [];
  function CourtContextProbe() { seen.push(useAppContext().context); return null; }
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await act(async () => { render(h(QueryClientProvider, { client: qc }, h(AppContextProvider, null, h(CourtContextProbe)))); });
  await waitFor(() => assert.equal(seen.at(-1), "home", "Court's context (use-court.ts:24) is Home on the next launch"));
});

test("XC-SET-001: switching back to Work saves Work and the next launch opens in Work", async () => {
  db.activeContext = "home";
  await renderMe();
  await openTab("Work / Home Context");
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Work Context" })));
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  assert.deepEqual(db.writes.filter((w) => w.table === "profiles").map((w) => w.row), [{ active_context: "work" }]);
  cleanup();
  qc.clear();
  localStorage.clear();
  let seen = [];
  function CourtContextProbe() { seen.push(useAppContext().context); return null; }
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await act(async () => { render(h(QueryClientProvider, { client: qc }, h(AppContextProvider, null, h(CourtContextProbe)))); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  assert.equal(seen.at(-1), "work");
});

// ── XC-SET-006 ──────────────────────────────────────────────────────────────
test("XC-SET-006: Integrations shows GitHub as available and Google Calendar, Slack and Linear as Coming Soon with no way to switch them on", async () => {
  await renderMe();
  await openTab("Integrations");
  const card = (name) => screen.getByText(name, { selector: "p" }).closest("div.rounded-xl");
  assert.match(card("GitHub").textContent, /Available/);
  assert.doesNotMatch(card("GitHub").textContent, /Coming Soon/);
  for (const name of ["Google Calendar", "Slack", "Linear"]) {
    const c = card(name);
    assert.ok(c, `${name} card renders`);
    assert.match(c.textContent, /Coming Soon/, `${name} says Coming Soon`);
    const controls = c.querySelectorAll('button, input, select, a[href], [role="switch"], [role="checkbox"], [role="button"]');
    const enabled = [...controls].filter((el) => !el.disabled && el.getAttribute("aria-disabled") !== "true");
    assert.equal(enabled.length, 0, `${name} offers no control that could switch it on`);
  }
});
