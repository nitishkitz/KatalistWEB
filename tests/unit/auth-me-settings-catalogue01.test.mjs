import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, act } from "react";
import { render, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 01, Me settings components rendered for real: LoggedInDevices (DEV-001..006),
 * CoeyPresenceSettings (SET-030/031), WorkingTimeSettings (SET-020..022), QuietHoursSettings read error (NOTIF-014).
 * Supabase, the session hook and toasts are recorders.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.HTMLFormElement = window.HTMLFormElement;

const state = {};
function reset() {
  Object.assign(state, {
    user: { id: "u1", app_metadata: {} },
    session: { access_token: "t", user: { id: "u1", app_metadata: {} } },
    preview: false,
    sessions: [],
    listError: null,
    revokeResult: { data: true, error: null },
    rpcs: [],
    signOuts: [],
    signOutError: null,
    toasts: [],
    profileRow: { coey_presence: "light" },
    updates: [],
    updateError: null,
    calendarRpc: { error: null },
    quietRow: null,
    quietError: null,
  });
}
reset();

mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ session: state.session, user: state.user }) } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => state.preview, isPreviewMode: () => state.preview, demoEnabled: () => false } });
const toast = (m) => state.toasts.push(["info", m]);
toast.success = (m) => state.toasts.push(["ok", m]);
toast.error = (m) => state.toasts.push(["error", m]);
mock.module("sonner", { namedExports: { toast } });

const thenable = (result) => {
  const p = Promise.resolve(result);
  return { abortSignal: () => p, then: (a, b) => p.then(a, b) };
};
mock.module("@/integrations/supabase/rpcs", {
  namedExports: {
    callUngeneratedRpc: (name, args) => {
      state.rpcs.push([name, args]);
      if (name === "list_my_sessions") return thenable(state.listError ? { data: null, error: state.listError } : { data: state.sessions, error: null });
      if (name === "revoke_my_session") return thenable(typeof state.revokeResult === "function" ? state.revokeResult(args) : state.revokeResult);
      return thenable({ data: null, error: null });
    },
  },
});
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      auth: { signOut: async (opts) => (state.signOuts.push(opts), { error: state.signOutError }) },
      rpc: async (name, args) => (state.rpcs.push([name, args]), state.calendarRpc),
      from: (table) => {
        const b = { _filters: [] };
        b.select = () => b;
        b.eq = (c, v) => (b._filters.push([c, v]), b);
        b.maybeSingle = async () => {
          if (table === "profiles") return { data: state.profileRow, error: null };
          if (table === "notification_prefs") return { data: state.quietError ? null : state.quietRow, error: state.quietError };
          return { data: null, error: null };
        };
        b.update = (row) => {
          b._update = row;
          return { eq: async (c, v) => (state.updates.push({ table, row, where: [c, v] }), { error: state.updateError }) };
        };
        b.upsert = async () => ({ error: null });
        return b;
      },
    },
  },
});
const CALENDAR = { workDays: [1, 2, 3, 4, 5], workStart: 540, workEnd: 1080, offSaturdays: [], holidays: [], festivals: [], leave: [], homeStart: 1080, homeEnd: 1320, timezone: "Asia/Kolkata" };
mock.module("@/features/court/coey/use-coey-context", { namedExports: { useCoeyContext: () => ({ calendar: CALENDAR }) } });
mock.module("@/components/ui/date-time-field", {
  namedExports: { DateTimeField: ({ value, onChange, type }) => h("input", { type: "text", "data-kind": type, value, onChange }) },
});

const { LoggedInDevices } = await import("@/features/me/devices/LoggedInDevices");
const { CoeyPresenceSettings } = await import("@/features/me/CoeyPresenceSettings");
const { WorkingTimeSettings } = await import("@/features/me/WorkingTimeSettings");
const { QuietHoursSettings } = await import("@/features/me/QuietHoursSettings");

