import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createElement as h, act, forwardRef } from "react";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 07 XC-DLG-004, ConversationWorkspace.tsx: the combined Chat +
 * Files search panel closes with Escape and leaves the page untrapped. The
 * real workspace renders; chat, call and files panels and data hooks are
 * stand-ins, as in hub-workspace-catalogue04.test.mjs.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.Node ??= window.Node;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
afterEach(() => cleanup());

const ME = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BALA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const LIST = "11111111-1111-4111-8111-111111111111";
const session = { session: { user: { id: ME } }, user: { id: ME } };
const presence = new Set();
const messagesResult = { messages: [], accessLost: false, sendSystem: { mutate: () => {} } };
const searchResult = { data: [], isFetching: false, error: null, hasMore: false, isLoadingMore: false, loadMore: async () => {} };
const systemHistory = { messages: [], hasMore: false, isLoadingMore: false, loadMore: async () => {} };
const attachmentHistory = { messages: [], error: null, hasMore: false };
const callResult = { joined: false, connecting: false, cameraOff: false, join: async () => false, leave: () => {}, toggleCamera: () => {} };
const callIdentity = { name: "Asha", avatarUrl: null };
const conversationResult = {
  conversation: { id: LIST, kind: "group", context: "work", title: "Design crew", avatarUrl: null, ownerId: ME, others: [{ id: BALA, name: "Bala", initials: "B", avatarUrl: null }], memberCount: 2 },
  isLoading: false, error: null, refetch: () => {},
};
const listsResult = { lists: [], isLoading: false };

mock.module("@tanstack/react-router", { namedExports: { useNavigate: () => () => Promise.resolve() } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: () => null } });
mock.module("@/hooks/useSession", { namedExports: { useSession: () => session } });
mock.module("@/features/people/presence", { namedExports: { usePresence: () => presence } });
mock.module("@/features/lists/use-list-messages", {
  namedExports: {
    useListMessages: () => messagesResult,
    useListMessageSearch: () => searchResult,
    useListSystemHistory: () => systemHistory,
    useListAttachmentHistory: () => attachmentHistory,
  },
});
mock.module("@/features/lists/ListChatPanel", { namedExports: { ListChatPanel: forwardRef(function FakeChat() { return h("div", { "data-testid": "chat" }); }) } });
mock.module("@/features/calls/use-list-call", { namedExports: { useListCall: () => callResult } });
mock.module("@/features/calls/call-identity", { namedExports: { useSelfCallIdentity: () => callIdentity } });
mock.module("@/features/calls/ListCallPanel", { namedExports: { ListCallPanel: () => null } });
mock.module("@/features/calls/call-lobby", { namedExports: { ringPeople: async () => 0 } });
mock.module("@/features/calls/autojoin-signal", { namedExports: { consumeAutojoin: () => false, onAutojoin: () => () => {} } });
mock.module("@/features/calls/StartCallDialog", { namedExports: { StartCallDialog: () => null } });
mock.module("@/features/hub/use-conversations", { namedExports: { useConversation: () => conversationResult } });
mock.module("@/features/lists/use-lists", { namedExports: { useLists: () => listsResult } });
mock.module("@/features/hub/components/HubFilesPanel", { namedExports: { HubFilesPanel: () => h("div", { "data-testid": "files" }) } });
mock.module("@/features/hub/use-hub-files", { namedExports: { getHubFileUrl: async () => "https://signed.example/x", searchHubFiles: async () => [] } });
mock.module("@/features/hub/chat-read-state", { namedExports: { markConversationAsRead: () => {} } });

const { checkSidePanel } = await import("../support/xc-dialog-a11y.mjs");
const { ConversationWorkspace } = await import("@/features/hub/components/ConversationWorkspace");

const PLACEHOLDER = "Search messages and files in this conversation…";

test("XC-DLG-004: ConversationWorkspace.tsx search panel closes with Escape and does not trap the page", async () => {
  const qc = new QueryClient();
  const failures = await checkSidePanel({
    mount: () => h(QueryClientProvider, { client: qc }, h(ConversationWorkspace, { listId: LIST, tab: "chat", onTabChange: () => {} })),
    open: async () => {
      const btn = screen.getByRole("button", { name: "Search this conversation" });
      btn.focus();
      await act(async () => { fireEvent.click(btn); });
    },
    getPanel: () => screen.queryByPlaceholderText(PLACEHOLDER)?.closest("div.border-b") ?? null,
    focusTarget: () => screen.queryByPlaceholderText(PLACEHOLDER),
    isClosed: () => screen.queryByPlaceholderText(PLACEHOLDER) === null,
  });
  assert.deepEqual(failures, [], `ConversationWorkspace search:\n  ${failures.join("\n  ")}`);
  qc.clear();
});
