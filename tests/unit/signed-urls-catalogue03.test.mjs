import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, Fragment } from "react";
import { act } from "react";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InteractionBlockerProvider } from "@/components/katalist/InteractionBlockerProvider";

/**
 * Catalogue 03 STOR-010 (web): signed URLs for private List chat attachments
 * (bucket list-chat, 1 h TTL, signed once in fetch-list-message-pages.ts) and
 * List covers (bucket list-covers, 1 h TTL, signed once in map-list-rows.ts).
 * When such a URL has expired and the user opens it again, the client should
 * re-sign it (or refetch the data that signs it) instead of leaving a broken
 * image or link. The real ListChatPanel and /lists page are rendered.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.sessionStorage = window.sessionStorage;

const EXPIRED_CHAT = "https://project.supabase.co/storage/v1/object/sign/list-chat/l1/asha/photo.png?token=expired";
const EXPIRED_FILE = "https://project.supabase.co/storage/v1/object/sign/list-chat/l1/asha/plan.pdf?token=expired";
const EXPIRED_COVER = "https://project.supabase.co/storage/v1/object/sign/list-covers/l1/cover.jpg?token=expired";

const signCalls = [];
let lists = { refetches: 0, rows: [] };
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      storage: {
        from: (bucket) => ({
          createSignedUrl: async (p, ttl) => { signCalls.push([bucket, p, ttl]); return { data: { signedUrl: `https://fresh/${bucket}/${p}` }, error: null }; },
          createSignedUrls: async (paths, ttl) => { for (const p of paths) signCalls.push([bucket, p, ttl]); return { data: paths.map((p) => ({ path: p, signedUrl: `https://fresh/${bucket}/${p}` })), error: null }; },
          upload: async () => ({ error: null }),
        }),
      },
      from: () => ({ select: () => ({ eq: () => ({ then: (r) => r({ data: [], error: null }) }) }) }),
      channel: () => ({ on() { return this; }, subscribe() { return this; } }),
      removeChannel: () => {},
    },
  },
});
mock.module("@tanstack/react-router", {
  namedExports: {
    createFileRoute: () => (opts) => opts,
    Link: ({ to, params, children, viewTransition: _vt, ...rest }) => h("a", { href: params?.listId ? to.replace("$listId", params.listId) : to, ...rest }, children),
    useNavigate: () => () => Promise.resolve(),
    useRouter: () => ({ navigate: () => Promise.resolve(), state: { location: { pathname: "/lists" } } }),
    useRouterState: ({ select } = {}) => (select ? select({ location: { pathname: "/lists", searchStr: "" } }) : { location: { pathname: "/lists" } }),
  },
});
mock.module("@/components/layout/AppShell", { namedExports: { AppShell: ({ children }) => h("main", null, children) } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: ({ name }) => h("span", { "data-avatar": name }) } });
mock.module("@/features/things/use-local-version", { namedExports: { useLocalVersion: () => 0 } });
mock.module("@/features/context/use-app-context", { namedExports: { useAppContext: () => ({ context: "work", setContext: () => {} }) } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewMode: () => false, isPreviewSession: () => false, demoEnabled: false } });
mock.module("@/features/things/rpc", { namedExports: { rpcSetListCover: async () => {}, rpcSetListDescription: async () => {} } });
mock.module("@/components/ui/dropdown-menu", {
  namedExports: {
    DropdownMenu: ({ children }) => h(Fragment, null, children),
    DropdownMenuTrigger: ({ children }) => h(Fragment, null, children),
    DropdownMenuContent: ({ children }) => h("div", null, children),
    DropdownMenuLabel: ({ children }) => h("div", null, children),
    DropdownMenuItem: ({ children, onClick, asChild }) => (asChild ? h(Fragment, null, children) : h("button", { type: "button", onClick }, children)),
    DropdownMenuRadioGroup: ({ children }) => h(Fragment, null, children),
    DropdownMenuRadioItem: ({ children }) => h("button", { type: "button" }, children),
  },
});
mock.module("sonner", { namedExports: { toast: Object.assign(() => {}, { success: () => {}, error: () => {} }) } });
mock.module("@/features/lists/use-lists", {
  namedExports: {
    useLists: () => ({
      lists: lists.rows, isLoading: false, hasFetchedOnce: true, error: null, preview: false,
      refetch: async () => { lists.refetches++; },
      create: { mutateAsync: async () => ({ id: "x" }), isPending: false },
    }),
  },
});
let chat;
mock.module("@/features/lists/use-list-messages", {
  namedExports: {
    useListMessages: () => chat,
    useListMessageSearch: () => ({ data: [], isFetching: false, error: null, hasMore: false, isLoadingMore: false, loadMore: async () => {} }),
    useListPinnedMessages: () => ({ messages: [], hasMore: false, isLoadingMore: false, loadMore: async () => {} }),
  },
});
mock.module("@/features/hub/use-conversations", { namedExports: { useConversation: () => ({ conversation: { others: [] } }) } });
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ user: { id: "me" } }), DEMO_PERSONAS: [], getStoredDemoSession: () => null } });

const { ListChatPanel } = await import("@/features/lists/ListChatPanel");
const { Route } = await import("@/routes/lists.index");
const ListsPage = Route.component;

const flush = async (n = 10) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setImmediate(r)); }); };
let qc;
let invalidated;
function newClient() {
  const c = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const original = c.invalidateQueries.bind(c);
  c.invalidateQueries = (opts, ...rest) => { invalidated.push(opts?.queryKey); return original(opts, ...rest); };
  return c;
}
function message(id, attachment) {
  return { id, body: "", author: "Asha", authorId: "asha", avatarUrl: null, at: "2026-12-07T08:00:00Z", kind: "message", attachment, pinnedAt: null, mentionedProfileIds: [], delivery: "sent", reactions: [] };
}
function baseChat(messages) {
  return {
    messages, pinnedMessages: [], isLoading: false, isLoadingOlder: false, hasMore: false, olderError: false, accessLost: false, error: null, isRetrying: false,
    send: { mutateAsync: async () => {}, isPending: false }, sendSystem: { mutateAsync: async () => {} }, pin: { mutateAsync: async () => {} }, react: { mutateAsync: async () => {} },
    retry: async () => {}, retryMessages: async () => {}, loadOlder: async () => {}, supportsReplies: true, supportsReactions: true,
    uploadAttachment: async (f) => ({ key: `l1/me/${f.name}`, name: f.name, mime: f.type, size: f.size }),
  };
}
async function mountChat() {
  let r;
  await act(async () => {
    r = render(h(QueryClientProvider, { client: qc }, h(InteractionBlockerProvider, null, h(ListChatPanel, { listId: "l1" }))));
  });
  await flush(3);
  return r;
}
const resigned = (bucket, key) =>
  signCalls.some(([b, p]) => b === bucket && p === key);
const refetchedChat = () => invalidated.some((k) => Array.isArray(k) && ["list-messages", "list-message-attachments"].includes(k[0]));

beforeEach(() => {
  signCalls.length = 0;
  invalidated = [];
  qc = newClient();
  lists = { refetches: 0, rows: [] };
  window.sessionStorage.clear();
});
afterEach(() => { cleanup(); qc.clear(); });

test("STOR-010: an expired chat image is re-signed when it fails to load, instead of staying broken", async () => {
  chat = baseChat([message("m1", { key: "l1/asha/photo.png", name: "photo.png", mime: "image/png", size: 2048, url: EXPIRED_CHAT })]);
  await mountChat();
  const img = document.querySelector("img[alt='photo.png']");
  assert.ok(img, "the image attachment renders");
  assert.equal(img.getAttribute("src"), EXPIRED_CHAT);
  await act(async () => { fireEvent.error(img); });
  await flush();
  assert.ok(resigned("list-chat", "l1/asha/photo.png") || refetchedChat(), `the client re-signs the list-chat object (sign calls ${JSON.stringify(signCalls)}, invalidations ${JSON.stringify(invalidated)})`);
});

test("STOR-010: re-opening a chat file whose signed link has expired re-signs it first", async () => {
  chat = baseChat([message("m2", { key: "l1/asha/plan.pdf", name: "plan.pdf", mime: "application/pdf", size: 4096, url: EXPIRED_FILE })]);
  await mountChat();
  const link = [...document.querySelectorAll("a")].find((a) => a.getAttribute("href") === EXPIRED_FILE);
  assert.ok(link, "the file chip links to the signed URL");
  const realNow = Date.now;
  Date.now = () => realNow() + 2 * 60 * 60 * 1000; // two hours later: past the 1 h TTL
  try {
    await act(async () => { fireEvent.click(link); });
    await flush();
  } finally {
    Date.now = realNow;
  }
  assert.ok(resigned("list-chat", "l1/asha/plan.pdf") || refetchedChat(), `the client re-signs before opening (sign calls ${JSON.stringify(signCalls)})`);
});

test("STOR-010: an expired List cover is re-signed when it fails to load on /lists", async () => {
  lists.rows = [{
    id: "l1", name: "Clinic rollout", context: "work", role: "owner", description: null, coverUrl: EXPIRED_COVER, coverStoragePath: "l1/cover.jpg",
    ownerLine: "Owned by you", ownerActorId: "me", members: [{ name: "Riya", role: "owner", initials: "R" }], memberCount: 1,
    thingCount: 0, doneCount: 0, inProgressCount: 0, unread: 0, latestActivity: "Updated", updatedAt: "now", updatedAtIso: "2026-12-01T10:00:00Z", color: "bg-violet-600",
  }];
  await act(async () => { render(h(QueryClientProvider, { client: qc }, h(ListsPage))); });
  await flush(3);
  const covers = [...document.querySelectorAll("img")].filter((i) => i.getAttribute("src") === EXPIRED_COVER);
  assert.ok(covers.length > 0, "the cover renders from its signed URL");
  await act(async () => { for (const img of covers) fireEvent.error(img); });
  await flush();
  const coverResigned = signCalls.some(([b]) => b === "list-covers");
  const listsRefetched = lists.refetches > 0 || invalidated.some((k) => Array.isArray(k) && (k[0] === "lists" || k[0] === "list"));
  assert.ok(coverResigned || listsRefetched, `the client re-signs the cover (sign calls ${JSON.stringify(signCalls)}, refetches ${lists.refetches})`);
});