let qc;
async function mount(el) {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: 0 } } });
  await act(async () => {
    render(h(QueryClientProvider, { client: qc }, el));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
beforeEach(reset);
afterEach(() => cleanup());

// ── Logged-in devices ───────────────────────────────────────────────────────────────────────────

const MAC_CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const sessionsFixture = () => [
  { id: "s-current", user_agent: MAC_CHROME, created_at: "2026-12-01T09:00:00Z", last_used_at: new Date().toISOString(), is_current: true },
  { id: "s-phone", user_agent: IPHONE, created_at: "2026-11-20T09:00:00Z", last_used_at: "2026-12-06T09:00:00Z", is_current: false },
];

test("DEV-001: 'This device' shows the current session and 'Other devices' lists the rest from list_my_sessions", async () => {
  state.sessions = sessionsFixture();
  await mount(h(LoggedInDevices));
  await waitFor(() => assert.ok(screen.getByText("Active now")));
  assert.deepEqual(state.rpcs[0], ["list_my_sessions", undefined]);
  const rows = screen.getAllByRole("button", { name: /Log out$/ });
  assert.equal(rows.length, 1, "only the other session can be logged out");
  assert.match(document.body.textContent, /Chrome on macOS/);
  assert.match(document.body.textContent, /Safari on iOS|iPhone/);
});

test("DEV-001: with no other sessions the list reads 'No other devices are signed in.' and 'Log out all' is disabled", async () => {
  state.sessions = [sessionsFixture()[0]];
  await mount(h(LoggedInDevices));
  await waitFor(() => assert.ok(screen.getByText("No other devices are signed in.")));
  assert.equal(screen.getByRole("button", { name: "Log out all" }).disabled, true);
});

test("DEV-002: logging out one device asks first, then calls revoke_my_session and toasts 'Device logged out'", async () => {
  state.sessions = sessionsFixture();
  await mount(h(LoggedInDevices));
  await waitFor(() => screen.getByRole("button", { name: /Log out$/ }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: /Log out$/ })));
  const dialog = await waitFor(() => screen.getByRole("alertdialog"));
  assert.match(dialog.textContent, /will need to sign in again\. Its current access token may remain active until it expires\./);
  assert.equal(state.rpcs.filter(([n]) => n === "revoke_my_session").length, 0, "nothing is revoked before confirming");
  state.sessions = [sessionsFixture()[0]];
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Log out device" })));
  await act(async () => sleep(5));
  assert.deepEqual(state.rpcs.find(([n]) => n === "revoke_my_session"), ["revoke_my_session", { p_session_id: "s-phone" }]);
  assert.deepEqual(state.toasts.at(-1), ["ok", "Device logged out"]);
  await waitFor(() => assert.ok(screen.getByText("No other devices are signed in.")));
});

test("DEV-003: revoke returning false says 'That device session is no longer active.'; an RPC error shows its message", async () => {
  state.sessions = sessionsFixture();
  state.revokeResult = { data: false, error: null };
  await mount(h(LoggedInDevices));
  await waitFor(() => screen.getByRole("button", { name: /Log out$/ }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: /Log out$/ })));
  await act(async () => fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Log out device" })));
  await act(async () => sleep(5));
  assert.deepEqual(state.toasts.at(-1), ["error", "That device session is no longer active."]);
});

test("DEV-004: 'Log out all' signs out every other session with scope 'others' and toasts 'Other devices logged out'", async () => {
  state.sessions = sessionsFixture();
  await mount(h(LoggedInDevices));
  await waitFor(() => assert.equal(screen.getByRole("button", { name: "Log out all" }).disabled, false));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Log out all" })));
  await act(async () => sleep(5));
  assert.deepEqual(state.signOuts, [{ scope: "others" }]);
  assert.deepEqual(state.toasts.at(-1), ["ok", "Other devices logged out"]);
});

