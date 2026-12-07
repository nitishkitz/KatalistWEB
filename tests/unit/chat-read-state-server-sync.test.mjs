import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { mock, test } from "node:test";

/**
 * Step 3 (7 Dec review): list read marks sync through the server
 * (mark_list_read / my_list_read_state) so a read on one device clears the
 * badge on the others. The later mark always wins and a missing migration
 * leaves localStorage as the only source.
 */

const calls = [];
let serverRows = [];
let serverError = null;
let markResult = null;

mock.module("@/integrations/supabase/rpcs", {
  namedExports: {
    callUngeneratedRpc: (name, args) => {
      calls.push({ name, args });
      const result = name === "mark_list_read"
        ? { data: markResult, error: serverError }
        : { data: serverError ? null : serverRows, error: serverError };
      const promise = Promise.resolve(result);
      promise.abortSignal = () => promise;
      return promise;
    },
  },
});
mock.module("@/lib/session-mode", { namedExports: { isPreviewMode: () => false, isPreviewSession: () => false } });

const {
  getConversationLastReadAt,
  markConversationAsRead,
  mergeServerReadState,
  syncConversationReadState,
} = await import("@/features/hub/chat-read-state");

function reset() {
  window.localStorage.clear();
  calls.length = 0;
  serverRows = [];
  serverError = null;
  markResult = null;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a later server mark raises the local one", async () => {
  reset();
  serverRows = [{ list_id: "list-1", last_read_at: "2026-12-07T10:00:00.000Z" }];
  const moved = await syncConversationReadState("me");
  assert.equal(moved, 1);
  assert.equal(getConversationLastReadAt("list-1", "me"), Date.parse("2026-12-07T10:00:00.000Z"));
});

test("an older server mark never moves the local mark back", () => {
  reset();
  window.localStorage.setItem("katalist_conversation_read_me_list-1", String(Date.parse("2026-12-07T12:00:00.000Z")));
  const moved = mergeServerReadState([{ list_id: "list-1", last_read_at: "2026-12-07T10:00:00.000Z" }], "me");
  assert.equal(moved, 0);
  assert.equal(getConversationLastReadAt("list-1", "me"), Date.parse("2026-12-07T12:00:00.000Z"));
});

test("malformed rows are ignored", () => {
  reset();
  const moved = mergeServerReadState([{ list_id: "list-1", last_read_at: "not a date" }, { list_id: 7, last_read_at: "2026-12-07T10:00:00Z" }], "me");
  assert.equal(moved, 0);
});

test("a missing function leaves local marks alone and does not throw", async () => {
  reset();
  window.localStorage.setItem("katalist_conversation_read_me_list-1", "5");
  serverError = { code: "PGRST202", message: "Could not find the function public.my_list_read_state" };
  assert.equal(await syncConversationReadState("me"), 0);
  assert.equal(getConversationLastReadAt("list-1", "me"), 5);
});

test("marking read writes locally at once and tells the server", async () => {
  reset();
  const before = Date.now();
  markResult = new Date(before + 60_000).toISOString();
  markConversationAsRead("list-1", "me");
  assert.ok(getConversationLastReadAt("list-1", "me") >= before);
  await flush();
  assert.deepEqual(calls.map((c) => [c.name, c.args]), [["mark_list_read", { p_list_id: "list-1" }]]);
  assert.equal(getConversationLastReadAt("list-1", "me"), before + 60_000, "the server's later time is merged back");
});

test("marking read still works locally when the server call fails", async () => {
  reset();
  serverError = { code: "42883", message: "function public.mark_list_read(uuid) does not exist" };
  markConversationAsRead("list-1", "me");
  await flush();
  assert.ok(getConversationLastReadAt("list-1", "me") > 0);
});

test("no profile means no server call", async () => {
  reset();
  markConversationAsRead("list-1", undefined);
  assert.equal(await syncConversationReadState(undefined), 0);
  await flush();
  assert.equal(calls.length, 0);
});
