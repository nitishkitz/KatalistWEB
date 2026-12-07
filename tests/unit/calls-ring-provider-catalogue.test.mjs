import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";

/**
 * Catalogue 03 CALL-012 / 013 / 015 / 016 / 046 and RT-008 (call-rings part):
 * the web incoming-call banner (src/features/calls/CallRingProvider.tsx) with
 * the real call-lobby subscription over a scripted Supabase realtime client.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
// The product reads the bare `sessionStorage` global, as in a browser.
globalThis.sessionStorage = window.sessionStorage;

let session;
const channels = [];
const removed = [];
const reads = [];
const navigations = [];
const ringtone = { starts: 0, stops: 0 };

function makeChannel(name) {
  const ch = { name, handlers: [], subscribeCb: null };
  ch.on = (type, filter, cb) => (ch.handlers.push({ type, filter, cb }), ch);
  ch.subscribe = (cb) => { ch.subscribeCb = cb ?? null; return ch; };
  return ch;
}

mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      channel: (name) => { const ch = makeChannel(name); channels.push(ch); return ch; },
      removeChannel: async (ch) => { removed.push(ch.name); },
      from: (table) => {
        reads.push(table);
        const node = { select: () => node, eq: () => node, gt: () => node, gte: () => node, order: () => node, limit: () => node, maybeSingle: async () => ({ data: null, error: null }), then: (r) => r({ data: [], error: null }) };
        return node;
      },
      auth: { getSession: async () => ({ data: { session: null } }) },
    },
  },
});
mock.module("@/hooks/useSession", { namedExports: { useSession: () => session } });
mock.module("@tanstack/react-router", { namedExports: { useNavigate: () => (opts) => { navigations.push(opts); } } });
mock.module("@/components/katalist/Logo", { namedExports: { Logo: () => h("span", null, "Katalist") } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: ({ name }) => h("span", { "data-avatar": name }) } });
mock.module("@/features/calls/ringtone", {
  namedExports: {
    createRingtone: () => ({ start: () => { ringtone.starts++; }, stop: () => { ringtone.stops++; } }),
    unlockAudio: () => {},
  },
});

const { CallRingProvider } = await import("@/features/calls/CallRingProvider");
const { deliverLocalRing } = await import("@/features/calls/call-lobby");
const { consumeAutojoin } = await import("@/features/calls/autojoin-signal");

beforeEach(() => {
  session = { user: { id: "u-me" } };
  channels.length = 0;
  removed.length = 0;
  reads.length = 0;
  navigations.length = 0;
  ringtone.starts = 0;
  ringtone.stops = 0;
  sessionStorage.clear();
  window.history.replaceState(null, "", "/court");
});
afterEach(() => { cleanup(); mock.timers.reset(); });

function ringRow(extra = {}) {
  return {
    id: crypto.randomUUID(), list_id: "l1", caller_profile_id: "u-ravi", recipient_profile_id: "u-me",
    call_type: "video", caller_name: "Ravi", caller_avatar_url: null, list_name: "Clinic rollout",
    list_kind: "list", expires_at: new Date(Date.now() + 30_000).toISOString(), ...extra,
  };
}
const ringsChannel = (uid = "u-me") => channels.filter((c) => c.name === `call-rings:${uid}`).at(-1);
async function insertRing(row, uid = "u-me") {
  const handler = ringsChannel(uid).handlers.find((x) => x.type === "postgres_changes");
  await act(async () => { handler.cb({ new: row }); });
}
async function mount() {
  let r;
  await act(async () => { r = render(h(CallRingProvider)); });
  return r;
}

// ── CALL-012 ────────────────────────────────────────────────────────────────
test("CALL-012: a call_rings insert on call-rings:<uid> shows an assertive alert: '<name> is calling you', Video Call · <List>", async () => {
  await mount();
  const ch = ringsChannel();
  assert.ok(ch, "subscribed to call-rings:<uid>");
  const handler = ch.handlers.find((x) => x.type === "postgres_changes");
  assert.equal(handler.filter.table, "call_rings");
  assert.equal(handler.filter.filter, "recipient_profile_id=eq.u-me");
  await insertRing(ringRow());
  const alert = screen.getByRole("alert");
  assert.equal(alert.getAttribute("aria-live"), "assertive");
  assert.ok(screen.getByText("Ravi is calling you"));
  assert.match(alert.textContent, /Video Call · Clinic rollout/);
  assert.ok(screen.getByRole("button", { name: /Answer/ }));
  assert.ok(screen.getByRole("button", { name: /Decline/ }));
  assert.ok(screen.getByRole("button", { name: "Dismiss incoming call" }));
  assert.ok(screen.getByRole("button", { name: "Close incoming call" }));
  assert.ok(ringtone.starts >= 1, "the ringtone plays");
});

test("CALL-012: an audio ring reads Audio Call, an untyped one Incoming call, and a DM shows no List name", async () => {
  await mount();
  await insertRing(ringRow({ call_type: "audio" }));
  assert.match(screen.getByRole("alert").textContent, /Audio Call · Clinic rollout/);
  await insertRing(ringRow({ call_type: null }));
  assert.match(screen.getByRole("alert").textContent, /Incoming call · Clinic rollout/);
  await insertRing(ringRow({ call_type: "audio", list_kind: "dm", list_name: "Ravi" }));
  assert.doesNotMatch(screen.getByRole("alert").textContent, /·/);
});

test("CALL-012: a foreground push handed over in-process shows the same banner", async () => {
  await mount();
  let delivered;
  await act(async () => {
    delivered = deliverLocalRing({ listId: "l2", listName: "Budget", fromDeviceId: "server", fromName: "Meera", memberIds: ["u-me"], callType: "audio", kind: "list" });
  });
  assert.equal(delivered, true);
  assert.ok(screen.getByText("Meera is calling you"));
});

test("CALL-012: the banner hides by itself after 30 seconds", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  await mount();
  await insertRing(ringRow());
  await act(async () => { mock.timers.tick(29_000); });
  assert.ok(screen.queryByRole("alert"));
  await act(async () => { mock.timers.tick(1_500); });
  assert.equal(Boolean(screen.queryByRole("alert")), false);
});

test("CALL-012: the banner never stays past the ring's expires_at", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  await mount();
  await insertRing(ringRow({ expires_at: new Date(Date.now() + 5_000).toISOString() }));
  await act(async () => { mock.timers.tick(6_000); });
  assert.equal(Boolean(screen.queryByRole("alert")), false, "a ring that expires in 5 s should not still show at 6 s");
});

// ── CALL-013 ────────────────────────────────────────────────────────────────
test("CALL-013: Answer requests an autojoin and opens /lists/<id>?call=1 with the one-shot flag", async () => {
  await mount();
  await insertRing(ringRow());
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Answer/ })); });
  assert.equal(Boolean(screen.queryByRole("alert")), false);
  assert.deepEqual(navigations, [{ to: "/lists/$listId", params: { listId: "l1" }, search: { call: "1" } }]);
  assert.equal(sessionStorage.getItem("katalist.autojoin.l1"), "1");
  assert.equal(consumeAutojoin("l1"), true);
});

test("CALL-013: answering a DM ring opens /team/<id>?call=1; answering on the same page does not navigate", async () => {
  await mount();
  await insertRing(ringRow({ list_kind: "dm", list_id: "dm1" }));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Answer/ })); });
  assert.deepEqual(navigations.at(-1), { to: "/team/$conversationId", params: { conversationId: "dm1" }, search: { call: "1" } });
  consumeAutojoin("dm1");
  window.history.replaceState(null, "", "/lists/l1");
  navigations.length = 0;
  await insertRing(ringRow());
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Answer/ })); });
  assert.deepEqual(navigations, []);
  assert.equal(consumeAutojoin("l1"), true, "the mounted page is still told to join");
});

// ── CALL-015 / CALL-016 ─────────────────────────────────────────────────────
test("CALL-015: Decline hides the banner locally, stops the ringtone and navigates nowhere", async () => {
  await mount();
  await insertRing(ringRow());
  const stopsBefore = ringtone.stops;
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Decline/ })); });
  assert.equal(Boolean(screen.queryByRole("alert")), false);
  assert.ok(ringtone.stops > stopsBefore);
  assert.deepEqual(navigations, []);
  assert.equal(sessionStorage.getItem("katalist.autojoin.l1"), null);
});

test("CALL-016: an already-expired ring shows no banner", async () => {
  await mount();
  await insertRing(ringRow({ expires_at: new Date(Date.now() - 1000).toISOString() }));
  assert.equal(Boolean(screen.queryByRole("alert")), false);
});

test("CALL-016: a ring addressed to someone else shows no banner", async () => {
  await mount();
  await insertRing(ringRow({ recipient_profile_id: "u-other" }));
  assert.equal(Boolean(screen.queryByRole("alert")), false);
});

test("CALL-016: a late push for a ring that was already declined does not show it again", async () => {
  await mount();
  await insertRing(ringRow());
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Decline/ })); });
  await act(async () => {
    deliverLocalRing({ listId: "l1", listName: "Clinic rollout", fromDeviceId: "server", fromName: "Ravi", fromUserId: "u-ravi", memberIds: ["u-me"], callType: "video", kind: "list" });
  });
  assert.equal(Boolean(screen.queryByRole("alert")), false, "the same ring arriving again by push should stay dismissed");
});

test("CALL-016: when the ring channel (re)subscribes, the newest unexpired ring is caught up", async () => {
  await mount();
  const ch = ringsChannel();
  assert.equal(typeof ch.subscribeCb, "function", "the ring subscription should watch its status");
  await act(async () => { ch.subscribeCb("SUBSCRIBED"); });
  assert.ok(reads.includes("call_rings"), "a reconnect should read unexpired call_rings");
});

// ── CALL-046 / RT-008 ───────────────────────────────────────────────────────
test("RT-008: signing out closes call-rings:<uid> and later pushes show nothing", async () => {
  const r = await mount();
  session = { user: null };
  await act(async () => { r.rerender(h(CallRingProvider)); });
  assert.deepEqual(removed, ["call-rings:u-me"]);
  let delivered;
  await act(async () => {
    delivered = deliverLocalRing({ listId: "l1", listName: "x", fromDeviceId: "server", fromName: "Ravi", memberIds: ["u-me"], kind: "list" });
  });
  assert.equal(delivered, false, "no listener remains after sign-out");
  assert.equal(Boolean(screen.queryByRole("alert")), false);
});

test("CALL-046: switching identity resubscribes for the new user and drops the previous user's banner", async () => {
  const r = await mount();
  await insertRing(ringRow());
  session = { user: { id: "u-two" } };
  await act(async () => { r.rerender(h(CallRingProvider)); });
  assert.ok(removed.includes("call-rings:u-me"));
  assert.ok(ringsChannel("u-two"), "the new identity listens on its own channel");
  assert.equal(Boolean(screen.queryByRole("alert")), false, "a ring for the previous identity must not stay on screen");
});

test("CALL-046: switching identity clears pending autojoin flags so the next identity does not auto-join", async () => {
  const r = await mount();
  await insertRing(ringRow());
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Answer/ })); });
  session = { user: { id: "u-two" } };
  await act(async () => { r.rerender(h(CallRingProvider)); });
  const leftover = Object.keys(sessionStorage).filter((k) => k.startsWith("katalist.autojoin."));
  const pending = consumeAutojoin("l1");
  assert.deepEqual(leftover, [], "katalist.autojoin.* survives the identity switch");
  assert.equal(pending, false, "the in-memory pendingListId survives the identity switch");
});