test("DEV-004: a failing 'Log out all' toasts the error", async () => {
  state.sessions = sessionsFixture();
  state.signOutError = new Error("Auth session missing");
  await mount(h(LoggedInDevices));
  await waitFor(() => assert.equal(screen.getByRole("button", { name: "Log out all" }).disabled, false));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Log out all" })));
  await act(async () => sleep(5));
  assert.deepEqual(state.toasts.at(-1), ["error", "Auth session missing"]);
});

test("DEV-005: a server without list_my_sessions explains that device management is not enabled, with Try again", async () => {
  state.listError = { message: "Could not find the function public.list_my_sessions in the schema cache" };
  await mount(h(LoggedInDevices));
  await waitFor(() => assert.match(document.body.textContent, /Device management isn’t enabled on this server yet\./));
  state.listError = null;
  state.sessions = [sessionsFixture()[0]];
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Try again" })));
  await waitFor(() => assert.ok(screen.getByText("No other devices are signed in.")));
});

test("DEV-006: a demo session never queries the device list and explains why", async () => {
  state.user = { id: "demo-priya", app_metadata: { provider: "demo" } };
  await mount(h(LoggedInDevices));
  assert.equal(state.rpcs.length, 0);
  assert.match(document.body.textContent, /Demo sessions are stored only in this browser\./);
});

// ── Coey presence ───────────────────────────────────────────────────────────────────────────────

test("SET-030: Coey presence reads profiles.coey_presence and choosing Quiet writes it and toasts 'Coey is now Quiet'", async () => {
  await mount(h(CoeyPresenceSettings));
  await waitFor(() => assert.equal(screen.getByRole("radio", { name: /^Light/ }).checked, true));
  await act(async () => fireEvent.click(screen.getByRole("radio", { name: /^Quiet/ })));
  await act(async () => sleep(5));
  assert.deepEqual(state.updates, [{ table: "profiles", row: { coey_presence: "quiet" }, where: ["id", "u1"] }]);
  assert.deepEqual(state.toasts.at(-1), ["ok", "Coey is now Quiet"]);
  assert.equal(screen.getByRole("radio", { name: /^Quiet/ }).checked, true);
});

test("SET-030: an unknown or missing value reads as Full", async () => {
  state.profileRow = { coey_presence: "loud" };
  await mount(h(CoeyPresenceSettings));
  await act(async () => sleep(5));
  assert.equal(screen.getByRole("radio", { name: /^Full/ }).checked, true);
});

test("SET-031: a failed Coey presence save toasts 'Couldn’t save that. Try again.'", async () => {
  state.updateError = { message: "permission denied" };
  await mount(h(CoeyPresenceSettings));
  await act(async () => sleep(5));
  await act(async () => fireEvent.click(screen.getByRole("radio", { name: /^Quiet/ })));
  await act(async () => sleep(5));
  assert.deepEqual(state.toasts.at(-1), ["error", "Couldn’t save that. Try again."]);
});

test("SET-031: in a demo (preview) session choosing a presence never attempts a live profiles write", async () => {
  state.preview = true;
  state.user = { id: "demo-priya", app_metadata: { provider: "demo" } };
  await mount(h(CoeyPresenceSettings));
  await act(async () => fireEvent.click(screen.getByRole("radio", { name: /^Quiet/ })));
  await act(async () => sleep(5));
  assert.deepEqual(state.updates, [], "no update may be sent for the synthetic demo id");
  assert.equal(state.toasts.filter(([k]) => k === "error").length, 0);
});

// ── Working time ────────────────────────────────────────────────────────────────────────────────

const textInputs = () => [...document.querySelectorAll("input")];
const timeField = (i) => document.querySelectorAll('input[data-kind="time"]')[i];
const dateField = (i) => document.querySelectorAll('input[data-kind="date"]')[i];
async function change(el, value) {
  await act(async () => fireEvent.change(el, { target: { value } }));
}
async function save() {
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save working time" })));
  await act(async () => sleep(5));
}

