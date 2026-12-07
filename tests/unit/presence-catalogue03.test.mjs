// Catalogue 03 · the real web presence hook (src/features/people/presence.ts)
// over a recorded Supabase Realtime channel: reference counting and removal
// (TEAM-007), channel privacy (TEAM-009) and error/timeout handling
// (TEAM-010). Nothing leaves the process.
import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock } from "node:test";
import { createElement as h, act } from "react";
import { render, cleanup } from "@testing-library/react";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const U1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const U2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const U3 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const state = { user: { id: U1 }, channels: [], removed: [] };
const sessions = new Map();
mock.module("@/hooks/useSession", {
  namedExports: {
    useSession: () => {
      const key = state.user?.id ?? "none";
      if (!sessions.has(key)) sessions.set(key, { user: state.user, session: state.user ? { user: state.user } : null });
      return sessions.get(key);
    },
  },
});
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => false, isPreviewMode: () => false, demoEnabled: false } });
mock.module("@/features/demo/seed", { namedExports: { DEMO_ONLINE_IDS: new Set() } });

function fakeChannel(name, opts) {
  const ch = { name, opts, handlers: [], tracked: [], subscribeCb: null, presence: {}, removed: false };
  ch.on = (type, filter, cb) => (ch.handlers.push({ type, filter, cb }), ch);
  ch.subscribe = (cb) => ((ch.subscribeCb = cb), ch);
  ch.track = async (payload) => ch.tracked.push(payload);
  ch.presenceState = () => ch.presence;
  return ch;
}
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      channel: (name, opts) => { const ch = fakeChannel(name, opts); state.channels.push(ch); return ch; },
      removeChannel: async (ch) => { ch.removed = true; state.removed.push(ch); },
    },
  },
});

const { usePresence } = await import("@/features/people/presence");

const seen = {};
function Probe({ name }) {
  seen[name] = usePresence();
  return null;
}
function reset() {
  state.user = { id: U1 };
  state.channels.length = 0;
  state.removed.length = 0;
  for (const k of Object.keys(seen)) delete seen[k];
}
const sync = (ch, ids) => act(async () => {
  ch.presence = Object.fromEntries(ids.map((id) => [id, [{ online_at: "2026-12-07T09:00:00Z" }]]));
  for (const x of ch.handlers.filter((x) => x.type === "presence" && x.filter?.event === "sync")) x.cb();
});
const status = (ch, s) => act(async () => { ch.subscribeCb?.(s); });
const ids = (set) => [...set].sort();

test("TEAM-007: presence:team is keyed by the profile id, tracks on SUBSCRIBED, and every consumer shares one channel", async () => {
  reset();
  try {
    await act(async () => { render(h("div", null, h(Probe, { name: "a" }), h(Probe, { name: "b" }))); });
    assert.equal(state.channels.length, 1, "two consumers opened two channels");
    const ch = state.channels[0];
    assert.equal(ch.name, "presence:team");
    assert.equal(ch.opts?.config?.presence?.key, U1);
    await status(ch, "SUBSCRIBED");
    assert.equal(ch.tracked.length, 1, "the client tracks itself once subscribed");
    await sync(ch, [U1, U2]);
    assert.deepEqual(ids(seen.a), [U1, U2]);
    assert.deepEqual(ids(seen.b), [U1, U2]);
    await sync(ch, [U1]);
    assert.deepEqual(ids(seen.a), [U1], "a person who leaves is dropped without a reload");
  } finally { cleanup(); }
});

test("TEAM-007: the channel stays while any consumer is mounted and is removed (set cleared) when the last one leaves", async () => {
  reset();
  let first; let second;
  try {
    await act(async () => { first = render(h(Probe, { name: "a" })); });
    await act(async () => { second = render(h(Probe, { name: "b" })); });
    assert.equal(state.channels.length, 1);
    const ch = state.channels[0];
    await sync(ch, [U1, U2]);
    await act(async () => { first.unmount(); });
    assert.equal(state.removed.length, 0, "the channel was removed while a consumer is still mounted");
    assert.deepEqual(ids(seen.b), [U1, U2], "the remaining consumer keeps the live set");
    await act(async () => { second.unmount(); });
    assert.deepEqual(state.removed.map((c) => c.name), ["presence:team"], "the last consumer leaving removes the channel");
    await act(async () => { render(h(Probe, { name: "c" })); });
    assert.equal(state.channels.length, 2, "a later consumer opens a fresh channel");
    assert.deepEqual(ids(seen.c), [], "the previous online set is not carried over");
  } finally { cleanup(); }
});

test("TEAM-007: signing out removes the channel and clears the set; signing in as another account opens one keyed by the new id", async () => {
  reset();
  try {
    const tree = () => h("div", null, h(Probe, { name: "a" }), h(Probe, { name: "b" }));
    let ui;
    await act(async () => { ui = render(tree()); });
    const ch = state.channels[0];
    await sync(ch, [U1, U2]);
    state.user = null;
    await act(async () => { ui.rerender(tree()); });
    assert.equal(ch.removed, true, "sign-out leaves the presence channel open");
    assert.deepEqual(ids(seen.a), [], "sign-out keeps the old online set");
    assert.equal(state.channels.length, 1, "no channel is opened while signed out");
    state.user = { id: U3 };
    await act(async () => { ui.rerender(tree()); });
    assert.equal(state.channels.length, 2);
    assert.equal(state.channels[1].opts?.config?.presence?.key, U3, "the new channel is keyed by the new account");
    state.user = { id: U2 };
    await act(async () => { ui.rerender(tree()); });
    assert.equal(state.channels[1].removed, true, "switching accounts leaves the previous account's channel open");
    assert.equal(state.channels.at(-1).opts?.config?.presence?.key, U2);
  } finally { cleanup(); }
});

test("TEAM-009: the presence channel is opened as a private (authorised) channel, not a public app-wide one (B-S15)", async () => {
  reset();
  try {
    await act(async () => { render(h(Probe, { name: "a" })); });
    const ch = state.channels[0];
    assert.equal(ch.opts?.config?.private, true, `presence:team is opened without config.private, so every signed-in user can read and spoof it (opts: ${JSON.stringify(ch.opts)})`);
  } finally { cleanup(); }
});

for (const failure of ["CHANNEL_ERROR", "TIMED_OUT"]) {
  test(`TEAM-010: after ${failure} the online set is cleared instead of staying stale (B-W-B4)`, async () => {
    reset();
    try {
      await act(async () => { render(h(Probe, { name: "a" })); });
      const ch = state.channels[0];
      await status(ch, "SUBSCRIBED");
      await sync(ch, [U1, U2]);
      assert.deepEqual(ids(seen.a), [U1, U2]);
      await status(ch, failure);
      assert.equal(seen.a.has(U2), false, `Bala still shows online after ${failure}: ${ids(seen.a)}`);
    } finally { cleanup(); }
  });
}
