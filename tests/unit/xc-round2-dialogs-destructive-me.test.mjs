import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createElement as h, act } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 07 XC-DLG-003, Recently Shredded restore in src/routes/me.tsx:
 * the dialog names the object each state-changing control acts on (every
 * Restore control carries its item's title) and initial focus lands on a
 * Cancel/Close control, not on a Restore button. The real Me page and real
 * Radix Dialog render; data hooks are replaced at their module boundary, as in
 * auth-me-page-catalogue01.test.mjs.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.HTMLFormElement ??= window.HTMLFormElement;
globalThis.Node ??= window.Node;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
afterEach(() => cleanup());

const user = { id: "profile-1", email: "asha@example.test", phone: "919876543210", phone_confirmed_at: "2026-12-01T00:00:00Z", app_metadata: {} };
const session = { user, session: { user }, signOut: async () => {} };
const profile = { data: { display_name: "Asha Rao", occupation: "Ops", email: "asha@example.test", phone_e164: "+919876543210", created_at: "2026-11-01T00:00:00Z" }, isLoading: false };
const restoreCalls = [];
const shredded = [
  { id: "t1", kind: "thing", title: "Old invoice" },
  { id: "l1", kind: "list", title: "Retired vendors" },
];
const trophy = { stats: { sorted: 3, caught: 5, streak: 2, weekly: 4, achievement: null, shredded }, restore: async (id, kind) => { restoreCalls.push([id, kind]); }, readState: "ready", retry: () => {}, sortedCount: 3 };

const navigate = () => {};
mock.module("@tanstack/react-router", { namedExports: { createFileRoute: () => (opts) => opts, useNavigate: () => navigate } });
mock.module("@/components/layout/AppShell", { namedExports: { AppShell: (props) => h("div", null, props.children) } });
mock.module("@/hooks/useSession", { namedExports: { getStoredDemoSession: () => null, useSession: () => session } });
const appContext = { context: "work", setContext: () => {} };
mock.module("@/features/context/use-app-context", { namedExports: { useAppContext: () => appContext } });
mock.module("@/features/people/directory", { namedExports: { useAvatarUrl: () => null, matchAvatarByName: () => null } });
mock.module("@/features/doorman/use-doorman", { namedExports: { isDoormanEnabled: () => true } });
mock.module("@/features/push/push-registration", {
  namedExports: { sendTestPush: async () => ({ ok: true }), getPushPermissionState: () => "default", registerPushForUser: async () => ({ ok: true }) },
});
mock.module("@/features/me/SolvedThingsDialog", { namedExports: { SolvedThingsDialog: () => null } });
mock.module("@/features/me/QuietHoursSettings", { namedExports: { QuietHoursSettings: () => null } });
mock.module("@/features/me/BlockedPeopleSettings", { namedExports: { BlockedPeopleSettings: () => null } });
mock.module("@/features/me/devices/LoggedInDevices", { namedExports: { LoggedInDevices: () => null } });
mock.module("@/features/me/WorkingTimeSettings", { namedExports: { WorkingTimeSettings: () => null } });
mock.module("@/features/me/use-trophy", { namedExports: { useTrophy: () => trophy } });
const uploadFake = { mutate: () => {} };
const updateFake = { mutate: () => {} };
mock.module("@/features/me/use-profile", { namedExports: { useProfile: () => profile, useUploadAvatar: () => uploadFake, useUpdateProfile: () => updateFake } });
const toast = Object.assign(() => {}, { success: () => {}, error: () => {} });
mock.module("sonner", { namedExports: { toast, Toaster: () => null } });

const { settle } = await import("../support/xc-dialog-a11y.mjs");
const { Route } = await import("@/routes/me");
const MePage = Route.component;

test("XC-DLG-003: Recently Shredded restore (me.tsx) names the item on each Restore control and focuses Cancel/Close, not Restore, on open", async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await act(async () => { render(h(QueryClientProvider, { client: qc }, h(MePage))); });
  await settle();
  const opener = screen.getByRole("button", { name: /^Recently Shredded/ });
  opener.focus();
  await act(async () => { fireEvent.click(opener); });
  await settle();
  const dialog = screen.getByRole("dialog", { name: "Recently Shredded" });
  const failures = [];
  for (const item of shredded) {
    if (!within(dialog).queryByRole("button", { name: new RegExp(`Restore.*${item.title}`) })) {
      failures.push(`name: no Restore control names "${item.title}" (Restore buttons are all labelled "Restore")`);
    }
  }
  const active = document.activeElement;
  const label = (active?.getAttribute("aria-label") || active?.textContent || "").trim();
  if (!dialog.contains(active) || !/^(cancel|close|keep|done)/i.test(label)) failures.push(`focus: initial focus is on "${label}", not on Cancel/Close`);
  assert.deepEqual(failures, [], `Recently Shredded:\n  ${failures.join("\n  ")}`);
  assert.deepEqual(restoreCalls, [], "opening the dialog restores nothing");
});
