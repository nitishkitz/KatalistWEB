// Catalogue 04 · web Coey Inbox (INBOX-001 to INBOX-006). CoeyInbox renders
// against a stubbed useCourt / useCoeyContext, a fake supabase.rpc and a
// stubbed things RPC module, so nothing leaves the process. The Inbox
// partition itself (which Things land in the Inbox) is checked on
// partitionCourt, the function useCourt uses for its context-scoped Court.
import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, mock, after, beforeEach } from "node:test";
import { createElement as h, act } from "react";
import { render, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const realFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("network disabled in tests"); };
after(() => { globalThis.fetch = realFetch; });

const ME = "profile-me";
const state = { inbox: [], candidates: [], refetches: 0, rpcCalls: [], rpcImpl: null, cancelCalls: [], reopenCalls: [], cancelImpl: null, reopenImpl: null };
const toasts = [];

const supabase = {
  rpc: (fn, args) => {
    state.rpcCalls.push({ fn, args });
    return state.rpcImpl ? state.rpcImpl(fn, args) : Promise.resolve({ data: null, error: null });
  },
};
mock.module("@/integrations/supabase/client", { namedExports: { supabase } });
mock.module("@/features/court/use-court", {
  namedExports: { useCourt: () => ({ inbox: state.inbox, refetch: async () => { state.refetches += 1; } }) },
});
mock.module("@/features/court/coey/use-coey-context", {
  namedExports: { useCoeyContext: () => ({ candidates: state.candidates }) },
});
mock.module("sonner", {
  namedExports: {
    toast: {
      success: (m, opts) => toasts.push(["success", m, opts]),
      error: (m, opts) => toasts.push(["error", m, opts]),
      warning: (m, opts) => toasts.push(["warning", m, opts]),
      info: (m, opts) => toasts.push(["info", m, opts]),
    },
  },
});
// The things RPC module, stubbed by name so every importer links.
const rpcSource = readFileSync(new URL("../../src/features/things/rpc.ts", import.meta.url), "utf8");
const rpcNames = [...rpcSource.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map((m) => m[1]);
const rpcStubs = Object.fromEntries(rpcNames.map((name) => [name, async () => { throw new Error(`${name} is not available in this test`); }]));
rpcStubs.isUuid = () => true;
rpcStubs.rpcCancelThing = async (id, reason) => { state.cancelCalls.push({ id, reason }); if (state.cancelImpl) return state.cancelImpl(); return {}; };
rpcStubs.rpcReopenThing = async (id) => { state.reopenCalls.push(id); if (state.reopenImpl) return state.reopenImpl(); return {}; };
mock.module("@/features/things/rpc", { namedExports: rpcStubs });

const { CoeyInbox } = await import("@/features/court/coey/CoeyInbox");
const { partitionCourt } = await import("@/domain/thing");

function schedule(over = {}) {
  return {
    thingId: "t", textRaw: "", mode: "work", kind: "task", senderProfileId: ME, holderProfileId: null, state: "open",
    inboxReason: null, privateWait: false, groupId: null, chain: [], pace: null, paceResolution: null, actionTime: null,
    eventTime: null, activityType: null, recurrence: null, promiseAt: null, snoozeUntil: null, blockedOn: null,
    lastActivityAt: 0, lastNudgeAt: null, nudgeCountCycle: 0, breakthroughUsed: false, createdAt: 0, ...over,
  };
}
function thing(id, title, sched = {}) {
  return {
    id, title, workStatus: "not_started", cancelledAt: null, owner: { id: "actor-me" }, assignee: { id: "actor-me" },
    coey: { viewerProfileId: ME, schedule: schedule({ thingId: id, ...sched }), holderCal: null },
  };
}
const deferred = () => { let resolve; const promise = new Promise((r) => (resolve = r)); return { promise, resolve }; };

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const invalidated = [];
  const orig = qc.invalidateQueries.bind(qc);
  qc.invalidateQueries = (filters) => { invalidated.push(filters?.queryKey?.[0]); return orig(filters); };
  const ui = render(h(QueryClientProvider, { client: qc }, h(CoeyInbox)));
  return { ui, invalidated, done: () => { cleanup(); qc.clear(); } };
}
const row = (ui, title) => ui.getByText(title).closest("li");

