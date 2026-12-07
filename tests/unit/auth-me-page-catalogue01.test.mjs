import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, act } from "react";
import { render, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 01, the real Me page (src/routes/me.tsx) with its data hooks replaced at their module boundary
 * (same approach as tests/unit/me-preferences-and-avatar.test.mjs).
 * PROF-003/004/007/014/016, SET-010/011/061, NOTIF-003/008.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.HTMLFormElement = window.HTMLFormElement;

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
mock.module("@/features/context/use-app-context", { namedExports: { useAppContext: () => ({ context: state.context, setContext }) } });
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

let qc;
async function renderMe() {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { gcTime: 0 } } });
  const original = qc.invalidateQueries.bind(qc);
  qc.invalidateQueries = (filters) => (state.invalidated.push(filters?.queryKey), original(filters));
  await act(async () => {
    render(h(QueryClientProvider, { client: qc }, h(MePage)));
  });
}
const rail = () => screen.getByRole("complementary", { name: "Profile and settings" });
async function openTab(title) {
  await act(async () => fireEvent.click(within(rail()).getByRole("button", { name: title })));
}
beforeEach(() => {
  reset();
  localStorage.clear();
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (v) => state.clipboard.push(v) } });
});
afterEach(() => cleanup());

test("PROF-003: the 'Verified' badge shows for a confirmed phone and is absent when the phone was never verified (static mode)", async () => {
  await renderMe();
  assert.ok(screen.queryByText("Verified"), "confirmed phone shows Verified");
  cleanup();
  state.user = { ...state.user, phone_confirmed_at: null };
  await renderMe();
  assert.ok(!screen.queryByText("Verified"), "an unconfirmed phone must not be labelled Verified");
});

test("PROF-004: Copy email and Copy phone copy the value and toast '<label> copied to clipboard'", async () => {
  await renderMe();
  await act(async () => fireEvent.click(screen.getByTitle("Copy email")));
  await act(async () => fireEvent.click(screen.getByTitle("Copy phone")));
  assert.deepEqual(state.clipboard, ["asha@example.test", "+919876543210"]);
  assert.deepEqual(state.toasts.slice(-2), [["ok", "Email copied to clipboard"], ["ok", "Phone copied to clipboard"]]);
});

test("PROF-004, PROF-001: a synthetic email is hidden ('No email linked') and has no copy button", async () => {
  state.profile = { ...state.profile, email: "user-919876543210@users.katalist.invalid" };
  state.user = { ...state.user, email: "user-919876543210@users.katalist.invalid" };
  await renderMe();
  assert.ok(screen.getByText("No email linked"));
  assert.ok(!screen.queryByTitle("Copy email"));
  assert.doesNotMatch(document.body.textContent, /katalist\.invalid/);
});

test("PROF-007: Edit profile refuses a name over 100 characters, as first sign-in and mobile do", async () => {
  await renderMe();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Edit profile" })));
  const dialog = screen.getByRole("dialog");
  const nameInput = within(dialog).getAllByRole("textbox")[0];
  await act(async () => fireEvent.change(nameInput, { target: { value: "x".repeat(101) } }));
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: /^Save/ })));
  assert.deepEqual(state.updates, [], "a 101-character name must not be dispatched");
});

test("PROF-014: a demo session hides the photo, cover and Edit profile controls", async () => {
  state.user = { id: "demo-priya", email: "priya.sharma@katalist-demo.test", app_metadata: { provider: "demo" } };
  await renderMe();
  assert.ok(!screen.queryByLabelText("Choose profile photo"));
  assert.ok(!screen.queryByLabelText("Choose cover photo"));
  assert.ok(!screen.queryByRole("button", { name: "Edit profile" }));
});

test("PROF-016: Recently Shredded with nothing reads 'Nothing shredded yet.'", async () => {
  await renderMe();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: /^Recently Shredded/ })));
  assert.ok(within(screen.getByRole("dialog")).getByText("Nothing shredded yet."));
});

test("PROF-016: Restore calls restore(id, kind); a failed restore toasts its message", async () => {
  state.shredded = [{ id: "t1", kind: "thing", title: "Old invoice" }];
  await renderMe();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Recently Shredded (1)" })));
  const dialog = screen.getByRole("dialog");
  assert.ok(within(dialog).getByText("Old invoice"));
  state.restoreError = new Error("That Thing is no longer yours to restore.");
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Restore" })));
  await act(async () => new Promise((r) => setTimeout(r, 0)));
  assert.deepEqual(state.restoreCalls, [["t1", "thing"]]);
  assert.deepEqual(state.toasts.at(-1), ["error", "That Thing is no longer yours to restore."]);
});

