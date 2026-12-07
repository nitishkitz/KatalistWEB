import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, afterEach, beforeEach } from "node:test";
import { createElement as h, act } from "react";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 02 (Court and Things), UNDO-008: deleting a capture from the
 * Coey Inbox cancels the Thing and offers Undo, which reopens it; a failed
 * Undo says "Couldn’t bring it back." The real CoeyInbox runs; the Court
 * read, Coey context, rpc module and toasts are scripted.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const THING_ID = "33333333-3333-4333-8333-333333333333";
const state = { calls: [], impl: {}, success: [], error: [], refetches: 0 };
const reset = () => Object.assign(state, { calls: [], impl: {}, success: [], error: [], refetches: 0 });

const toastFn = (...a) => state.success.push(a);
toastFn.success = (...a) => state.success.push(a);
toastFn.error = (...a) => state.error.push(a);
toastFn.info = () => {};
mock.module("sonner", { namedExports: { toast: toastFn, Toaster: () => null } });
mock.module("@/integrations/supabase/client", {
  namedExports: { supabase: { rpc: async (fn, args) => { state.calls.push([fn, args]); return { error: null }; } } },
});
mock.module("@/features/things/rpc", {
  namedExports: {
    rpcCancelThing: async (...args) => { state.calls.push(["rpcCancelThing", ...args]); return state.impl.rpcCancelThing?.(...args); },
    rpcReopenThing: async (...args) => { state.calls.push(["rpcReopenThing", ...args]); return state.impl.rpcReopenThing?.(...args); },
  },
});
const inboxThing = {
  id: THING_ID,
  title: "Call the wholesaler",
  coey: {
    viewerProfileId: "profile-me",
    schedule: { state: "inbox", inboxReason: "unresolved_capture", textRaw: "Call the wholesaler" },
  },
};
mock.module("@/features/court/use-court", {
  namedExports: { useCourt: () => ({ inbox: [inboxThing], refetch: async () => { state.refetches += 1; } }) },
});
mock.module("@/features/court/coey/use-coey-context", { namedExports: { useCoeyContext: () => ({ candidates: [] }) } });

const { CoeyInbox } = await import("@/features/court/coey/CoeyInbox");

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 5)); });
async function mountAndDelete() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  await act(async () => { render(h(QueryClientProvider, { client: qc }, h(CoeyInbox))); });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Delete Call the wholesaler" })); });
  await flush();
}
const undoAction = () => state.success.find((a) => a[0] === "Deleted")?.[1]?.action;

beforeEach(reset);
afterEach(cleanup);

test("UNDO-008: deleting an Inbox capture cancels it and offers an Undo action", async () => {
  await mountAndDelete();
  assert.deepEqual(state.calls[0], ["rpcCancelThing", THING_ID, "deleted from Inbox"]);
  const action = undoAction();
  assert.equal(action?.label, "Undo", "the Deleted toast carries an Undo action");
});

test("UNDO-008: Undo reopens the Thing with rpcReopenThing and refreshes the Court", async () => {
  await mountAndDelete();
  const before = state.refetches;
  await act(async () => { undoAction().onClick(); });
  await flush();
  assert.deepEqual(state.calls.filter((c) => c[0] === "rpcReopenThing"), [["rpcReopenThing", THING_ID]]);
  assert.ok(state.refetches > before, "Court refetched after Undo");
  assert.equal(state.error.length, 0);
});

test("UNDO-008: a failed Undo says \"Couldn’t bring it back.\"", async () => {
  state.impl.rpcReopenThing = async () => { throw new Error("reopen refused"); };
  await mountAndDelete();
  await act(async () => { undoAction().onClick(); });
  await flush();
  assert.deepEqual(state.error.map((a) => a[0]), ["Couldn’t bring it back."]);
});

test("UNDO-008: a failed delete offers no Undo and says to try again", async () => {
  state.impl.rpcCancelThing = async () => { throw new Error("network down"); };
  await mountAndDelete();
  assert.equal(undoAction(), undefined);
  assert.deepEqual(state.error.map((a) => a[0]), ["That didn’t work. Try again."]);
});