beforeEach(() => {
  Object.assign(state, { inbox: [], candidates: [], refetches: 0, rpcCalls: [], rpcImpl: null, cancelCalls: [], reopenCalls: [], cancelImpl: null, reopenImpl: null });
  toasts.length = 0;
});

// ------------------------------------------------------------ INBOX-001 --

test("INBOX-001: the web Inbox lists inbox Things with their reason labels and the count", () => {
  state.inbox = [
    thing("t1", "Call the vendor", { state: "blocked", holderProfileId: ME, blockedOn: { kind: "third_party", note: "Finance sign-off" } }),
    thing("t2", "Book the hall", { inboxReason: "wrong_person" }),
    thing("t3", "remind about the thing", { inboxReason: "unresolved_capture" }),
    thing("t4", "Send the deck", { inboxReason: "unresolved_person" }),
    thing("t5", "Pay the bill", { state: "blocked", holderProfileId: ME, blockedOn: null }),
  ];
  const { ui, done } = setup();
  try {
    const section = ui.getByRole("region", { name: "Inbox" });
    assert.match(section.textContent, /Inbox · 5/);
    assert.ok(within(row(ui, "Call the vendor")).getByText("Waiting on Finance sign-off"));
    assert.ok(within(row(ui, "Book the hall")).getByText("Sent back: who should take this?"));
    assert.ok(within(row(ui, "remind about the thing")).getByText("Saved as typed"));
    assert.ok(within(row(ui, "Send the deck")).getByText("Who should take this?"));
    assert.ok(within(row(ui, "Pay the bill")).getByText("Waiting on someone else"));
  } finally { done(); }
});

test("INBOX-001: an empty Inbox renders nothing on the web Court", () => {
  const { ui, done } = setup();
  try {
    assert.ok(ui.queryByRole("region", { name: "Inbox" }) === null);
  } finally { done(); }
});

test("INBOX-001: partitionCourt puts the sender's unresolved captures and the holder's third-party blocks in the Inbox, not thoughts or other people's captures", () => {
  const things = [
    thing("a", "Unresolved", { inboxReason: "unresolved_person" }),
    thing("b", "Wrong person", { inboxReason: "wrong_person" }),
    thing("c", "Thought", { inboxReason: "thought" }),
    thing("d", "Blocked for me", { state: "blocked", holderProfileId: ME, senderProfileId: "someone" }),
    thing("e", "Someone else's capture", { inboxReason: "unresolved_person", senderProfileId: "someone" }),
    { ...thing("f", "Cancelled capture", { inboxReason: "unresolved_person" }), workStatus: "cancelled" },
  ];
  const parts = partitionCourt(things, "actor-me");
  assert.deepEqual(parts.inbox.map((t) => t.id).sort(), ["a", "b", "d"]);
});

// ------------------------------------------------------------ INBOX-002 --

test("INBOX-002: Choose a person lists connected people; picking one runs coey_resolve_holder and toasts 'Sent to <first name>'", async () => {
  state.inbox = [thing("t4", "Send the deck", { inboxReason: "unresolved_person" })];
  state.candidates = [
    { profileId: "p-ravi", actorId: "a-ravi", name: "Ravi Kumar", connected: true },
    { profileId: "p-stranger", actorId: "a-s", name: "Stranger Danger", connected: false },
  ];
  const { ui, invalidated, done } = setup();
  try {
    fireEvent.click(ui.getByRole("button", { name: "Choose a person" }));
    const group = ui.getByRole("group", { name: "Who should take Send the deck?" });
    assert.ok(within(group).getByRole("button", { name: "Ravi Kumar" }));
    assert.ok(within(group).queryByRole("button", { name: "Stranger Danger" }) === null, "an unconnected person was offered");
    await act(async () => { fireEvent.click(within(group).getByRole("button", { name: "Ravi Kumar" })); });
    assert.deepEqual(state.rpcCalls, [{ fn: "coey_resolve_holder", args: { p_thing_id: "t4", p_holder_profile_id: "p-ravi" } }]);
    await waitFor(() => assert.deepEqual(toasts.map((t) => t.slice(0, 2)), [["success", "Sent to Ravi"]]));
    assert.ok(invalidated.includes("court"));
    assert.ok(state.refetches >= 1);
  } finally { done(); }
});

