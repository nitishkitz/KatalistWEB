import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, act } from "react";
import { render, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 01: the real Doorman Ghost Card + useDoorman (DOOR-001..004, 007, 008) and the real web presence
 * hook (PEOP-004). Supabase tables, RPCs and the Realtime channel are recorders.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const state = {};
function reset() {
  Object.assign(state, {
    user: { id: "u1", app_metadata: {} },
    preview: false,
    context: "work",
    contextCalls: [],
    navigations: [],
    rows: [],
    things: [],
    shredded: new Set(),
    rpcs: [],
    doormanReads: 0,
    localGhost: null,
    localDismissed: [],
    channels: [],
    removed: [],
  });
}
reset();
const sessions = new WeakMap();
mock.module("@/hooks/useSession", {
  namedExports: {
    useSession: () => {
      const key = state.user ?? state;
      if (!sessions.has(key)) sessions.set(key, { user: state.user, session: state.user ? { user: state.user } : null });
      return sessions.get(key);
    },
  },
});
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => state.preview, isPreviewMode: () => state.preview, demoEnabled: () => state.preview } });
const setContext = (c) => state.contextCalls.push(c);
mock.module("@/features/context/use-app-context", { namedExports: { useAppContext: () => ({ context: state.context, setContext }) } });
const stableNavigate = (o) => state.navigations.push(o);
mock.module("@tanstack/react-router", { namedExports: { useNavigate: () => stableNavigate } });
mock.module("@/features/things/local-state", {
  namedExports: { getGhostCandidate: () => state.localGhost, dismissGhost: (id) => state.localDismissed.push(id) },
});
mock.module("@/features/things/use-local-version", { namedExports: { useLocalVersion: () => 0 } });
mock.module("@/features/things/personal-shred", { namedExports: { fetchPersonalShred: async () => ({ thingIds: state.shredded }) } });
mock.module("@/features/demo/seed", { namedExports: { DEMO_ONLINE_IDS: new Set(["demo-arjun", "demo-kavya"]) } });

function fakeChannel(name, opts) {
  const ch = { name, opts, handlers: [], tracked: [], subscribeCb: null, presence: {} };
  ch.on = (type, filter, cb) => (ch.handlers.push({ type, filter, cb }), ch);
  ch.subscribe = (cb) => ((ch.subscribeCb = cb), ch);
  ch.track = async (payload) => ch.tracked.push(payload);
  ch.presenceState = () => ch.presence;
  return ch;
}
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      from: (table) => {
        const filters = [];
        const b = {};
        b.select = () => b;
        b.is = (c, v) => (filters.push(["is", c, v]), b);
        b.in = (c, v) => (filters.push(["in", c, v]), b);
        b.then = (resolve) => {
          if (table === "doorman_state") {
            state.doormanReads += 1;
            // The RLS-backed query already filters dismissed rows (is dismissed_at null).
            const rows = state.rows.filter((r) => !filters.some(([op, c, v]) => op === "is" && c === "dismissed_at" && v === null && r.dismissed_at));
            return resolve({ data: rows, error: null });
          }
          if (table === "things") {
            const ids = filters.find(([op]) => op === "in")?.[2] ?? [];
            return resolve({ data: state.things.filter((t) => ids.includes(t.id)), error: null });
          }
          return resolve({ data: [], error: null });
        };
        return b;
      },
      rpc: async (name, args) => (state.rpcs.push([name, args]), { data: null, error: null }),
      channel: (name, opts) => {
        const ch = fakeChannel(name, opts);
        state.channels.push(ch);
        return ch;
      },
      removeChannel: async (ch) => state.removed.push(ch.name),
    },
  },
});

const { GhostCard } = await import("@/features/doorman/GhostCard");
const { usePresence } = await import("@/features/people/presence");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let qc;
let invalidated;
async function mountGhost() {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  invalidated = [];
  const original = qc.invalidateQueries.bind(qc);
  qc.invalidateQueries = (f) => (invalidated.push(JSON.stringify(f?.queryKey)), original(f));
  await act(async () => {
    render(h(QueryClientProvider, { client: qc }, h(GhostCard)));
  });
  await act(async () => sleep(10));
}
const row = (thing_id, over = {}) => ({ id: `ds-${thing_id}`, thing_id, dismissed_at: null, snoozed_until: null, breakthrough_reason: "due_soon", ...over });
beforeEach(() => {
  reset();
  localStorage.clear();
});
afterEach(() => cleanup());

test("DOOR-001: an open doorman_state row for a Thing in the other context shows a Ghost Card and marks it presented", async () => {
  state.rows = [row("t-home")];
  state.things = [{ id: "t-home", title: "Pay school fees", context: "home" }];
  await mountGhost();
  await waitFor(() => assert.ok(screen.getByText("Pay school fees")));
  assert.ok(screen.getByText("HOME BREAKTHROUGH"));
  assert.deepEqual(state.rpcs, [["doorman_mark_presented", { p_thing_id: "t-home" }]]);
});

