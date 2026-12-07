// Catalogue 03 · the Team conversation workspace (ConversationWorkspace) for
// DMs and groups: the combined "Search this conversation" box (DM-010), the
// DM header Online/Offline (TEAM-007) and arriving from Contacts "Call <name>"
// with ?start=call (DM-020). Calls, chat panel, files panel and data hooks are
// small recorders; nothing leaves the process.
import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock } from "node:test";
import { createElement as h, act, forwardRef, useImperativeHandle } from "react";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const ME = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BALA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CHITRA = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const LIST = "11111111-1111-4111-8111-111111111111";

const dmConversation = () => ({
  id: LIST, kind: "dm", context: "work", title: "Bala Raman", avatarUrl: null, ownerId: ME,
  others: [{ id: BALA, name: "Bala Raman", initials: "BR", avatarUrl: null }], memberCount: 2,
});
const groupConversation = () => ({
  id: LIST, kind: "group", context: "work", title: "Design crew", avatarUrl: null, ownerId: ME,
  others: [{ id: BALA, name: "Bala Raman", initials: "BR", avatarUrl: null }, { id: CHITRA, name: "Chitra Rao", initials: "CR", avatarUrl: null }], memberCount: 3,
});

const state = {
  conversation: dmConversation(),
  online: new Set(),
  search: { data: [], isFetching: false, error: null, hasMore: false, isLoadingMore: false },
  searchQueries: [],
  loadMoreCalls: 0,
  fileSearch: async () => [],
  call: null,
  rings: [],
  systemSent: [],
  startDialogOpens: [],
  tabChanges: [],
  consumed: 0,
};
const newCall = () => ({
  joined: false, connecting: false, cameraOff: false,
  joins: 0, leaves: 0, cameraToggles: 0,
});

mock.module("@tanstack/react-router", { namedExports: { useNavigate: () => () => Promise.resolve() } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: () => null } });
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ session: { user: { id: ME } }, user: { id: ME } }) } });
mock.module("@/features/people/presence", { namedExports: { usePresence: () => state.online } });
mock.module("@/features/lists/use-list-messages", {
  namedExports: {
    useListMessages: () => ({ messages: [], accessLost: false, sendSystem: { mutate: (body) => state.systemSent.push(body) } }),
    useListMessageSearch: (_listId, q) => {
      state.searchQueries.push(q);
      return { ...state.search, loadMore: async () => { state.loadMoreCalls += 1; } };
    },
    useListSystemHistory: () => ({ messages: [], hasMore: false, isLoadingMore: false, loadMore: async () => {} }),
    useListAttachmentHistory: () => ({ messages: [], error: null, hasMore: false }),
  },
});
mock.module("@/features/lists/ListChatPanel", {
  namedExports: {
    ListChatPanel: forwardRef(function FakeChat(_props, ref) {
      useImperativeHandle(ref, () => ({ showMessageResult: () => {} }));
      return h("div", { "data-testid": "chat" });
    }),
  },
});
mock.module("@/features/calls/use-list-call", {
  namedExports: {
    useListCall: () => {
      const c = state.call;
      return {
        joined: c.joined, connecting: c.connecting, cameraOff: c.cameraOff,
        join: async () => { c.joins += 1; c.joined = true; return true; },
        leave: () => { c.leaves += 1; c.joined = false; },
        toggleCamera: () => { c.cameraToggles += 1; c.cameraOff = !c.cameraOff; },
      };
    },
  },
});
mock.module("@/features/calls/call-identity", { namedExports: { useSelfCallIdentity: () => ({ name: "Asha", avatarUrl: null }) } });
mock.module("@/features/calls/ListCallPanel", { namedExports: { ListCallPanel: () => null } });
mock.module("@/features/calls/call-lobby", { namedExports: { ringPeople: async (args) => { state.rings.push(args); return args.memberIds.length; } } });
mock.module("@/features/calls/autojoin-signal", { namedExports: { consumeAutojoin: () => false, onAutojoin: () => () => {} } });
mock.module("@/features/calls/StartCallDialog", {
  namedExports: { StartCallDialog: (p) => { if (p.open) state.startDialogOpens.push(p.variant ?? "start"); return null; } },
});
mock.module("@/features/hub/use-conversations", {
  namedExports: { useConversation: () => ({ conversation: state.conversation, isLoading: false, error: null, refetch: () => {} }) },
});
mock.module("@/features/lists/use-lists", { namedExports: { useLists: () => ({ lists: [], isLoading: false }) } });
mock.module("@/features/hub/components/HubFilesPanel", { namedExports: { HubFilesPanel: () => h("div", { "data-testid": "files" }) } });
mock.module("@/features/hub/use-hub-files", {
  namedExports: { getHubFileUrl: async () => "https://signed.example/x", searchHubFiles: (...args) => state.fileSearch(...args) },
});
mock.module("@/features/hub/chat-read-state", { namedExports: { markConversationAsRead: () => {} } });