test("INBOX-002: with no connected people the picker says 'No connections yet. Add people in Team.'", () => {
  state.inbox = [thing("t4", "Send the deck", { inboxReason: "unresolved_person" })];
  state.candidates = [{ profileId: "p-x", actorId: "a-x", name: "Not Connected", connected: false }];
  const { ui, done } = setup();
  try {
    fireEvent.click(ui.getByRole("button", { name: "Choose a person" }));
    assert.ok(ui.getByText("No connections yet. Add people in Team."));
  } finally { done(); }
});

test("INBOX-002: the row hides at once when a person is picked, before the server answers", async () => {
  state.inbox = [thing("t4", "Send the deck", { inboxReason: "unresolved_person" })];
  state.candidates = [{ profileId: "p-ravi", actorId: "a-ravi", name: "Ravi Kumar", connected: true }];
  const pending = deferred();
  state.rpcImpl = () => pending.promise;
  const { ui, done } = setup();
  try {
    fireEvent.click(ui.getByRole("button", { name: "Choose a person" }));
    fireEvent.click(ui.getByRole("button", { name: "Ravi Kumar" }));
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(state.rpcCalls.length, 1);
    assert.ok(ui.queryByText("Send the deck") === null, "the row is still shown while coey_resolve_holder runs");
  } finally {
    pending.resolve({ data: null, error: null });
    await waitFor(() => assert.equal(toasts.length, 1));
    done();
  }
});

// ------------------------------------------------------------ INBOX-003 --

test("INBOX-003: Keep it for me resolves the holder to the viewer's own profile and toasts 'Kept in your Court'", async () => {
  state.inbox = [thing("t2", "Book the hall", { inboxReason: "wrong_person" })];
  const { ui, done } = setup();
  try {
    await act(async () => { fireEvent.click(ui.getByRole("button", { name: "Keep it for me" })); });
    assert.deepEqual(state.rpcCalls, [{ fn: "coey_resolve_holder", args: { p_thing_id: "t2", p_holder_profile_id: ME } }]);
    await waitFor(() => assert.deepEqual(toasts.map((t) => t.slice(0, 2)), [["success", "Kept in your Court"]]));
  } finally { done(); }
});

test("INBOX-003: a failed Keep it for me keeps the row and toasts 'That didn’t work. Try again.'", async () => {
  state.inbox = [thing("t2", "Book the hall", { inboxReason: "wrong_person" })];
  state.rpcImpl = async () => ({ data: null, error: { message: "network down" } });
  const { ui, done } = setup();
  try {
    await act(async () => { fireEvent.click(ui.getByRole("button", { name: "Keep it for me" })); });
    await waitFor(() => assert.deepEqual(toasts.map((t) => t.slice(0, 2)), [["error", "That didn’t work. Try again."]]));
    assert.ok(ui.getByText("Book the hall"), "the row is not back after the failure");
    assert.equal(ui.getByRole("button", { name: "Keep it for me" }).disabled, false, "the row stays disabled after the failure");
  } finally { done(); }
});

// ------------------------------------------------------------ INBOX-004 --

