// Catalogue 04 · the Hub conversation workspace (ConversationWorkspace):
// read marks while open (HUB-013) and the combined Chat + Files search
// (HUB-023, HUB-024). Calls, chat panel, files panel and data hooks are
// replaced with small fakes; nothing leaves the process.
import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock } from "node:test";
import { createElement as h, act, forwardRef, useImperativeHandle } from "react";
import { render, cleanup, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const ME = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BALA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const LIST = "11111111-1111-4111-8111-111111111111";

const state = {
  messages: [],
  search: { data: [], isFetching: false, error: null, hasMore: false, isLoadingMore: false },
  searchQueries: [],
  fileSearch: async () => [],
  marks: [],
  shown: [],
  tabChanges: [],
};

mock.module("@tanstack/react-router", { namedExports: { useNavigate: () => () => Promise.resolve() } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: () => null } });
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ session: { user: { id: ME } }, user: { id: ME } }) } });
mock.module("@/features/people/presence", { namedExports: { usePresence: () => new Set() } });
mock.module("@/features/lists/use-list-messages", {
  namedExports: {
    useListMessages: () => ({ messages: state.messages, accessLost: false, sendSystem: { mutate: () => {} } }),
    useListMessageSearch: (_listId, q) => { state.searchQueries.push(q); return { ...state.search, loadMore: async () => {} }; },
    useListSystemHistory: () => ({ messages: [], hasMore: false, isLoadingMore: false, loadMore: async () => {} }),
    useListAttachmentHistory: () => ({ messages: [], error: null, hasMore: false }),
  },
});
mock.module("@/features/lists/ListChatPanel", {
  namedExports: {
    ListChatPanel: forwardRef(function FakeChat(_props, ref) {
      useImperativeHandle(ref, () => ({ showMessageResult: (m) => state.shown.push(m.id) }));
      return h("div", { "data-testid": "chat" });
    }),
  },
});
mock.module("@/features/calls/use-list-call", {
  namedExports: { useListCall: () => ({ joined: false, connecting: false, cameraOff: false, join: async () => false, leave: () => {}, toggleCamera: () => {} }) },
});
mock.module("@/features/calls/call-identity", { namedExports: { useSelfCallIdentity: () => ({ name: "Asha", avatarUrl: null }) } });
mock.module("@/features/calls/ListCallPanel", { namedExports: { ListCallPanel: () => null } });
mock.module("@/features/calls/call-lobby", { namedExports: { ringPeople: async () => 0 } });
mock.module("@/features/calls/autojoin-signal", { namedExports: { consumeAutojoin: () => false, onAutojoin: () => () => {} } });
mock.module("@/features/calls/StartCallDialog", { namedExports: { StartCallDialog: () => null } });
mock.module("@/features/hub/use-conversations", {
  namedExports: {
    useConversation: () => ({
      conversation: { id: LIST, kind: "group", context: "work", title: "Design crew", avatarUrl: null, ownerId: ME, others: [{ id: BALA, name: "Bala", initials: "B", avatarUrl: null }], memberCount: 2 },
      isLoading: false, error: null, refetch: () => {},
    }),
  },
});
mock.module("@/features/lists/use-lists", { namedExports: { useLists: () => ({ lists: [], isLoading: false }) } });
mock.module("@/features/hub/components/HubFilesPanel", { namedExports: { HubFilesPanel: () => h("div", { "data-testid": "files" }) } });
mock.module("@/features/hub/use-hub-files", {
  namedExports: { getHubFileUrl: async () => "https://signed.example/x", searchHubFiles: (...args) => state.fileSearch(...args) },
});
mock.module("@/features/hub/chat-read-state", { namedExports: { markConversationAsRead: (id, me) => state.marks.push([id, me]) } });

const { ConversationWorkspace } = await import("@/features/hub/components/ConversationWorkspace");

function reset() {
  state.messages = [];
  state.search = { data: [], isFetching: false, error: null, hasMore: false, isLoadingMore: false };
  state.searchQueries.length = 0;
  state.fileSearch = async () => [];
  state.marks.length = 0;
  state.shown.length = 0;
  state.tabChanges.length = 0;
}
const element = () => h(ConversationWorkspace, { listId: LIST, tab: "chat", onTabChange: (t) => state.tabChanges.push(t) });
async function withMounted(fn) {
  const qc = new QueryClient();
  let ui;
  await act(async () => { ui = render(h(QueryClientProvider, { client: qc }, element())); });
  const rerender = () => act(async () => { ui.rerender(h(QueryClientProvider, { client: qc }, element())); });
  try { await fn({ ui, rerender }); } finally { cleanup(); qc.clear(); }
}
const wait = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const message = (id, author, body, kind = "text") => ({ id, author, authorId: author === "Asha" ? ME : BALA, body, kind, at: "2026-12-07T09:00:00Z", attachment: null });
async function openSearch(ui, query) {
  await act(async () => { fireEvent.click(ui.getByRole("button", { name: "Search this conversation" })); });
  const input = ui.getByPlaceholderText("Search messages and files in this conversation…");
  await act(async () => { fireEvent.change(input, { target: { value: query } }); });
  await wait(320);
  return input;
}