test("DOOR-002: 'Switch context' switches to the Thing's context and opens Court", async () => {
  state.rows = [row("t-home")];
  state.things = [{ id: "t-home", title: "Pay school fees", context: "home" }];
  await mountGhost();
  await waitFor(() => screen.getByRole("button", { name: "Switch context" }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Switch context" })));
  assert.deepEqual(state.contextCalls, ["home"]);
  assert.deepEqual(state.navigations, [{ to: "/" }]);
});

test("DOOR-003: 'Later' snoozes the breakthrough for one hour and refreshes the doorman query", async () => {
  state.rows = [row("t-home")];
  state.things = [{ id: "t-home", title: "Pay school fees", context: "home" }];
  await mountGhost();
  await waitFor(() => screen.getByRole("button", { name: "Later" }));
  const before = Date.now();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Later" })));
  await act(async () => sleep(10));
  const [name, args] = state.rpcs.find(([n]) => n === "snooze_breakthrough");
  assert.equal(name, "snooze_breakthrough");
  assert.equal(args.p_thing_id, "t-home");
  const delta = new Date(args.p_snoozed_until).getTime() - before;
  assert.ok(delta > 59 * 60_000 && delta <= 61 * 60_000, String(delta));
  assert.ok(invalidated.includes(JSON.stringify(["doorman"])));
});

test("DOOR-004: Things in the current context, shredded Things and rows snoozed into the future never show", async () => {
  state.rows = [row("t-work"), row("t-shred"), row("t-later", { snoozed_until: new Date(Date.now() + 3_600_000).toISOString() }), row("t-gone", { dismissed_at: "2026-12-01T00:00:00Z" })];
  state.things = [
    { id: "t-work", title: "Same context", context: "work" },
    { id: "t-shred", title: "Shredded", context: "home" },
    { id: "t-later", title: "Snoozed", context: "home" },
    { id: "t-gone", title: "Dismissed", context: "home" },
  ];
  state.shredded = new Set(["t-shred"]);
  await mountGhost();
  await act(async () => sleep(20));
  assert.ok(!document.querySelector("aside"));
  assert.equal(state.rpcs.length, 0);
});

test("DOOR-004: with the web Doorman switch off the doorman query does not run and no card shows", async () => {
  localStorage.setItem("katalist.doorman_enabled", "0");
  state.rows = [row("t-home")];
  state.things = [{ id: "t-home", title: "Pay school fees", context: "home" }];
  await mountGhost();
  assert.equal(state.doormanReads, 0);
  assert.ok(!document.querySelector("aside"));
});

test("DOOR-007: a demo session shows the local fixture Ghost Card and 'Later' dismisses it locally", async () => {
  state.preview = true;
  state.localGhost = { id: "demo-t1", title: "Book the vet", context: "home" };
  await mountGhost();
  assert.ok(screen.getByText("Book the vet"));
  assert.equal(state.doormanReads, 0);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Later" })));
  await act(async () => sleep(10));
  assert.deepEqual(state.localDismissed, ["demo-t1"]);
  assert.equal(state.rpcs.length, 0);
});

test("DOOR-008: the Ghost Card is announced to assistive technology and both actions are keyboard buttons", async () => {
  state.preview = true;
  state.localGhost = { id: "demo-t1", title: "Book the vet", context: "home" };
  await mountGhost();
  const card = document.querySelector("aside");
  for (const name of ["Switch context", "Later"]) assert.equal(screen.getByRole("button", { name }).tagName, "BUTTON");
  const live = card.getAttribute("aria-live") || ["status", "alert"].includes(card.getAttribute("role") ?? "");
  const labelled = card.hasAttribute("aria-label") || card.hasAttribute("aria-labelledby");
  assert.ok(live || labelled, "an unlabelled <aside> is neither announced nor findable as a named landmark");
});

// ── Presence ────────────────────────────────────────────────────────────────────────────────────

let online;
function PresenceProbe() {
  online = usePresence();
  return null;
}

test("PEOP-004: a signed-in client joins presence:team keyed by its profile id, tracks itself, and sees the synced set", async () => {
  let utils;
  await act(async () => {
    utils = render(h(PresenceProbe));
  });
  assert.equal(state.channels.length, 1);
  const ch = state.channels[0];
  assert.equal(ch.name, "presence:team");
  assert.deepEqual(ch.opts, { config: { presence: { key: "u1" } } });
  await act(async () => ch.subscribeCb("SUBSCRIBED"));
  assert.equal(ch.tracked.length, 1);
  ch.presence = { u1: [{}], u2: [{}] };
  await act(async () => ch.handlers.find((x) => x.type === "presence").cb());
  assert.deepEqual([...online].sort(), ["u1", "u2"]);
  utils.unmount();
  assert.deepEqual(state.removed, ["presence:team"]);
});

test("PEOP-004: signed out or in a demo session no channel is opened; demo uses the seeded roster", async () => {
  state.user = null;
  await act(async () => {
    render(h(PresenceProbe));
  });
  assert.equal(state.channels.length, 0);
  cleanup();
  state.user = { id: "demo-priya", app_metadata: { provider: "demo" } };
  state.preview = true;
  await act(async () => {
    render(h(PresenceProbe));
  });
  assert.equal(state.channels.length, 0);
  assert.deepEqual([...online].sort(), ["demo-arjun", "demo-kavya"]);
});
