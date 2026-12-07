import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement as h, act } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 07 XC-SESS-004 (web part): the session expired, then a Me setting is changed
 * (Working time, Quiet hours, Coey presence). The control returns to its saved value and a
 * sign-in message shows. Real settings components; Supabase answers every write with the error
 * supabase-js raises for an expired token (PGRST301, HTTP 401). Same recorder approach as
 * tests/unit/auth-me-settings-catalogue01.test.mjs.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.HTMLFormElement = window.HTMLFormElement;

const expired = () => Object.assign(new Error("JWT expired"), { code: "PGRST301", details: null, hint: null, status: 401 });
const state = {};
function reset() {
  Object.assign(state, {
    toasts: [], writes: [],
    profileRow: { coey_presence: "light" },
    quietRow: { quiet_start: 22, quiet_end: 7 },
  });
}
reset();

mock.module("@/hooks/useSession", {
  namedExports: { useSession: () => ({ session: { access_token: "t", user: { id: "u1", app_metadata: {} } }, user: { id: "u1", app_metadata: {} } }), getStoredDemoSession: () => null, DEMO_PERSONAS: [] },
});
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => false, isPreviewMode: () => false, demoEnabled: () => false } });
const toast = (m) => state.toasts.push(["info", m]);
toast.success = (m) => state.toasts.push(["ok", m]);
toast.error = (m) => state.toasts.push(["error", m]);
mock.module("sonner", { namedExports: { toast } });
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      rpc: async (name, args) => { state.writes.push(["rpc", name, args]); return { data: null, error: expired() }; },
      from: (table) => {
        const b = {};
        b.select = () => b;
        b.eq = () => b;
        b.maybeSingle = async () => {
          if (table === "profiles") return { data: state.profileRow, error: null };
          if (table === "notification_prefs") return { data: state.quietRow, error: null };
          return { data: null, error: null };
        };
        b.update = (row) => ({ eq: async () => { state.writes.push(["update", table, row]); return { error: expired() }; } });
        b.upsert = async (row) => { state.writes.push(["upsert", table, row]); return { error: expired() }; };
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

const { CoeyPresenceSettings } = await import("@/features/me/CoeyPresenceSettings");
const { WorkingTimeSettings } = await import("@/features/me/WorkingTimeSettings");
const { QuietHoursSettings } = await import("@/features/me/QuietHoursSettings");

let qc;
async function mount(el) {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: 0 } } });
  await act(async () => { render(h(QueryClientProvider, { client: qc }, el)); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
beforeEach(reset);
afterEach(() => { cleanup(); qc?.clear(); });

const lastError = () => state.toasts.filter(([k]) => k === "error").at(-1)?.[1] ?? "";
function assertSignInMessage() {
  const m = lastError();
  assert.ok(m, "an error message is shown");
  assert.match(m, /sign in/i, `expected a sign-in message, got "${m}"`);
  assert.doesNotMatch(m, /jwt/i, "the raw token error is never shown");
}

test("XC-SESS-004: Coey presence: with an expired session the choice returns to the saved value and asks to sign in", async () => {
  await mount(h(CoeyPresenceSettings));
  await waitFor(() => assert.equal(screen.getByRole("radio", { name: /^Light/ }).checked, true));
  await act(async () => fireEvent.click(screen.getByRole("radio", { name: /^Quiet/ })));
  await act(async () => sleep(10));
  assert.deepEqual(state.writes.map((w) => w.slice(0, 2)), [["update", "profiles"]], "the write was attempted");
  assert.equal(screen.getByRole("radio", { name: /^Light/ }).checked, true, "the saved value (Light) is shown again");
  assert.equal(screen.getByRole("radio", { name: /^Quiet/ }).checked, false);
  assertSignInMessage();
});

test("XC-SESS-004: Quiet hours: with an expired session the switch returns to its saved value and asks to sign in", async () => {
  await mount(h(QuietHoursSettings, { timezone: "Asia/Kolkata" }));
  const sw = () => screen.getByRole("switch", { name: "Quiet hours" });
  await waitFor(() => assert.equal(sw().disabled, false));
  assert.equal(sw().getAttribute("aria-checked"), "true", "saved as on (10 pm to 7 am)");
  await act(async () => fireEvent.click(sw()));
  await act(async () => sleep(10));
  assert.deepEqual(state.writes.map((w) => w.slice(0, 2)), [["upsert", "notification_prefs"]], "the write was attempted");
  assert.equal(sw().getAttribute("aria-checked"), "true", "the switch shows the saved value again");
  assertSignInMessage();
});

test("XC-SESS-004: Working time: with an expired session nothing claims to be saved and the person is asked to sign in", async () => {
  await mount(h(WorkingTimeSettings));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sat" })));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save working time" })));
  await act(async () => sleep(10));
  assert.equal(state.writes[0]?.[1], "set_my_calendar", "the save was attempted");
  assert.equal(state.toasts.some(([k]) => k === "ok"), false, "no 'Working time saved'");
  assertSignInMessage();
});
