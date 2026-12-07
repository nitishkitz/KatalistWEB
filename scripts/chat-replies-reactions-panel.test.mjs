import "./dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, afterEach } from "node:test";
import { createElement as h } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InteractionBlockerProvider } from "@/components/katalist/InteractionBlockerProvider";

/**
 * Chat replies and reactions (panel). A reply shows the quoted message,
 * the composer carries a "Replying to" bar and sends the reply id, and
 * reactions show as chips that toggle. When the database predates the
 * feature (supportsReplies / supportsReactions false) the controls hide.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let chatMessages = [];
let supports = { replies: true, reactions: true };
const sent = [];
const reacted = [];
mock.module("@/features/lists/use-list-messages", {
  namedExports: {
    useListMessages: () => ({
      messages: chatMessages,
      pinnedMessages: [],
      send: { mutateAsync: async (req) => { sent.push(req); }, isPending: false },
      sendSystem: { mutateAsync: async () => {} },
      pin: { mutateAsync: async () => {} },
      react: { mutateAsync: async (req) => { reacted.push(req); } },
      supportsReplies: supports.replies,
      supportsReactions: supports.reactions,
      uploadAttachment: async () => ({ key: "k", name: "n", mime: null, size: 1 }),
      isLoading: false,
      hasMore: false,
      olderError: false,
      accessLost: false,
      error: null,
    }),
    useListMessageSearch: () => ({ data: [], isFetching: false, error: null, hasMore: false }),
    useListPinnedMessages: () => ({ messages: [], hasMore: false }),
  },
});
mock.module("@/features/hub/use-conversations", {
  namedExports: { useConversation: () => ({ conversation: { others: [] } }) },
});
mock.module("@/hooks/useSession", {
  namedExports: { useSession: () => ({ user: { id: "me" } }), DEMO_PERSONAS: [], getStoredDemoSession: () => null },
});
mock.module("sonner", { namedExports: { toast: { success: () => {}, error: () => {} } } });

const { ListChatPanel } = await import("@/features/lists/ListChatPanel");

function message(id, extra = {}) {
  return {
    id, body: `body ${id}`, author: "Asha", authorId: "a", avatarUrl: null, at: "2026-12-07T10:00:00Z",
    kind: "message", attachment: null, pinnedAt: null, mentionedProfileIds: [], delivery: "sent", reactions: [], ...extra,
  };
}

async function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  let result;
  await act(async () => {
    result = render(h(QueryClientProvider, { client: qc }, h(InteractionBlockerProvider, null, h(ListChatPanel, { listId: crypto.randomUUID() }))));
  });
  return result;
}

afterEach(() => {
  cleanup();
  sent.length = 0;
  reacted.length = 0;
  supports = { replies: true, reactions: true };
});

test("a reply shows the quoted message, and a deleted original says so", async () => {
  chatMessages = [
    message("m1"),
    message("m2", { authorId: "b", author: "Bilal", replyToId: "m1", replyTo: { id: "m1", author: "Asha", authorId: "a", body: "body m1", deleted: false } }),
    message("m3", { replyToId: "x", replyTo: { id: "x", author: "", authorId: null, body: "", deleted: true } }),
  ];
  await mount();
  const quote = screen.getByRole("button", { name: "Reply to Asha" });
  assert.match(quote.textContent, /body m1/);
  const deleted = screen.getByRole("button", { name: "Reply to a deleted message" });
  assert.match(deleted.textContent, /Message deleted/);
});

test("Reply opens a Replying to bar, sends the reply id, then clears", async () => {
  chatMessages = [message("m1")];
  await mount();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Reply to message" })); });
  assert.match(document.body.textContent, /Replying to Asha: body m1/);

  const input = screen.getByRole("combobox", { name: "Message" });
  await act(async () => { fireEvent.change(input, { target: { value: "On it" } }); });
  await act(async () => { fireEvent.submit(input.closest("form")); });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body, "On it");
  assert.equal(sent[0].replyToMessageId, "m1");
  assert.equal(document.body.textContent.includes("Replying to"), false);
});

test("Cancel reply and Escape both drop the reply before sending", async () => {
  chatMessages = [message("m1")];
  await mount();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Reply to message" })); });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Cancel reply" })); });
  assert.equal(document.body.textContent.includes("Replying to"), false);

  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Reply to message" })); });
  const input = screen.getByRole("combobox", { name: "Message" });
  await act(async () => { fireEvent.keyDown(input, { key: "Escape" }); });
  assert.equal(document.body.textContent.includes("Replying to"), false);

  await act(async () => { fireEvent.change(input, { target: { value: "Plain" } }); });
  await act(async () => { fireEvent.submit(input.closest("form")); });
  assert.equal(sent[0].replyToMessageId, null);
});

test("reaction chips show counts, mark my own, and toggle", async () => {
  chatMessages = [message("m1", { reactions: [{ emoji: "👍", profileIds: ["me", "b"] }, { emoji: "❤️", profileIds: ["b"] }] })];
  await mount();
  const mine = screen.getByRole("button", { name: "👍 2, including you" });
  assert.equal(mine.getAttribute("aria-pressed"), "true");
  const theirs = screen.getByRole("button", { name: "❤️ 1" });
  assert.equal(theirs.getAttribute("aria-pressed"), "false");
  await act(async () => { fireEvent.click(mine); });
  assert.deepEqual(reacted, [{ messageId: "m1", emoji: "👍" }]);
});

test("React opens the quick reactions and picking one reacts", async () => {
  chatMessages = [message("m1")];
  await mount();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "React to message" })); });
  const group = screen.getByRole("group", { name: "Quick reactions" });
  await act(async () => { fireEvent.click(within(group).getByRole("button", { name: "React 😂" })); });
  assert.deepEqual(reacted, [{ messageId: "m1", emoji: "😂" }]);
  assert.equal(screen.queryByRole("group", { name: "Quick reactions" }), null, "the picker closes after a pick");
});

test("unsupported features hide reply and react controls", async () => {
  supports = { replies: false, reactions: false };
  chatMessages = [message("m1")];
  await mount();
  assert.equal(screen.queryByRole("button", { name: "Reply to message" }), null);
  assert.equal(screen.queryByRole("button", { name: "React to message" }), null);
});

test("pending and failed messages offer no reply or react", async () => {
  chatMessages = [message("m1", { delivery: "pending" }), message("m2", { delivery: "failed" })];
  await mount();
  assert.equal(screen.queryByRole("button", { name: "Reply to message" }), null);
  assert.equal(screen.queryByRole("button", { name: "React to message" }), null);
});