test("HUB-013: opening a visible conversation marks it read", async () => {
  reset();
  await withMounted(async () => {
    assert.deepEqual(state.marks, [[LIST, ME]]);
  });
});

test("HUB-013: a new message from someone else that arrives while the conversation is open and visible is marked read (B-36)", async () => {
  reset();
  state.messages = [message("m1", "Bala", "first")];
  await withMounted(async ({ rerender }) => {
    const before = state.marks.length;
    state.messages = [...state.messages, message("m2", "Bala", "a new one")];
    await rerender();
    await wait(30);
    assert.ok(state.marks.length > before, "the new message left the open conversation unread");
  });
});

test("HUB-023: combined search waits for 2 characters and 250 ms, caps at 80 characters, and shows the searching and empty states", async () => {
  reset();
  await withMounted(async ({ ui, rerender }) => {
    const input = await openSearch(ui, "a");
    assert.equal(input.getAttribute("maxlength"), "80");
    assert.equal(Boolean(ui.queryByText("No matching messages.")), false, "one character does not search");
    state.search = { ...state.search, isFetching: true };
    await act(async () => { fireEvent.change(input, { target: { value: "launch" } }); });
    await wait(100);
    assert.equal(state.searchQueries.at(-1), "a", "the query is debounced");
    await wait(250);
    assert.equal(state.searchQueries.at(-1), "launch");
    assert.equal(Boolean(ui.queryByText("Searching all messages…")), true);
    state.search = { ...state.search, isFetching: false };
    await rerender();
    assert.equal(Boolean(ui.queryByText("No matching messages.")), true);
    assert.equal(Boolean(ui.queryByText("No matching files.")), true);
  });
});

test("HUB-023: message results exclude system messages, offer Load more, and a result opens on the Chat tab", async () => {
  reset();
  state.search = {
    data: [message("m1", "Bala", "launch on Friday"), message("s1", "Bala", "started a call", "system")],
    isFetching: false, error: null, hasMore: true, isLoadingMore: false,
  };
  state.fileSearch = async () => [{ id: "f1", name: "launch-plan.pdf", storagePath: "x/launch-plan.pdf", mime: "application/pdf", isFolder: false }];
  await withMounted(async ({ ui }) => {
    await openSearch(ui, "launch");
    await wait(30);
    assert.equal(Boolean(ui.queryByText(/launch on Friday/)), true);
    assert.equal(Boolean(ui.queryByText(/started a call/)), false, "a system message is listed as a search result");
    assert.equal(Boolean(ui.queryByRole("button", { name: "Load more message results" })), true);
    assert.equal(Boolean(ui.queryByText("launch-plan.pdf")), true);
    await act(async () => { fireEvent.click(ui.getByText(/launch on Friday/).closest("button")); });
    await wait(20);
    assert.deepEqual(state.tabChanges, ["chat"]);
    assert.deepEqual(state.shown, ["m1"], "the message is scrolled to in the chat panel");
  });
});

test("HUB-023: a failed message search shows 'Message search failed…'", async () => {
  reset();
  state.search = { data: [], isFetching: false, error: new Error("boom"), hasMore: false, isLoadingMore: false };
  await withMounted(async ({ ui }) => {
    await openSearch(ui, "launch");
    assert.equal(ui.getByRole("alert").textContent, "Message search failed. Edit your search to retry.");
  });
});

test("HUB-024: a failed file search shows an error, not 'No matching files.', and leaves no unhandled rejection (B-38)", async () => {
  reset();
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  state.fileSearch = async () => { throw new Error("files search failed"); };
  try {
    await withMounted(async ({ ui }) => {
      await openSearch(ui, "launch");
      await wait(50);
      assert.equal(unhandled.length, 0, "the file search failure became an unhandled rejection");
      const filesSection = ui.getByText(/^Files/).parentElement;
      assert.equal(/No matching files\./.test(filesSection.textContent), false, "a failed file search reads as 'No matching files.'");
      assert.equal(Boolean(within(filesSection).queryByRole("alert")), true, "no error is shown for the failed file search");
    });
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});