test("SET-010: Work / Home Context switches the context through setContext", async () => {
  await renderMe();
  await openTab("Work / Home Context");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Home Context" })));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Work Context" })));
  assert.deepEqual(state.contextCalls, ["home", "work"]);
});

test("SET-011: the Doorman switch is on by default, stores katalist.doorman_enabled on this device, toasts and refreshes the doorman query", async () => {
  await renderMe();
  await openTab("Work / Home Context");
  const sw = screen.getAllByRole("switch").find((s) => s.closest("div.rounded-2xl")?.textContent.includes("Doorman Breakthroughs"));
  assert.equal(sw.getAttribute("aria-checked"), "true");
  await act(async () => fireEvent.click(sw));
  assert.equal(localStorage.getItem("katalist.doorman_enabled"), "0");
  assert.deepEqual(state.toasts.at(-1), ["ok", "Doorman breakthroughs disabled"]);
  assert.ok(state.invalidated.some((k) => JSON.stringify(k) === JSON.stringify(["doorman"])));
  await act(async () => fireEvent.click(sw));
  assert.equal(localStorage.getItem("katalist.doorman_enabled"), "1");
  assert.deepEqual(state.toasts.at(-1), ["ok", "Doorman breakthroughs enabled"]);
});

test("SET-061: the Appearance row only promises settings the panel actually has (no 'Theme' without a theme option)", async () => {
  await renderMe();
  const row = within(rail()).getByRole("button", { name: "Appearance" });
  await openTab("Appearance");
  const panelHasTheme = /\btheme\b/i.test(document.querySelector("main, [role=main]")?.textContent ?? document.body.textContent.replace(/Theme, reduced motion, and display preferences/g, ""));
  const promisesTheme = /Theme, reduced motion, and display preferences/.test(document.body.textContent) || /theme/i.test(row.textContent);
  assert.ok(!promisesTheme || panelHasTheme, "Appearance says 'Theme' but offers no theme choice");
});

test("NOTIF-003: Enable Push Notifications maps each registration result to its toast", async () => {
  for (const [result, toastExpected] of [
    [{ ok: true }, ["ok", "Notifications enabled."]],
    [{ ok: false, reason: "denied" }, ["error", "Notifications were blocked. You can allow them again in your browser's site settings."]],
    [{ ok: false, reason: "unsupported" }, ["error", "This browser doesn't support push notifications."]],
    [{ ok: false, reason: "error" }, ["error", "Couldn't enable notifications right now."]],
  ]) {
    state.registerResult = result;
    await renderMe();
    await openTab("Notifications");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Enable Push Notifications/ })));
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    assert.deepEqual(state.toasts.at(-1), toastExpected, JSON.stringify(result));
    cleanup();
  }
});

test("NOTIF-008: the Notifications panel lists the four in-app triggers", async () => {
  await renderMe();
  await openTab("Notifications");
  for (const title of ["Things Assigned", "Things Caught", "Nudges & Reminders", "Court Movement"]) assert.ok(screen.getByText(title), title);
});

test("PROF-002: while the profile loads, the Me page shows the skeleton and no profile details", async () => {
  state.profileQuery = { data: undefined, isLoading: true, isError: false, error: null, refetch: async () => ({}) };
  await renderMe();
  assert.ok(document.querySelector(".katalist-shimmer"), "skeleton shimmer is shown");
  assert.ok(!document.querySelector("#profile-name"), "no profile name while loading");
});

test("PROF-002: a failed profile read shows an error with Retry instead of a skeleton or an empty profile", async () => {
  const refetches = [];
  state.profileQuery = { data: undefined, isLoading: false, isError: true, error: new Error("network down"), refetch: async () => (refetches.push(1), {}) };
  await renderMe();
  assert.ok(!document.querySelector(".katalist-shimmer"), "not an endless skeleton");
  assert.ok(screen.queryByText(/couldn.t load your profile/i), "an error message is shown");
  const retry = screen.queryByRole("button", { name: /retry|try again/i });
  assert.ok(retry, "a Retry button is offered");
  await act(async () => fireEvent.click(retry));
  assert.equal(refetches.length, 1, "Retry refetches the profile");
});
