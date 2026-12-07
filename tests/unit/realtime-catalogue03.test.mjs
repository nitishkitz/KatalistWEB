import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, useState, useEffect } from "react";
import { act } from "react";
import { render, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";

/**
 * Catalogue 03 RT-006 / RT-011 (web): the app-level realtime owner
 * (src/features/realtime/RealtimeInvalidationProvider.tsx) over a scripted
 * Supabase channel. RT-006: a dead channel (CHANNEL_ERROR, TIMED_OUT, CLOSED)
 * is recorded and shown as "live updates paused". RT-011: screens backed by
 * tables that are not in the realtime publication still refresh on focus.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
console.info = () => {}; // telemetry's console sink

const ME = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const LIST = "11111111-1111-4111-8111-111111111111";

let testSession = { loading: true, session: null };
const sessionListeners = new Set();
function setTestSession(next) { testSession = next; for (const l of sessionListeners) l(); }
function useSessionMock() {
  const [s, setS] = useState(testSession);
  useEffect(() => { const l = () => setS(testSession); sessionListeners.add(l); return () => sessionListeners.delete(l); }, []);
  return s;
}
mock.module("@/hooks/useSession", { namedExports: { useSession: useSessionMock } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: (s) => s?.user?.app_metadata?.provider === "demo" } });
mock.module("@/features/things/personal-shred", { namedExports: { invalidatePersonalSurfaces: async () => {} } });

let channels = [];
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      channel: (name) => {
        const ch = { name, handlers: [] };
        ch.on = (_t, filter, cb) => (ch.handlers.push({ filter, cb }), ch);
        ch.subscribe = (cb) => { ch.statusCb = cb; cb?.("SUBSCRIBED"); return ch; };
        ch.status = (s, err) => ch.statusCb?.(s, err);
        channels.push(ch);
        return ch;
      },
      removeChannel: () => {},
    },
  },
});

const { IdentityBoundary } = await import("@/features/realtime/IdentityBoundary");
const { RealtimeInvalidationProvider } = await import("@/features/realtime/RealtimeInvalidationProvider");
const { getRecentTelemetryEvents, clearTelemetryEvents } = await import("@/lib/telemetry");

const live = () => ({ loading: false, session: { user: { id: ME, app_metadata: {} } } });
const settle = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

let qc;
let fetches;
function Observer({ queryKey }) {
  // Fresh forever and no React Query focus refetch: only the provider can refresh it.
  useQuery({ queryKey, queryFn: async () => { const k = JSON.stringify(queryKey); fetches.set(k, (fetches.get(k) ?? 0) + 1); return 1; }, staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false });
  return null;
}
async function mountLive(observedKeys = []) {
  await act(async () => {
    render(h(QueryClientProvider, { client: qc },
      h(IdentityBoundary, null, h(RealtimeInvalidationProvider)),
      ...observedKeys.map((k) => h(Observer, { key: JSON.stringify(k), queryKey: k }))));
  });
  await act(async () => { setTestSession(live()); });
  await settle();
  return channels.find((c) => c.name === "katalist-movement");
}

beforeEach(() => {
  testSession = { loading: true, session: null };
  sessionListeners.clear();
  channels = [];
  fetches = new Map();
  qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, staleTime: 0, retry: false } } });
  clearTelemetryEvents();
});
afterEach(() => { cleanup(); qc.clear(); });

// ── RT-006 ──────────────────────────────────────────────────────────────────
for (const status of ["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"]) {
  test(`RT-006: a ${status} on the live-updates channel is recorded as a realtime failure (B-W-B2)`, async () => {
    const channel = await mountLive();
    assert.ok(channel, "the provider owns one live-updates channel");
    clearTelemetryEvents();
    await act(async () => { channel.status(status, new Error("socket closed")); });
    await settle();
    const realtime = getRecentTelemetryEvents().filter((e) => e.scope === "realtime");
    assert.ok(realtime.some((e) => e.outcome !== "success"), `expected a non-success realtime event for ${status}; got ${JSON.stringify(realtime)}`);
  });

  test(`RT-006: a ${status} shows that live updates are paused (B-W-B2)`, async () => {
    const channel = await mountLive();
    await act(async () => { channel.status(status); });
    await settle();
    assert.match(document.body.textContent ?? "", /live updates (are )?paused/i, "the user is told live updates are paused");
  });
}

test("RT-006: after a dropped channel, the next SUBSCRIBED catches up every screen and clears the paused notice", async () => {
  const channel = await mountLive([["list", LIST]]);
  const before = fetches.get(JSON.stringify(["list", LIST]));
  await act(async () => { channel.status("CHANNEL_ERROR"); });
  await settle();
  await act(async () => { channel.status("SUBSCRIBED"); });
  await settle(250);
  assert.ok(fetches.get(JSON.stringify(["list", LIST])) > before, "the reconnect refreshes the List");
  assert.doesNotMatch(document.body.textContent ?? "", /live updates (are )?paused/i);
  assert.ok(getRecentTelemetryEvents().some((e) => e.category === "realtime_reconnect" && e.outcome === "success"));
});

// ── RT-011 ──────────────────────────────────────────────────────────────────
const UNPUBLISHED = [
  ["contact_requests", [["hub-contact-requests", ME], ["hub-contacts", ME]]],
  ["invitations", [["hub-invitations", ME]]],
  ["hub_files", [["hub-files", LIST, null]]],
  ["bucket_note_links / bucket_note_attachments", [["bucket-note-summaries", ME, "n1,n2"]]],
  ["profiles", [["profile", ME], ["profile-directory"], ["team-members"]]],
];
for (const [table, keys] of UNPUBLISHED) {
  test(`RT-011: screens backed by ${table} (not published to realtime) refresh when the window regains focus`, async () => {
    await mountLive(keys);
    const before = new Map(keys.map((k) => [JSON.stringify(k), fetches.get(JSON.stringify(k)) ?? 0]));
    for (const [k, n] of before) assert.ok(n > 0, `${k} loaded once`);
    await act(async () => { window.dispatchEvent(new window.Event("focus")); });
    await settle(250);
    const stale = keys.map((k) => JSON.stringify(k)).filter((k) => (fetches.get(k) ?? 0) <= before.get(k));
    assert.deepEqual(stale, [], `these ${table} screens did not refresh on focus`);
  });
}