test("INBOX-004: resolving to an unconnected person is refused with the toast 'Connect with that person first.'", async () => {
  state.inbox = [thing("t4", "Send the deck", { inboxReason: "unresolved_person" })];
  state.candidates = [{ profileId: "p-ravi", actorId: "a-ravi", name: "Ravi Kumar", connected: true }];
  state.rpcImpl = async () => ({ data: null, error: { message: "You can only send to people you connect with" } });
  const { ui, done } = setup();
  try {
    fireEvent.click(ui.getByRole("button", { name: "Choose a person" }));
    await act(async () => { fireEvent.click(ui.getByRole("button", { name: "Ravi Kumar" })); });
    await waitFor(() => assert.deepEqual(toasts.map((t) => t.slice(0, 2)), [["error", "Connect with that person first."]]));
    assert.ok(ui.getByText("Send the deck"));
  } finally { done(); }
});

// ------------------------------------------------------------ INBOX-005 --

test("INBOX-005: Unblocked runs coey_unblock and toasts 'Back in your Court'", async () => {
  state.inbox = [thing("t1", "Call the vendor", { state: "blocked", holderProfileId: ME, blockedOn: { kind: "third_party", note: "Finance" } })];
  const { ui, invalidated, done } = setup();
  try {
    assert.ok(ui.queryByRole("button", { name: "Choose a person" }) === null, "a blocked row offers Choose a person");
    await act(async () => { fireEvent.click(ui.getByRole("button", { name: "Unblocked" })); });
    assert.deepEqual(state.rpcCalls, [{ fn: "coey_unblock", args: { p_thing_id: "t1" } }]);
    await waitFor(() => assert.deepEqual(toasts.map((t) => t.slice(0, 2)), [["success", "Back in your Court"]]));
    assert.ok(invalidated.includes("court"));
  } finally { done(); }
});

// ------------------------------------------------------------ INBOX-006 --

test("INBOX-006: Delete cancels the Thing with reason 'deleted from Inbox' and toasts 'Deleted' with Undo, which reopens it", async () => {
  state.inbox = [thing("t2", "Book the hall", { inboxReason: "wrong_person" })];
  const { ui, done } = setup();
  try {
    await act(async () => { fireEvent.click(ui.getByRole("button", { name: "Delete Book the hall" })); });
    assert.deepEqual(state.cancelCalls, [{ id: "t2", reason: "deleted from Inbox" }]);
    await waitFor(() => assert.equal(toasts.length, 1));
    const [kind, message, opts] = toasts[0];
    assert.equal(kind, "success");
    assert.equal(message, "Deleted");
    assert.equal(opts?.action?.label, "Undo");
    await act(async () => { opts.action.onClick(); });
    await waitFor(() => assert.deepEqual(state.reopenCalls, ["t2"]));
  } finally { done(); }
});

test("INBOX-006: a failed Undo toasts 'Couldn’t bring it back.'", async () => {
  state.inbox = [thing("t2", "Book the hall", { inboxReason: "wrong_person" })];
  state.reopenImpl = async () => { throw new Error("reopen failed"); };
  const { ui, done } = setup();
  try {
    await act(async () => { fireEvent.click(ui.getByRole("button", { name: "Delete Book the hall" })); });
    await waitFor(() => assert.equal(toasts.length, 1));
    await act(async () => { toasts[0][2].action.onClick(); });
    await waitFor(() => assert.deepEqual(toasts.slice(1).map((t) => t.slice(0, 2)), [["error", "Couldn’t bring it back."]]));
  } finally { done(); }
});

test("INBOX-006: a failed Delete toasts 'That didn’t work. Try again.'", async () => {
  state.inbox = [thing("t2", "Book the hall", { inboxReason: "wrong_person" })];
  state.cancelImpl = async () => { throw new Error("cancel failed"); };
  const { ui, done } = setup();
  try {
    await act(async () => { fireEvent.click(ui.getByRole("button", { name: "Delete Book the hall" })); });
    await waitFor(() => assert.deepEqual(toasts.map((t) => t.slice(0, 2)), [["error", "That didn’t work. Try again."]]));
  } finally { done(); }
});
