import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createElement as h } from "react";
import { act } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InteractionBlockerProvider } from "@/components/katalist/InteractionBlockerProvider";

/**
 * Catalogue 07 XC-EDIT-005 (web part): when the message a reply quotes was hard-deleted, the reply
 * still renders and its quote reads as unavailable ("Message deleted"), never as an error.
 * Step 1 runs the real page loader (fetchListMessagesPage) where the by-id read of the quoted
 * message returns no row (the row is gone). Step 2 renders those rows in the real ListChatPanel.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
afterEach(cleanup);

const row = (id, extra = {}) => ({
  id, body: `body ${id}`, created_at: "2026-12-07T10:00:00Z", author_profile_id: "a", kind: "message",
  attachment: null, pinned_at: null, mentioned_profile_ids: [], thing_reference_ids: [], ...extra,
});
let respond;
function builder(table) {
  const call = { table, filters: [] };
  const b = {
    select: () => b, eq: () => b, is: () => b, or: () => b, order: () => b, limit: () => b, ilike: () => b,
    in: (k, v) => { call.filters.push(["in", k, v]); return b; },
    abortSignal: async () => respond(call),
    maybeSingle: async () => ({ data: null, error: null }),
  };
  return b;
}
mock.module("@/integrations/supabase/client", {
  namedExports: { supabase: { from: (t) => builder(t), storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: "u" } }) }) } } },
});
mock.module("@/features/people/directory", {
  namedExports: {
    getProfileIdentities: async () => [{ id: "a", display_name: "Asha", avatar_url: null }],
    fetchProfileIdentitiesByIds: async () => [], fetchProfileIdentities: async () => [],
    useAvatarUrl: () => null, matchAvatarByName: () => null, matchProfile: () => null,
    useProfileDirectory: () => [], useProfileDirectoryQuery: () => ({ data: [] }),
    DEFAULT_AVATARS: {}, ProfileDirectoryContext: (await import("react")).createContext([]),
  },
});

let chatMessages = [];
mock.module("@/features/lists/use-list-messages", {
  namedExports: {
    useListMessages: () => ({
      messages: chatMessages, pinnedMessages: [],
      send: { mutateAsync: async () => {}, isPending: false }, sendSystem: { mutateAsync: async () => {} },
      pin: { mutateAsync: async () => {} }, react: { mutateAsync: async () => {} },
      supportsReplies: true, supportsReactions: true,
      uploadAttachment: async () => ({ key: "k", name: "n", mime: null, size: 1 }),
      isLoading: false, hasMore: false, olderError: false, accessLost: false, error: null,
    }),
    useListMessageSearch: () => ({ data: [], isFetching: false, error: null, hasMore: false }),
    useListPinnedMessages: () => ({ messages: [], hasMore: false }),
  },
});
mock.module("@/features/hub/use-conversations", { namedExports: { useConversation: () => ({ conversation: { others: [] } }) } });
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ user: { id: "me" } }), DEMO_PERSONAS: [], getStoredDemoSession: () => null } });
const toasts = [];
mock.module("sonner", { namedExports: { toast: { success: (m) => toasts.push(["ok", m]), error: (m) => toasts.push(["error", m]) } } });

const { fetchListMessagesPage } = await import("@/features/lists/fetch-list-message-pages");
const { ListChatPanel } = await import("@/features/lists/ListChatPanel");

test("XC-EDIT-005: a reply whose quoted message was hard-deleted loads with the quote marked deleted", async () => {
  respond = (call) => {
    if (call.table === "list_message_reactions") return { data: [], error: null };
    // The by-id read of the quoted message finds nothing: the row was hard-deleted.
    if (call.filters.some(([op, k]) => op === "in" && k === "id")) return { data: [], error: null };
    return { data: [row("reply", { reply_to_message_id: "gone", body: "Here is the answer" })], error: null };
  };
  const page = await fetchListMessagesPage(new QueryClient(), "L1", null, new AbortController().signal);
  const reply = page.rows.find((m) => m.id === "reply");
  assert.ok(reply, "the reply survives");
  assert.equal(reply.body, "Here is the answer");
  assert.deepEqual(reply.replyTo, { id: "gone", author: "", authorId: null, body: "", deleted: true });
});

test("XC-EDIT-005: the List chat shows that quote as 'Message deleted', not an error, and the reply text still shows", async () => {
  respond = (call) => {
    if (call.table === "list_message_reactions") return { data: [], error: null };
    if (call.filters.some(([op, k]) => op === "in" && k === "id")) return { data: [], error: null };
    return { data: [row("reply", { reply_to_message_id: "gone", body: "Here is the answer" })], error: null };
  };
  const page = await fetchListMessagesPage(new QueryClient(), "L1", null, new AbortController().signal);
  chatMessages = page.rows.map((m) => ({ ...m, delivery: "sent", reactions: m.reactions ?? [] }));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await act(async () => {
    render(h(QueryClientProvider, { client: qc }, h(InteractionBlockerProvider, null, h(ListChatPanel, { listId: crypto.randomUUID() }))));
  });
  const quote = screen.getByRole("button", { name: "Reply to a deleted message" });
  assert.match(quote.textContent, /Message deleted/);
  assert.ok(screen.getByText("Here is the answer"), "the reply's own text renders");
  assert.equal(screen.queryByRole("alert"), null, "no error is shown for the missing original");
  assert.doesNotMatch(document.body.textContent, /couldn.t load|error|not found/i);
  await act(async () => { fireEvent.click(quote); });
  assert.equal(toasts.filter(([k]) => k === "error").length, 0, "tapping the unavailable quote raises no error");
  qc.clear();
});