const { ConversationWorkspace } = await import("@/features/hub/components/ConversationWorkspace");

function reset() {
  Object.assign(state, {
    conversation: dmConversation(),
    online: new Set(),
    search: { data: [], isFetching: false, error: null, hasMore: false, isLoadingMore: false },
    searchQueries: [],
    loadMoreCalls: 0,
    fileSearch: async () => [],
    call: newCall(),
    rings: [],
    systemSent: [],
    startDialogOpens: [],
    tabChanges: [],
    consumed: 0,
  });
}
async function withMounted(props, fn) {
  const qc = new QueryClient();
  const element = () => h(ConversationWorkspace, {
    listId: LIST, tab: "chat", onTabChange: (t) => state.tabChanges.push(t), onStartConsumed: () => { state.consumed += 1; }, ...props,
  });
  let ui;
  await act(async () => { ui = render(h(QueryClientProvider, { client: qc }, element())); });
  const rerender = () => act(async () => { ui.rerender(h(QueryClientProvider, { client: qc }, element())); });
  try { await fn({ ui, rerender }); } finally { cleanup(); qc.clear(); }
}
const wait = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const message = (id, body, kind = "text") => ({ id, author: "Bala", authorId: BALA, body, kind, at: "2026-12-07T09:00:00Z", attachment: null });
const searchBox = (ui) => ui.queryByPlaceholderText("Search messages and files in this conversation…");
async function openSearch(ui) {
  await act(async () => { fireEvent.click(ui.getByRole("button", { name: "Search this conversation" })); });
  return searchBox(ui);
}
const typeQuery = async (input, value) => { await act(async () => { fireEvent.change(input, { target: { value } }); }); await wait(300); };

// ------------------------------------------------------------- DM-010 ---

test("DM-010: 'Search this conversation' searches only from 2 characters and shows 'Searching all messages…' while fetching", async () => {
  reset();
  await withMounted({}, async ({ ui, rerender }) => {
    const input = await openSearch(ui);
    assert.ok(input, "the search box opens");
    await typeQuery(input, "l");
    assert.equal(Boolean(ui.queryByText(/^Messages/)), false, "one character shows no results area");
    state.search = { ...state.search, isFetching: true };
    await typeQuery(input, "la");
    assert.equal(state.searchQueries.at(-1), "la");
    assert.ok(ui.queryByText("Searching all messages…"));
    state.search = { ...state.search, isFetching: false };
    await rerender();
    assert.ok(ui.queryByText("No matching messages."));
    assert.ok(ui.queryByText("No matching files."));
  });
});

