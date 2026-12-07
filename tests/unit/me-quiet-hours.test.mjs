import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Me → Notifications → Quiet hours. The rule lives in the person's
 * notification_prefs row (quiet_start / quiet_end, whole hours). No row,
 * or start = end, means off. The table has no delete policy, so Off is an
 * upsert with both hours 0 (the server reads start = end as never quiet).
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.HTMLFormElement = window.HTMLFormElement;

let prefsRow = null;
let readError = null;
let writeError = null;
const upserts = [];
mock.module("@/integrations/supabase/client", {
  namedExports: { supabase: {
    from: (table) => {
      assert.equal(table, "notification_prefs");
      const b = {
        select: () => b,
        eq: () => b,
        maybeSingle: async () => ({ data: readError ? null : prefsRow, error: readError }),
        upsert: async (row, opts) => { upserts.push({ row, opts }); if (!writeError) prefsRow = row; return { error: writeError }; },
        delete: () => { throw new Error("quiet hours must never delete the row"); },
      };
      return b;
    },
  } },
});
mock.module("@/hooks/useSession", {
  namedExports: { useSession: () => ({ session: { access_token: "t" }, user: { id: "u1", app_metadata: {} } }), DEMO_PERSONAS: [], getStoredDemoSession: () => null },
});
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => false, isPreviewMode: () => false, demoEnabled: false } });
const toasts = [];
mock.module("sonner", { namedExports: { toast: { success: (m) => toasts.push(["ok", m]), error: (m) => toasts.push(["error", m]) } } });

const { QuietHoursSettings } = await import("@/features/me/QuietHoursSettings");
const { quietWindowFromRow, quietRow, formatHour } = await import("@/features/me/use-quiet-hours");

async function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: 0 } } });
  await act(async () => { render(h(QueryClientProvider, { client: qc }, h(QuietHoursSettings, { timezone: "Asia/Kolkata" }))); });
  await waitFor(() => assert.equal(screen.getByRole("switch", { name: "Quiet hours" }).disabled, false));
}

beforeEach(() => { prefsRow = null; readError = null; writeError = null; upserts.length = 0; toasts.length = 0; });
afterEach(() => cleanup());

test("no row, or start = end, means no quiet window", () => {
  assert.equal(quietWindowFromRow(null), null);
  assert.equal(quietWindowFromRow({ quiet_start: 0, quiet_end: 0 }), null);
  assert.deepEqual(quietWindowFromRow({ quiet_start: 22, quiet_end: 7 }), { start: 22, end: 7 });
  assert.equal(quietWindowFromRow({ quiet_start: 24, quiet_end: 7 }), null);
  const off = quietRow("u1", null);
  assert.equal(off.quiet_start, 0);
  assert.equal(off.quiet_end, 0);
  assert.deepEqual([formatHour(0), formatHour(9), formatHour(12), formatHour(21)], ["12 am", "9 am", "12 pm", "9 pm"]);
});

test("with no row quiet hours show as off", async () => {
  await mount();
  assert.equal(screen.getByRole("switch", { name: "Quiet hours" }).getAttribute("aria-checked"), "false");
  assert.ok(!screen.queryByLabelText("From"));
  assert.match(document.body.textContent, /in Asia\/Kolkata/);
});

test("turning on saves 9 pm to 8 am and shows the hours", async () => {
  await mount();
  await act(async () => { fireEvent.click(screen.getByRole("switch", { name: "Quiet hours" })); });
  await waitFor(() => assert.equal(upserts.length, 1));
  assert.equal(upserts[0].row.profile_id, "u1");
  assert.equal(upserts[0].row.quiet_start, 21);
  assert.equal(upserts[0].row.quiet_end, 8);
  assert.deepEqual(upserts[0].opts, { onConflict: "profile_id" });
  await waitFor(() => assert.equal(screen.getByLabelText("From").value, "21"));
  assert.equal(screen.getByLabelText("Until").value, "8");
});

test("changing an hour saves the new window", async () => {
  prefsRow = { quiet_start: 21, quiet_end: 8 };
  await mount();
  await act(async () => { fireEvent.change(screen.getByLabelText("Until"), { target: { value: "6" } }); });
  await waitFor(() => assert.equal(upserts.length, 1));
  assert.equal(upserts[0].row.quiet_start, 21);
  assert.equal(upserts[0].row.quiet_end, 6);
});

test("the same start and end hour is refused", async () => {
  prefsRow = { quiet_start: 21, quiet_end: 8 };
  await mount();
  await act(async () => { fireEvent.change(screen.getByLabelText("Until"), { target: { value: "21" } }); });
  assert.equal(upserts.length, 0);
  assert.deepEqual(toasts.at(-1), ["error", "Choose different start and end hours."]);
});

test("turning off upserts start = end = 0 and never deletes", async () => {
  prefsRow = { quiet_start: 22, quiet_end: 7 };
  await mount();
  assert.equal(screen.getByRole("switch", { name: "Quiet hours" }).getAttribute("aria-checked"), "true");
  await act(async () => { fireEvent.click(screen.getByRole("switch", { name: "Quiet hours" })); });
  await waitFor(() => assert.equal(upserts.length, 1));
  assert.equal(upserts[0].row.quiet_start, 0);
  assert.equal(upserts[0].row.quiet_end, 0);
  await waitFor(() => assert.equal(screen.getByRole("switch", { name: "Quiet hours" }).getAttribute("aria-checked"), "false"));
});

test("without the table the editor says it is not available and stays disabled", async () => {
  readError = { code: "42P01", message: "relation \"public.notification_prefs\" does not exist" };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await act(async () => { render(h(QueryClientProvider, { client: qc }, h(QuietHoursSettings, {}))); });
  await waitFor(() => assert.match(document.body.textContent, /Quiet hours aren’t available yet/));
  assert.equal(screen.getByRole("switch", { name: "Quiet hours" }).disabled, true);
});

test("a failed save says so and keeps the old setting", async () => {
  writeError = { code: "42501", message: "permission denied" };
  await mount();
  await act(async () => { fireEvent.click(screen.getByRole("switch", { name: "Quiet hours" })); });
  await waitFor(() => assert.equal(toasts.at(-1)?.[0], "error"));
  assert.equal(screen.getByRole("switch", { name: "Quiet hours" }).getAttribute("aria-checked"), "false");
});
