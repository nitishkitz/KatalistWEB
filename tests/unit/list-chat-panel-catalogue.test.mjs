import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InteractionBlockerProvider } from "@/components/katalist/InteractionBlockerProvider";

/**
 * Catalogue 03 §4 (web List chat panel): empty, loading, error and older-page
 * states, the composer, attachments, pins, search, system pills, view-only
 * and accessible names. useListMessages is scripted; the panel is real.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let chat;
let pinnedState;
let searchState;
const searchCalls = [];
const toasts = [];
const ops = { send: [], pin: [], loadOlder: 0, retryMessages: 0, retry: [], upload: [], loadMorePinned: 0, loadMoreSearch: 0 };

function baseChat() {
  return {
    messages: [],
    pinnedMessages: [],
    send: { mutateAsync: async (req) => { ops.send.push(req); }, isPending: false },
    sendSystem: { mutateAsync: async () => {} },
    pin: { mutateAsync: async (req) => { ops.pin.push(req); if (chat.pinError) throw chat.pinError; } },
    react: { mutateAsync: async () => {} },
    retry: async (id) => { ops.retry.push(id); },
    supportsReplies: true,
    supportsReactions: true,
    uploadAttachment: async (file) => {
      ops.upload.push(file.name);
      if (chat.uploadError) throw chat.uploadError;
      return { key: `l/me/u-${file.name}`, name: file.name, mime: file.type, size: file.size };
    },
    loadOlder: async () => { ops.loadOlder++; },
    retryMessages: async () => { ops.retryMessages++; },
    isRetrying: false,
    isLoading: false,
    isLoadingOlder: false,
    hasMore: false,
    olderError: false,
    accessLost: false,
    error: null,
  };
}

mock.module("@/features/lists/use-list-messages", {
  namedExports: {
    useListMessages: () => chat,
    useListMessageSearch: (_listId, q) => (searchCalls.push(q), { ...searchState, loadMore: async () => { ops.loadMoreSearch++; } }),
    useListPinnedMessages: () => ({ ...pinnedState, loadMore: async () => { ops.loadMorePinned++; } }),
  },
});
mock.module("@/features/hub/use-conversations", {
  namedExports: { useConversation: () => ({ conversation: { others: [] } }) },
});
mock.module("@/hooks/useSession", {
  namedExports: { useSession: () => ({ user: { id: "me" } }), DEMO_PERSONAS: [], getStoredDemoSession: () => null },
});
mock.module("sonner", {
  namedExports: { toast: Object.assign((m) => toasts.push(["info", m]), { success: (m) => toasts.push(["ok", m]), error: (m) => toasts.push(["error", m]) }) },
});

const { ListChatPanel } = await import("@/features/lists/ListChatPanel");

function message(id, extra = {}) {
  return {
    id, body: `body ${id}`, author: "Asha", authorId: "a", avatarUrl: null, at: "2026-12-07T10:00:00Z",
    kind: "message", attachment: null, pinnedAt: null, mentionedProfileIds: [], delivery: "sent", reactions: [], ...extra,
  };
}

beforeEach(() => {
  chat = baseChat();
  pinnedState = { messages: [], hasMore: false, isLoadingMore: false };
  searchState = { data: [], isFetching: false, error: null, hasMore: false, isLoadingMore: false };
  searchCalls.length = 0;
  toasts.length = 0;
  for (const k of Object.keys(ops)) ops[k] = Array.isArray(ops[k]) ? [] : 0;
});
afterEach(() => cleanup());

async function mount(props = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  let r;
  await act(async () => {
    r = render(h(QueryClientProvider, { client: qc }, h(InteractionBlockerProvider, null, h(ListChatPanel, { listId: crypto.randomUUID(), ...props }))));
  });
  return r;
}
const composer = () => screen.getByRole("combobox", { name: "Message" });
const fileInput = () => document.querySelector("input[type=file]");
const bigFile = (name, size, type = "application/pdf") => {
  const f = new File(["x"], name, { type });
  Object.defineProperty(f, "size", { value: size });
  return f;
};

// ── States ──────────────────────────────────────────────────────────────────
test("CHAT-002: an empty chat says No messages yet / Start the conversation below.", async () => {
  await mount();
  assert.ok(screen.getByText("No messages yet"));
  assert.ok(screen.getByText("Start the conversation below."));
});

test("CHAT-002: a view-only empty chat says There are no messages here.", async () => {
  await mount({ viewOnly: true });
  assert.ok(screen.getByText("There are no messages here."));
});

test("CHAT-002: while loading, the empty state is not shown", async () => {
  chat.isLoading = true;
  await mount();
  assert.equal(screen.queryByText("No messages yet"), null);
});

test("CHAT-003: a failed read shows an alert with Retry, which retries", async () => {
  chat.error = new Error("boom");
  await mount();
  const alert = screen.getByRole("alert");
  assert.match(alert.textContent, /Couldn't load messages\./);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Retry" })); });
  assert.equal(ops.retryMessages, 1);
  assert.equal(screen.queryByText("No messages yet"), null, "an error is not an empty chat");
});

test("CHAT-003: while retrying the button reads Retrying… and is disabled", async () => {
  chat.error = new Error("boom");
  chat.isRetrying = true;
  await mount();
  assert.equal(screen.getByRole("button", { name: "Retrying…" }).disabled, true);
});

test("CHAT-004: Load older messages asks for the previous page", async () => {
  chat.messages = [message("m1")];
  chat.hasMore = true;
  await mount();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Load older messages" })); });
  assert.equal(ops.loadOlder, 1);
});

test("CHAT-004: loading older shows a disabled Loading older messages… button", async () => {
  chat.messages = [message("m1")];
  chat.hasMore = true;
  chat.isLoadingOlder = true;
  await mount();
  assert.equal(screen.getByRole("button", { name: "Loading older messages…" }).disabled, true);
});

test("CHAT-004: a failed older page offers Couldn't load older messages. Retry", async () => {
  chat.messages = [message("m1")];
  chat.olderError = true;
  await mount();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Couldn't load older messages. Retry" })); });
  assert.equal(ops.loadOlder, 1);
});

// ── Composer ────────────────────────────────────────────────────────────────
test("CHAT-006: a whitespace-only message is not sent and Send stays disabled", async () => {
  await mount();
  await act(async () => { fireEvent.change(composer(), { target: { value: "    " } }); });
  assert.equal(screen.getByRole("button", { name: "Send message" }).disabled, true);
  await act(async () => { fireEvent.submit(composer().closest("form")); });
  assert.equal(ops.send.length, 0);
});

test("CHAT-006: while a send is pending a second submit is ignored", async () => {
  chat.send = { ...chat.send, isPending: true };
  await mount();
  await act(async () => { fireEvent.change(composer(), { target: { value: "Hello" } }); });
  await act(async () => { fireEvent.submit(composer().closest("form")); });
  assert.equal(ops.send.length, 0);
});

test("CHAT-006: a message is sent trimmed and the composer clears", async () => {
  await mount();
  await act(async () => { fireEvent.change(composer(), { target: { value: "  Hello team  " } }); });
  await act(async () => { fireEvent.submit(composer().closest("form")); });
  assert.equal(ops.send.length, 1);
  assert.equal(ops.send[0].body, "Hello team");
  assert.equal(composer().value, "");
});

test("CHAT-007: the web composer stops at 4,000 characters, like mobile", async () => {
  await mount();
  assert.equal(composer().maxLength, 4000);
});

// ── Attachments ─────────────────────────────────────────────────────────────
test("CHAT-012: an attached file uploads, shows '<name> ready to send', and is sent with the message", async () => {
  await mount();
  await act(async () => { fireEvent.change(fileInput(), { target: { files: [bigFile("brief.pdf", 1200)] } }); });
  assert.deepEqual(ops.upload, ["brief.pdf"]);
  assert.ok(screen.getByText("brief.pdf ready to send"));
  await act(async () => { fireEvent.submit(composer().closest("form")); });
  assert.equal(ops.send.length, 1, "an attachment alone can be sent");
  assert.equal(ops.send[0].attachment.name, "brief.pdf");
  assert.equal(ops.send[0].attachment.size, 1200);
});

test("CHAT-012: Remove drops the staged attachment", async () => {
  await mount();
  await act(async () => { fireEvent.change(fileInput(), { target: { files: [bigFile("brief.pdf", 1200)] } }); });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Remove attachment" })); });
  assert.equal(screen.queryByText("brief.pdf ready to send"), null);
});

test("CHAT-013: a file over 50 MB is refused and nothing uploads", async () => {
  await mount();
  await act(async () => { fireEvent.change(fileInput(), { target: { files: [bigFile("huge.mov", 50 * 1024 * 1024 + 1, "video/quicktime")] } }); });
  assert.deepEqual(toasts.at(-1), ["error", "Files must be 50 MB or smaller."]);
  assert.equal(ops.upload.length, 0);
});

test("CHAT-013: a second file while one is staged says Send or remove the current attachment first.", async () => {
  await mount();
  await act(async () => { fireEvent.change(fileInput(), { target: { files: [bigFile("a.pdf", 10)] } }); });
  assert.equal(screen.getByRole("button", { name: "Attach file" }).disabled, true);
  await act(async () => { fireEvent.change(fileInput(), { target: { files: [bigFile("b.pdf", 10)] } }); });
  assert.deepEqual(toasts.at(-1), ["error", "Send or remove the current attachment first."]);
  assert.deepEqual(ops.upload, ["a.pdf"]);
});

test("CHAT-013: a failed upload shows the reason and stages nothing", async () => {
  chat.uploadError = { message: "new row violates row-level security policy", statusCode: "403" };
  await mount();
  await act(async () => { fireEvent.change(fileInput(), { target: { files: [bigFile("a.pdf", 10)] } }); });
  const [kind, text] = toasts.at(-1);
  assert.equal(kind, "error");
  assert.ok(text.length > 0);
  assert.doesNotMatch(text, /row-level security/i, "the raw policy text is not shown");
  assert.equal(screen.queryByText("a.pdf ready to send"), null);
});

// ── Pins ────────────────────────────────────────────────────────────────────
test("CHAT-023: Pin message pins it; Unpin message on a pinned one unpins it", async () => {
  chat.messages = [message("m1"), message("m2", { pinnedAt: "2026-12-07T10:05:00Z" })];
  await mount();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Pin message" })); });
  const unpins = screen.getAllByRole("button", { name: "Unpin message" });
  await act(async () => { fireEvent.click(unpins.at(-1)); });
  assert.deepEqual(ops.pin, [{ messageId: "m1", pinned: true }, { messageId: "m2", pinned: false }]);
});

test("CHAT-023: the pinned bar lists pinned messages and More pinned messages pages more", async () => {
  chat.messages = [message("m1")];
  pinnedState = { messages: [message("p1", { body: "Agenda", pinnedAt: "2026-12-07T09:00:00Z" })], hasMore: true, isLoadingMore: false };
  await mount();
  assert.match(document.body.textContent, /Asha:\s*Agenda/);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "More pinned messages" })); });
  assert.equal(ops.loadMorePinned, 1);
});

test("CHAT-023: a refused pin says the caller lacks permission", async () => {
  chat.messages = [message("m1")];
  chat.pinError = Object.assign(new Error("You don't have permission to pin messages in this conversation."), { code: "42501" });
  await mount();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Pin message" })); });
  assert.equal(toasts.at(-1)[0], "error");
  assert.match(toasts.at(-1)[1], /permission/i);
});

test("CHAT-023: a view-only member sees no pin controls", async () => {
  chat.messages = [message("m1")];
  pinnedState = { messages: [message("p1", { pinnedAt: "2026-12-07T09:00:00Z" })], hasMore: false };
  await mount({ viewOnly: true });
  assert.equal(screen.queryByRole("button", { name: "Pin message" }), null);
  assert.equal(screen.queryByRole("button", { name: "Unpin message" }), null);
});

// ── Search ──────────────────────────────────────────────────────────────────
async function openSearch(text) {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Search messages" })); });
  const input = screen.getByPlaceholderText("Search messages");
  await act(async () => { fireEvent.change(input, { target: { value: text } }); });
  await waitFor(() => assert.ok(searchCalls.includes(text.trim())), { timeout: 1500 });
  return input;
}

test("CHAT-025: search runs after a debounce over the full history and says so", async () => {
  chat.messages = [message("m1")];
  searchState.data = [message("r1", { body: "budget plan" })];
  await mount();
  await openSearch("budget");
  assert.ok(screen.getByText("Search covers the full conversation history."));
  assert.ok(screen.getByText(/budget plan/));
  assert.equal(screen.queryByText("body m1"), null, "results replace the timeline");
});

test("CHAT-025: a running search says Searching all messages…; a failed one says to edit the query", async () => {
  searchState.isFetching = true;
  await mount();
  await openSearch("plan");
  assert.ok(screen.getByText("Searching all messages…"));
  searchState = { ...searchState, isFetching: false, error: new Error("x") };
  await act(async () => { fireEvent.change(screen.getByPlaceholderText("Search messages"), { target: { value: "plan " } }); });
  await waitFor(() => assert.ok(screen.getByText("Search failed. Edit the query to retry.")));
});

test("CHAT-025: Load more search results pages the search; Escape closes it", async () => {
  searchState = { ...searchState, data: [message("r1")], hasMore: true };
  await mount();
  const input = await openSearch("body");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Load more search results" })); });
  assert.equal(ops.loadMoreSearch, 1);
  await act(async () => { fireEvent.keyDown(input, { key: "Escape" }); });
  assert.equal(screen.queryByPlaceholderText("Search messages"), null);
});

test("CHAT-025: a one-character query does not search", async () => {
  chat.messages = [message("m1")];
  await mount();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Search messages" })); });
  await act(async () => { fireEvent.change(screen.getByPlaceholderText("Search messages"), { target: { value: "b" } }); });
  await new Promise((r) => setTimeout(r, 350));
  assert.equal(screen.queryByText("Search covers the full conversation history."), null);
  assert.ok(screen.getByText("body m1"));
});

test("CHAT-026: the web search input stops at 80 characters", async () => {
  await mount();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Search messages" })); });
  assert.equal(screen.getByPlaceholderText("Search messages").maxLength, 80);
});

// ── View-only, system pills, names ──────────────────────────────────────────
test("CHAT-029: a view-only member sees the observe notice instead of the composer", async () => {
  chat.messages = [message("m1")];
  await mount({ viewOnly: true });
  assert.ok(screen.getByText("View-only members can observe the conversation."));
  assert.equal(screen.queryByRole("combobox", { name: "Message" }), null);
  assert.equal(screen.queryByRole("button", { name: "Attach file" }), null);
  assert.equal(screen.queryByRole("button", { name: "Reply to message" }), null);
});

test("CHAT-034: a call system row is a pill with the author and text, and a failed one offers Retry entry", async () => {
  chat.messages = [
    message("s1", { kind: "system", author: "Ravi", body: "started a call" }),
    message("s2", { kind: "system", author: "Ravi", body: 'started the meeting "Standup"', delivery: "failed" }),
  ];
  await mount();
  assert.ok(screen.getByText("started a call"));
  assert.ok(screen.getByText('started the meeting "Standup"'));
  const retries = screen.getAllByRole("button", { name: "Retry entry" });
  assert.equal(retries.length, 1);
  await act(async () => { fireEvent.click(retries[0]); });
  assert.deepEqual(ops.retry, ["s2"]);
});

test("CHAT-044: the composer controls have accessible names", async () => {
  await mount();
  assert.ok(screen.getByRole("combobox", { name: "Message" }));
  assert.ok(screen.getByRole("button", { name: "Send message" }));
  assert.ok(screen.getByRole("button", { name: "Attach file" }));
  assert.ok(screen.getByRole("button", { name: "Mention someone" }));
  assert.ok(screen.getByRole("button", { name: "Search messages" }));
});