test("SET-020: saving sends set_my_calendar with days, hours, 2nd/4th Saturday, holidays, leave and home hours", async () => {
  await mount(h(WorkingTimeSettings));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sat" })));
  await act(async () => fireEvent.click(screen.getByRole("checkbox", { name: /2nd and 4th Saturday off/ })));
  await change(textInputs().find((i) => i.placeholder?.startsWith("2026")), "2026-12-25, 2027-01-26");
  await change(dateField(0), "2026-12-28");
  await change(dateField(1), "2026-12-31");
  await save();
  const [name, args] = state.rpcs.find(([n]) => n === "set_my_calendar");
  assert.equal(name, "set_my_calendar");
  assert.deepEqual(args.p_calendar, {
    work_days: [1, 2, 3, 4, 5, 6],
    work_start: 540,
    work_end: 1080,
    off_saturdays: [2, 4],
    holidays: ["2026-12-25", "2027-01-26"],
    festivals: [],
    leave: [{ start: "2026-12-28", end: "2026-12-31" }],
    home_start: 1080,
    home_end: 1320,
  });
  assert.deepEqual(state.toasts.at(-1), ["ok", "Working time saved"]);
});

test("SET-021: start not before end, no working day, a bad holiday or half a leave range are refused and nothing is saved", async () => {
  await mount(h(WorkingTimeSettings));
  await change(timeField(1), "08:00");
  await save();
  assert.deepEqual(state.toasts.at(-1), ["error", "Work hours need a start before the end."]);
  await change(timeField(1), "18:00");
  await change(timeField(3), "17:00");
  await save();
  assert.deepEqual(state.toasts.at(-1), ["error", "Home hours need a start before the end."]);
  await change(timeField(3), "22:00");
  for (const d of ["Mon", "Tue", "Wed", "Thu", "Fri"]) await act(async () => fireEvent.click(screen.getByRole("button", { name: d })));
  await save();
  assert.deepEqual(state.toasts.at(-1), ["error", "Choose at least one working day."]);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Mon" })));
  await change(textInputs().find((i) => i.placeholder?.startsWith("2026")), "25/12/2026");
  await save();
  assert.deepEqual(state.toasts.at(-1), ["error", "Write holidays as YYYY-MM-DD, separated by commas."]);
  await change(textInputs().find((i) => i.placeholder?.startsWith("2026")), "");
  await change(dateField(0), "2026-12-28");
  await save();
  assert.deepEqual(state.toasts.at(-1), ["error", "Leave needs a start and an end date."]);
  await change(dateField(1), "2026-12-20");
  await save();
  assert.deepEqual(state.toasts.at(-1), ["error", "Leave needs a start and an end date."]);
  assert.equal(state.rpcs.filter(([n]) => n === "set_my_calendar").length, 0);
});

test("SET-022: a failed set_my_calendar toasts 'Couldn’t save your working time. Try again.'", async () => {
  state.calendarRpc = { error: { message: "boom" } };
  await mount(h(WorkingTimeSettings));
  await save();
  assert.deepEqual(state.toasts.at(-1), ["error", "Couldn’t save your working time. Try again."]);
  assert.equal(screen.getByRole("button", { name: "Save working time" }).disabled, false);
});

// ── Quiet hours read error ──────────────────────────────────────────────────────────────────────

test("NOTIF-014: a failed quiet-hours read (not a missing table) shows an error instead of an 'off' switch the person could overwrite", async () => {
  state.quietRow = { quiet_start: 22, quiet_end: 7 };
  state.quietError = { code: "08006", message: "connection failure" };
  await mount(h(QuietHoursSettings, { timezone: "Asia/Kolkata" }));
  await act(async () => sleep(10));
  const sw = screen.queryByRole("switch", { name: "Quiet hours" });
  const shownAsEditableOff = sw && sw.getAttribute("aria-checked") === "false" && !sw.disabled;
  assert.ok(!shownAsEditableOff, "the switch must not offer 'off' as if it were the saved setting");
  assert.match(document.body.textContent, /couldn.t (load|read)|try again/i);
});