test("DM-010: results list matching messages and files, and 'Load more message results' loads the next page", async () => {
  reset();
  state.search = { data: [message("m1", "launch on Friday"), message("m2", "launch deck v2")], isFetching: false, error: null, hasMore: true, isLoadingMore: false };
  state.fileSearch = async () => [{ id: "f1", name: "launch-plan.pdf", storagePath: `${LIST}/x-launch-plan.pdf`, mime: "application/pdf", isFolder: false }];
  await withMounted({}, async ({ ui }) => {
    await typeQuery(await openSearch(ui), "launch");
    await wait(30);
    assert.ok(ui.queryByText("Messages (2)"));
    assert.ok(ui.queryByText(/launch on Friday/));
    assert.ok(ui.queryByText(/launch deck v2/));
    assert.ok(ui.queryByText("Files (1)"));
    assert.ok(ui.queryByText("launch-plan.pdf"));
    await act(async () => { fireEvent.click(ui.getByRole("button", { name: "Load more message results" })); });
    assert.equal(state.loadMoreCalls, 1);
  });
});

test("DM-010: a failed message search says 'Message search failed. Edit your search to retry.'", async () => {
  reset();
  state.search = { data: [], isFetching: false, error: new Error("network"), hasMore: false, isLoadingMore: false };
  await withMounted({}, async ({ ui }) => {
    await typeQuery(await openSearch(ui), "launch");
    assert.equal(ui.getByRole("alert").textContent, "Message search failed. Edit your search to retry.");
  });
});

test("DM-010: Escape closes the search and clears the query", async () => {
  reset();
  await withMounted({}, async ({ ui }) => {
    const input = await openSearch(ui);
    await typeQuery(input, "launch");
    assert.ok(ui.queryByText("No matching messages."));
    await act(async () => { fireEvent.keyDown(input, { key: "Escape" }); });
    assert.equal(searchBox(ui), null, "Escape leaves the search open");
    const reopened = await openSearch(ui);
    assert.equal(reopened.value, "", "the old query is kept after Escape");
  });
});

// ------------------------------------------------------------ TEAM-007 ---

test("TEAM-007: the DM header reads 'Online' with the dot when the other person is present, and 'Offline' otherwise", async () => {
  reset();
  state.online = new Set([BALA]);
  await withMounted({}, async ({ ui, rerender }) => {
    assert.ok(ui.queryByText("Online"));
    assert.ok(ui.container.querySelector(".bg-\\[\\#12a15f\\]"), "the online dot shows on the header avatar");
    state.online = new Set();
    await rerender();
    assert.ok(ui.queryByText("Offline"), "the header follows presence without a reload");
    assert.equal(ui.container.querySelector(".bg-\\[\\#12a15f\\]"), null);
  });
  state.conversation = groupConversation();
  state.online = new Set([BALA, CHITRA]);
  await withMounted({}, async ({ ui }) => {
    assert.ok(ui.queryByText("3 members"), "a group header shows its member count, not presence");
    assert.equal(Boolean(ui.queryByText("Online")), false);
  });
});

// -------------------------------------------------------------- DM-020 ---

test("DM-020: arriving with start=call switches to Call, joins, and rings everyone in the conversation by video without the picker", async () => {
  reset();
  state.conversation = groupConversation();
  await withMounted({ startCall: true }, async () => {
    await wait(30);
    assert.deepEqual(state.tabChanges, ["call"]);
    assert.equal(state.call.joins, 1, "the caller joins the call");
    assert.equal(state.call.cameraToggles, 0, "the call starts with video");
    assert.deepEqual(state.rings, [{ listId: LIST, memberIds: [BALA, CHITRA], callType: "video" }], "everyone is rung");
    assert.deepEqual(state.systemSent, ["started a call"]);
    assert.deepEqual(state.startDialogOpens, [], "the Start call picker is shown");
    assert.equal(state.consumed, 1, "start=call is consumed once");
  });
});

test("DM-020: start=call starts the call only once across re-renders", async () => {
  reset();
  await withMounted({ startCall: true }, async ({ rerender }) => {
    await wait(20);
    await rerender();
    await rerender();
    assert.equal(state.call.joins, 1);
    assert.equal(state.rings.length, 1);
    assert.deepEqual(state.rings[0].memberIds, [BALA]);
  });
});
