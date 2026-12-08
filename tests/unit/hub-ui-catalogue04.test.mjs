// Catalogue 04 · Hub web screens: the conversation route search and mode
// alignment, the Team rail (HubSidebar), New group, the Work/Home unread
// badge in TopNav, and the Contacts drawer. Supabase is an in-memory fake;
// every RPC wrapper in src/features/hub/rpc.ts is replaced, so nothing leaves
// the process.
import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock } from "node:test";
import { createElement as h, act } from "react";
import { render, cleanup, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ME = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BALA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CHITRA = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ZED = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------- fakes ---

/** A tiny in-memory PostgREST stand-in: eq/neq/is/in/ilike/order/limit. */
function memoryDb(tables = {}) {
  const failing = {};
  const log = [];
  const from = (table) => {
    const st = { table, op: "select", filters: [], values: null, limit: null, single: false };
    const match = (row) => st.filters.every(([kind, col, v]) => {
      if (kind === "eq") return row[col] === v;
      if (kind === "neq") return row[col] !== v;
      if (kind === "is") return (row[col] ?? null) === v;
      if (kind === "in") return v.includes(row[col]);
      if (kind === "ilike") return new RegExp(`^${String(v).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*")}$`, "i").test(row[col] ?? "");
      return true;
    });
    const run = () => {
      if (failing[table]) return { data: null, error: { message: failing[table] } };
      const rows = (tables[table] ??= []);
      if (st.op === "insert") {
        const added = [].concat(st.values).map((v) => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...v }));
        rows.push(...added);
        return { data: added, error: null };
      }
      if (st.op === "update") {
        const hit = rows.filter(match);
        for (const r of hit) Object.assign(r, st.values);
        return { data: hit, error: null };
      }
      let out = rows.filter(match).map((r) => ({ ...r }));
      if (st.limit != null) out = out.slice(0, st.limit);
      if (st.single) return { data: out[0] ?? null, error: null };
      return { data: out, error: null };
    };
    const b = {
      select: () => b,
      insert: (v) => { st.op = "insert"; st.values = v; return b; },
      update: (v) => { st.op = "update"; st.values = v; return b; },
      eq: (c, v) => { st.filters.push(["eq", c, v]); return b; },
      neq: (c, v) => { st.filters.push(["neq", c, v]); return b; },
      is: (c, v) => { st.filters.push(["is", c, v]); return b; },
      in: (c, v) => { st.filters.push(["in", c, v]); return b; },
      ilike: (c, v) => { st.filters.push(["ilike", c, v]); return b; },
      order: () => b,
      limit: (n) => { st.limit = n; return b; },
      abortSignal: () => b,
      maybeSingle: () => { st.single = true; return b; },
      then: (resolve, reject) => { log.push({ ...st }); return Promise.resolve(run()).then(resolve, reject); },
    };
    return b;
  };
  return { tables, failing, log, client: { from, rpc: async () => ({ data: null, error: null }) } };
}

const deferred = () => {
  let resolve; let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};
const settle = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
async function waitFor(check, { timeout = 2000 } = {}) {
  const started = Date.now();
  for (;;) {
    let ok = false;
    try { ok = Boolean(check()); } catch { ok = false; }
    if (ok) return;
    if (Date.now() - started > timeout) throw new Error("waitFor timed out");
    await settle(20);
  }
}

// --------------------------------------------------------------- mocks ---

const db = memoryDb();
const navigations = [];
const router = { params: {}, search: {}, pathname: "/team" };
const toasts = { error: [], success: [] };
const app = { context: "work", setContextCalls: [] };
const state = {
  conversations: [],
  conversationsError: null,
  conversation: null,
  refetchCalls: 0,
  lists: [],
  members: [],
  online: new Set(),
  otherUnread: { mode: "home", unread: 0 },
};
const rpc = {
  calls: [],
  getOrCreateDm: async (id) => ({ id: `dm-${id}` }),
  createGroup: async () => ({ id: "group-new" }),
  find: async () => null,
  respond: async () => {},
  cancel: async () => {},
  send: async () => {},
  createInvitation: async (email) => ({ id: "inv-new", token: "tok-new", email }),
  revoke: async () => {},
};
const team = {
  isUuid: (v) => typeof v === "string" && UUID.test(v),
};

mock.module("@tanstack/react-router", {
  namedExports: {
    useNavigate: () => (opts) => { navigations.push(opts); return Promise.resolve(); },
    useParams: () => router.params,
    useSearch: () => router.search,
    useRouterState: ({ select } = {}) => (select ? select({ location: { pathname: router.pathname } }) : { location: { pathname: router.pathname } }),
    createFileRoute: () => (config) => ({ ...config, useParams: () => router.params, useSearch: () => router.search }),
    Link: ({ children, to, ...rest }) => h("a", { href: to, ...rest }, children),
    Outlet: () => null,
  },
});
mock.module("sonner", {
  namedExports: {
    toast: Object.assign((m) => toasts.success.push(m), {
      error: (m) => toasts.error.push(m),
      success: (m) => toasts.success.push(m),
      message: () => {},
      info: () => {},
    }),
  },
});
mock.module("@/integrations/supabase/client", { namedExports: { supabase: db.client } });
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ session: { user: { id: ME } }, user: { id: ME } }) } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => false, isPreviewMode: () => false, demoEnabled: false } });
mock.module("@/features/people/directory", {
  namedExports: {
    getProfileIdentities: async () => [
      { id: ME, display_name: "Asha Me", avatar_url: null },
      { id: BALA, display_name: "Bala Raman", avatar_url: null },
      { id: CHITRA, display_name: "Chitra Rao", avatar_url: null },
      { id: ZED, display_name: "Zed Stranger", avatar_url: null },
    ],
    matchAvatarByName: () => null,
    useAvatarUrl: () => null,
  },
});
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: () => h("span", { "data-avatar": "" }) } });
mock.module("@/features/people/presence", { namedExports: { usePresence: () => state.online } });
mock.module("@/features/context/use-app-context", {
  namedExports: { useAppContext: () => ({ context: app.context, setContext: async (c) => { app.setContextCalls.push(c); } }) },
});
mock.module("@/features/hub/use-conversations", {
  namedExports: {
    useConversations: () => ({
      conversations: state.conversations,
      isLoading: false,
      error: state.conversationsError,
      refetch: async () => { state.refetchCalls += 1; },
      hasMore: false,
      loadMore: () => {},
      isLoadingMore: false,
    }),
    useConversation: () => ({ conversation: state.conversation, isLoading: false, error: null, refetch: () => {} }),
    useOtherModeUnread: () => state.otherUnread,
  },
});
mock.module("@/features/hub/chat-read-state", {
  namedExports: {
    useConversationUnreadCount: (c) => c.unreadCount ?? 0,
    useConversationMentionCount: (c) => c.mentionCount ?? 0,
    markConversationAsRead: () => {},
  },
});
mock.module("@/features/lists/use-lists", { namedExports: { useLists: () => ({ lists: state.lists, isLoading: false }) } });
mock.module("@/features/people/use-team", { namedExports: { useTeam: () => ({ members: state.members, isLoading: false }) } });
mock.module("@/features/things/rpc", { namedExports: { isUuid: (v) => team.isUuid(v) } });
mock.module("@/features/hub/rpc", {
  namedExports: {
    rpcGetOrCreateDm: (id, ctx) => { rpc.calls.push(["dm", id, ctx]); return rpc.getOrCreateDm(id, ctx); },
    rpcCreateGroup: (name, ids, ctx) => { rpc.calls.push(["group", name, ids, ctx]); return rpc.createGroup(name, ids, ctx); },
    rpcFindPersonForConnect: (q) => { rpc.calls.push(["find", q]); return rpc.find(q); },
    rpcRespondContactRequest: (id, accept) => { rpc.calls.push(["respond", id, accept]); return rpc.respond(id, accept); },
    rpcCancelContactRequest: (id) => { rpc.calls.push(["cancel", id]); return rpc.cancel(id); },
    rpcSendContactRequest: (id) => { rpc.calls.push(["send", id]); return rpc.send(id); },
    rpcCreateInvitation: (email) => { rpc.calls.push(["invite", email]); return rpc.createInvitation(email); },
    rpcRevokeInvitation: (id) => { rpc.calls.push(["revoke", id]); return rpc.revoke(id); },
    rpcMyConnectHandle: async () => "asha-me",
    rpcListContactMatches: async () => [],
    rpcDisconnectContact: async () => {},
    rpcBlockContact: async () => {},
    connectLink: (handle) => `http://localhost/connect/${handle}`,
  },
});
mock.module("@/features/hub/components/ConversationWorkspace", {
  namedExports: { ConversationWorkspace: (p) => h("div", { "data-testid": "workspace" }, `${p.listId}:${p.tab}`) },
});
// TopNav's other children are not under test.
mock.module("@/components/katalist/Logo", { namedExports: { Logo: () => null } });
mock.module("@/features/court/KatalistIcon", { namedExports: { KatalistIcon: () => null } });
mock.module("@/features/me/use-profile", { namedExports: { useProfile: () => ({ data: { display_name: "Asha Me" } }) } });
mock.module("@/features/notifications/NotificationPanel", { namedExports: { NotificationBell: () => null } });
mock.module("@/features/catchup/CatchUpNavCapsule", { namedExports: { CatchUpNavCapsule: () => null } });

const { Route: conversationRoute } = await import("../../src/routes/team.$conversationId.tsx");
const { HubSidebar } = await import("@/features/hub/components/HubSidebar");
const { NewGroupDialog } = await import("@/features/hub/components/NewGroupDialog");
const { ContactsDialog } = await import("@/features/hub/components/ContactsDialog");
const { TopNav } = await import("@/components/layout/TopNav");
const { HubContext } = await import("@/features/hub/hub-context");
const { advanceIdentityEpoch } = await import("@/features/realtime/identity-cache-policy");
const { domainErrorMessage } = await import("@/lib/domain-error");

function reset() {
  navigations.length = 0;
  toasts.error.length = 0;
  toasts.success.length = 0;
  rpc.calls.length = 0;
  app.context = "work";
  app.setContextCalls.length = 0;
  router.params = {};
  router.search = {};
  Object.assign(state, { conversations: [], conversationsError: null, conversation: null, refetchCalls: 0, lists: [], members: [], online: new Set(), otherUnread: { mode: "home", unread: 0 } });
  for (const k of Object.keys(db.tables)) delete db.tables[k];
  for (const k of Object.keys(db.failing)) delete db.failing[k];
}

async function mount(element, qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  let ui;
  await act(async () => {
    ui = render(h(QueryClientProvider, { client: qc }, h(HubContext.Provider, { value: { openContacts: () => {} } }, element)));
  });
  return { ui, qc };
}
async function withMounted(element, fn, qc) {
  const mounted = await mount(element, qc);
  try { await fn(mounted); } finally { cleanup(); mounted.qc.clear(); }
}
const click = (el) => act(async () => { fireEvent.click(el); await new Promise((r) => setTimeout(r, 10)); });
const type = (el, value) => act(async () => { fireEvent.change(el, { target: { value } }); await new Promise((r) => setTimeout(r, 10)); });

const conversation = (over) => ({
  id: over.id, kind: "group", context: "work", title: over.id, avatarUrl: null, ownerId: ME, others: [], memberCount: 3,
  lastMessage: null, lastAt: null, lastAuthor: null, lastAuthorId: null, unreadCount: 0, mentionCount: 0, ...over,
});
const member = (id, name, role = null) => ({ id, name, initials: name.slice(0, 2), avatarUrl: null, role, email: null, phone: null, connectedSince: null });

// ------------------------------------------------- conversation route ---

test("HUB-003: the conversation route keeps tab (chat, files, call), start=call and call=1, and drops everything else", () => {
  const validate = conversationRoute.validateSearch;
  assert.deepEqual(validate({ tab: "files", start: "call", call: "1", other: "x" }), { tab: "files", start: "call", call: "1" });
  assert.deepEqual(validate({ tab: "call", call: 1 }), { tab: "call", start: undefined, call: "1" });
  assert.deepEqual(validate({ tab: "chat" }), { tab: "chat", start: undefined, call: undefined });
  assert.deepEqual(validate({ tab: "settings", start: "video", call: "2", openContacts: true }), { tab: undefined, start: undefined, call: undefined });
});

test("HUB-003: with no tab the workspace opens on Chat", async () => {
  reset();
  router.params = { conversationId: "conv-1" };
  router.search = {};
  const Component = conversationRoute.component;
  await withMounted(h(Component), async ({ ui }) => {
    assert.equal(ui.getByTestId("workspace").textContent, "conv-1:chat");
  });
});

test("HUB-004: a conversation from the other mode switches the mode once on first load; toggling the mode inside it goes to /team", async () => {
  reset();
  router.params = { conversationId: "conv-home" };
  app.context = "work";
  state.conversation = conversation({ id: "conv-home", context: "home" });
  const Component = conversationRoute.component;
  await withMounted(h(Component), async ({ ui }) => {
    assert.deepEqual(app.setContextCalls, ["home"], "the mode is aligned once");
    assert.equal(navigations.length, 0);
    app.context = "home";
    await act(async () => ui.rerender(h(QueryClientProvider, { client: new QueryClient() }, h(Component))));
    assert.deepEqual(app.setContextCalls, ["home"], "no second switch after alignment");
    assert.equal(navigations.length, 0);
    app.context = "work";
    await act(async () => ui.rerender(h(QueryClientProvider, { client: new QueryClient() }, h(Component))));
    assert.deepEqual(navigations.map((n) => n.to), ["/team"], "toggling the mode leaves the conversation for Team");
    assert.deepEqual(app.setContextCalls, ["home"]);
  });
});

// ------------------------------------------------------------ Team rail ---

test("HUB-009: unread caps at 99+, mentions at 9+, the title is bold when unread or unknown, and a DM shows the online dot", async () => {
  reset();
  state.online = new Set([BALA]);
  state.conversations = [
    conversation({ id: "busy", title: "Busy group", unreadCount: 150, mentionCount: 12, lastMessage: "lots" }),
    conversation({ id: "quiet", title: "Quiet group", unreadCount: 0, mentionCount: 0, lastMessage: "old" }),
    conversation({ id: "unknown", title: "Unknown group", unreadCount: "unknown", mentionCount: 0, lastMessage: "?" }),
    conversation({ id: "dm-bala", kind: "dm", title: "Bala Raman", others: [{ id: BALA, name: "Bala Raman", initials: "BR", avatarUrl: null }], lastMessage: "hi" }),
    conversation({ id: "dm-zed", kind: "dm", title: "Zed Stranger", others: [{ id: ZED, name: "Zed Stranger", initials: "ZS", avatarUrl: null }], lastMessage: "yo" }),
  ];
  await withMounted(h(HubSidebar), async ({ ui }) => {
    const row = (title) => ui.getByText(title).closest("button");
    const busy = row("Busy group");
    assert.match(busy.textContent, /99\+/);
    assert.match(busy.textContent, /9\+/);
    assert.equal(/150/.test(busy.textContent), false);
    assert.equal(ui.getByText("Busy group").className.includes("font-bold"), true);
    assert.equal(ui.getByText("Unknown group").className.includes("font-bold"), true, "an unknown unread count is bold");
    assert.equal(ui.getByText("Quiet group").className.includes("font-bold"), false);
    const dot = (el) => Boolean(el.querySelector(".bg-\\[\\#12a15f\\]"));
    assert.equal(dot(row("Bala Raman")), true, "Bala is online");
    assert.equal(dot(row("Zed Stranger")), false, "Zed is offline");
  });
});

test("HUB-016: rail search filters loaded conversations by title or last message, Lists by name, and shows matching people", async () => {
  reset();
  state.members = [member(BALA, "Bala Raman", "Designer"), member(CHITRA, "Chitra Rao", "Planner")];
  state.conversations = [
    conversation({ id: "c1", title: "Launch crew", lastMessage: "see you" }),
    conversation({ id: "c2", title: "Ops", lastMessage: "the launch is Friday" }),
    conversation({ id: "c3", title: "Lunch", lastMessage: "pizza" }),
  ];
  state.lists = [{ id: "l1", name: "Launch plan", memberCount: 2, coverUrl: null }, { id: "l2", name: "Budget", memberCount: 1, coverUrl: null }];
  await withMounted(h(HubSidebar), async ({ ui }) => {
    const search = ui.getByPlaceholderText("Search people, lists...");
    await type(search, "launch");
    assert.ok(ui.queryByText("Launch crew"));
    assert.ok(ui.queryByText("Ops"), "a last-message match is kept");
    assert.equal(Boolean(ui.queryByText("Lunch")), false);
    await click(ui.getByRole("button", { name: /lists/i }));
    assert.ok(ui.queryByText("Launch plan"));
    assert.equal(Boolean(ui.queryByText("Budget")), false);
    await type(search, "planner");
    assert.ok(ui.queryByText("People"), "a People section appears");
    assert.ok(ui.queryByText("Chitra Rao"), "people match by role too");
    assert.equal(Boolean(ui.queryByText("Bala Raman")), false);
  });
});

test("HUB-017: tapping a person opens get_or_create_dm in the active mode, disables the button while busy, then opens the DM", async () => {
  reset();
  app.context = "home";
  state.members = [member(BALA, "Bala Raman")];
  const pending = deferred();
  rpc.getOrCreateDm = () => pending.promise;
  await withMounted(h(HubSidebar), async ({ ui }) => {
    await type(ui.getByPlaceholderText("Search people, lists..."), "bala");
    const button = ui.getByText("Bala Raman").closest("button");
    await click(button);
    assert.deepEqual(rpc.calls, [["dm", BALA, "home"]]);
    assert.equal(button.disabled, true, "disabled while the DM is opening");
    await act(async () => { pending.resolve({ id: "dm-42" }); await new Promise((r) => setTimeout(r, 10)); });
    assert.deepEqual(navigations.at(-1), { to: "/team/$conversationId", params: { conversationId: "dm-42" } });
  });
});

test("HUB-017: a failed DM open toasts the domain error message", async () => {
  reset();
  state.members = [member(BALA, "Bala Raman")];
  const err = new Error("permission denied for function get_or_create_dm");
  rpc.getOrCreateDm = async () => { throw err; };
  await withMounted(h(HubSidebar), async ({ ui }) => {
    await type(ui.getByPlaceholderText("Search people, lists..."), "bala");
    const button = ui.getByText("Bala Raman").closest("button");
    await click(button);
    assert.deepEqual(toasts.error, [domainErrorMessage(err)]);
    assert.equal(button.disabled, false, "the button is usable again");
    assert.equal(navigations.length, 0);
  });
});

// ------------------------------------------------------------ New group ---

test("HUB-020: New group asks for a name, then a member, then creates the group in the active mode, refetches and opens it", async () => {
  reset();
  app.context = "work";
  state.members = [member(BALA, "Bala Raman"), member(CHITRA, "Chitra Rao")];
  rpc.createGroup = async () => ({ id: "group-7" });
  const changes = [];
  await withMounted(h(NewGroupDialog, { open: true, onOpenChange: (v) => changes.push(v) }), async ({ ui }) => {
    const body = within(document.body);
    const create = body.getByRole("button", { name: "Create group" });
    await click(create);
    assert.deepEqual(toasts.error, ["Give the group a name."]);
    await type(body.getByPlaceholderText("Group name"), "  Design crew  ");
    await click(create);
    assert.deepEqual(toasts.error, ["Give the group a name.", "Add at least one member."]);
    assert.equal(rpc.calls.length, 0);
    await click(body.getByText("Bala Raman").closest("button"));
    await click(create);
    assert.deepEqual(rpc.calls, [["group", "Design crew", [BALA], "work"]]);
    assert.equal(state.refetchCalls, 1);
    assert.deepEqual(changes, [false]);
    assert.deepEqual(navigations.at(-1), { to: "/team/$conversationId", params: { conversationId: "group-7" } });
    void ui;
  });
});

test("HUB-021: the New group and rail pickers offer only connected people, never the viewer or a stranger (B-37)", async () => {
  reset();
  state.members = [member(ME, "Asha Me"), member(BALA, "Bala Raman"), member(ZED, "Zed Stranger")];
  db.tables.contact_requests = [{ id: "r1", requester_profile_id: ME, addressee_profile_id: BALA, status: "accepted", created_at: "2026-12-01T00:00:00Z" }];
  await withMounted(h(NewGroupDialog, { open: true, onOpenChange: () => {} }), async () => {
    const body = within(document.body);
    assert.ok(body.queryByText("Bala Raman"), "the connected contact is offered");
    assert.equal(Boolean(body.queryByText("Zed Stranger")), false, "a person who is not connected is offered in New group");
    assert.equal(Boolean(body.queryByText("Asha Me")), false, "the viewer is offered in New group");
  });
  await withMounted(h(HubSidebar), async ({ ui }) => {
    await type(ui.getByPlaceholderText("Search people, lists..."), "a");
    assert.equal(Boolean(ui.queryByText("Zed Stranger")), false, "the rail offers to message a person who is not connected");
    assert.equal(Boolean(ui.queryByText("Asha Me")), false, "the rail offers to message yourself");
  });
});

// ---------------------------------------------------- Work/Home badge ---

test("HUB-015: the inactive mode toggle shows an unread badge only when the other mode has unread above 0", async () => {
  reset();
  app.context = "work";
  state.otherUnread = { mode: "home", unread: 4 };
  await withMounted(h(TopNav), async ({ ui }) => {
    const home = ui.getByRole("button", { name: /Home/ });
    const work = ui.getByRole("button", { name: /Work/ });
    assert.equal(Boolean(within(home).queryByLabelText("4 unread in Home")), true);
    assert.equal(Boolean(within(work).queryByLabelText(/unread in/)), false, "the active mode has no badge");
  });
  state.otherUnread = { mode: "home", unread: 0 };
  await withMounted(h(TopNav), async ({ ui }) => {
    assert.equal(Boolean(ui.queryByLabelText(/unread in/)), false, "no badge at zero");
  });
  state.otherUnread = { mode: "home", unread: 250 };
  await withMounted(h(TopNav), async ({ ui }) => {
    assert.equal(ui.getByLabelText("250 unread in Home").textContent, "99+");
  });
});

// ------------------------------------------------------- Contacts drawer ---

function seedContacts() {
  db.tables.contact_requests = [
    { id: "acc-1", requester_profile_id: ME, addressee_profile_id: BALA, status: "accepted", created_at: "2026-12-01T00:00:00Z" },
    { id: "acc-2", requester_profile_id: CHITRA, addressee_profile_id: ME, status: "accepted", created_at: "2026-12-01T00:00:00Z" },
    { id: "in-1", requester_profile_id: ZED, addressee_profile_id: ME, status: "pending", created_at: "2026-12-02T00:00:00Z" },
    { id: "out-1", requester_profile_id: ME, addressee_profile_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", status: "pending", created_at: "2026-12-02T00:00:00Z" },
  ];
  db.tables.invitations = [
    { id: "inv-1", email: "one@example.com", token: "tok-1", status: "pending", created_at: "2026-12-03T00:00:00Z" },
    { id: "inv-2", email: "two@example.com", token: "tok-2", status: "pending", created_at: "2026-12-03T00:00:00Z" },
    { id: "inv-3", email: "old@example.com", token: "tok-3", status: "revoked", created_at: "2026-12-03T00:00:00Z" },
  ];
  db.tables.public_identities = [];
}
const tabButton = (label) => within(document.body).getAllByRole("button").find((b) => b.textContent.startsWith(label));

test("HUB-032: the Contacts drawer has Add people, Contacts (count), Requests (incoming count) and Invites (pending count), and resets on close", async () => {
  reset();
  seedContacts();
  let open = true;
  const element = () => h(ContactsDialog, { open, onOpenChange: (v) => { open = v; } });
  const { ui, qc } = await mount(element());
  try {
    await waitFor(() => tabButton("Contacts").textContent === "Contacts2");
    assert.equal(tabButton("Add people").textContent, "Add people");
    assert.equal(tabButton("Requests").textContent, "Requests1");
    assert.equal(tabButton("Invites").textContent, "Invites2", "only pending invitations count");
    await type(within(document.body).getByLabelText("Phone, email or Katalist link"), "+91900");
    await click(tabButton("Invites"));
    assert.ok(within(document.body).queryByPlaceholderText("name@company.com"));
    open = false;
    await act(async () => ui.rerender(h(QueryClientProvider, { client: qc }, element())));
    open = true;
    await act(async () => ui.rerender(h(QueryClientProvider, { client: qc }, element())));
    await settle();
    assert.ok(within(document.body).queryByLabelText("Phone, email or Katalist link"), "the drawer reopens on Add people");
    assert.equal(within(document.body).getByLabelText("Phone, email or Katalist link").value, "", "the lookup query is cleared");
  } finally { cleanup(); qc.clear(); }
});

test("HUB-033: Find needs 3 characters, shows Finding…, and each lookup state has its label", async () => {
  reset();
  seedContacts();
  await withMounted(h(ContactsDialog, { open: true, onOpenChange: () => {} }), async () => {
    const body = within(document.body);
    const input = body.getByLabelText("Phone, email or Katalist link");
    const find = () => body.getByRole("button", { name: /^(Find|Finding…)$/ });
    await type(input, "ab");
    assert.equal(find().disabled, true, "Find is disabled under 3 characters");
    const pending = deferred();
    rpc.find = () => pending.promise;
    await type(input, "+919000000002");
    assert.equal(find().disabled, false);
    await click(find());
    assert.equal(find().textContent, "Finding…");
    assert.equal(find().disabled, true);
    await act(async () => { pending.resolve(null); await new Promise((r) => setTimeout(r, 10)); });
    assert.ok(body.queryByText("No Katalist account matches that exactly."));
    const cases = [["self", "That’s you"], ["connected", "Connected"], ["pending_out", "Requested"], ["pending_in", "Accept their request"], ["none", "Connect"]];
    for (const [i, [kind, label]] of cases.entries()) {
      rpc.find = async () => ({ profile_id: BALA, display_name: "Bala Raman", avatar_url: null, state: kind, request_id: kind === "pending_in" ? "in-9" : null });
      await type(input, `+91900000001${i}`);
      await click(find());
      await settle();
      assert.ok(body.queryByText(label), `state ${kind} shows "${label}"`);
    }
  });
});

test("HUB-033: a stale lookup answer is ignored once the query changed", async () => {
  reset();
  seedContacts();
  await withMounted(h(ContactsDialog, { open: true, onOpenChange: () => {} }), async () => {
    const body = within(document.body);
    const input = body.getByLabelText("Phone, email or Katalist link");
    const first = deferred();
    rpc.find = () => first.promise;
    await type(input, "+919000000001");
    await click(body.getByRole("button", { name: "Find" }));
    await type(input, "+919000000003");
    await act(async () => { first.resolve({ profile_id: BALA, display_name: "Bala Raman", avatar_url: null, state: "none", request_id: null }); await new Promise((r) => setTimeout(r, 10)); });
    assert.equal(Boolean(body.queryByText("Bala Raman")), false, "the answer for the old query is shown under the new query");
    rpc.find = async () => ({ profile_id: CHITRA, display_name: "Chitra Rao", avatar_url: null, state: "none", request_id: null });
    await click(body.getByRole("button", { name: "Find" }));
    await settle();
    assert.equal(Boolean(body.queryByText("Chitra Rao")), true);
    assert.equal(Boolean(body.queryByText("Bala Raman")), false);
  });
});

test("HUB-037: Requests offer Approve and Decline for incoming and Cancel for outgoing rows", async () => {
  reset();
  seedContacts();
  await withMounted(h(ContactsDialog, { open: true, onOpenChange: () => {} }), async () => {
    const body = within(document.body);
    await waitFor(() => tabButton("Requests").textContent === "Requests1");
    await click(tabButton("Requests"));
    await waitFor(() => body.queryByText("Zed Stranger"));
    await click(body.getByRole("button", { name: /Approve/ }));
    await click(body.getByRole("button", { name: "Decline" }));
    await click(body.getByRole("button", { name: "Cancel" }));
    assert.deepEqual(rpc.calls.filter((c) => c[0] !== "find"), [["respond", "in-1", true], ["respond", "in-1", false], ["cancel", "out-1"]]);
  });
});

test("HUB-037: with no requests the empty states read 'No incoming requests.' and 'No pending requests.'", async () => {
  reset();
  db.tables.contact_requests = [];
  db.tables.invitations = [];
  await withMounted(h(ContactsDialog, { open: true, onOpenChange: () => {} }), async () => {
    await click(tabButton("Requests"));
    await settle();
    assert.ok(within(document.body).queryByText("No incoming requests."));
    assert.ok(within(document.body).queryByText("No pending requests."));
  });
});

test("HUB-042: Invites validate the email, submit on Enter, offer Link and Revoke for pending rows, and say email delivery is off", async () => {
  reset();
  seedContacts();
  const copied = [];
  Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { copied.push(t); } }, configurable: true });
  await withMounted(h(ContactsDialog, { open: true, onOpenChange: () => {} }), async () => {
    const body = within(document.body);
    await waitFor(() => tabButton("Invites").textContent === "Invites2");
    await click(tabButton("Invites"));
    assert.ok(body.queryByText(/Automatic email delivery is not enabled yet\./));
    const email = body.getByPlaceholderText("name@company.com");
    await type(email, "not-an-email");
    await act(async () => { fireEvent.keyDown(email, { key: "Enter" }); await new Promise((r) => setTimeout(r, 10)); });
    assert.deepEqual(toasts.error, ["Enter a valid email."]);
    assert.equal(rpc.calls.some((c) => c[0] === "invite"), false);
    await type(email, "new.person@example.com");
    await act(async () => { fireEvent.keyDown(email, { key: "Enter" }); await new Promise((r) => setTimeout(r, 20)); });
    assert.deepEqual(rpc.calls.filter((c) => c[0] === "invite"), [["invite", "new.person@example.com"]]);
    assert.equal(copied.at(-1), "http://localhost/auth?invite=tok-new");
    assert.equal(Boolean(body.queryByText("old@example.com")), false, "a revoked invitation is not listed");
    const row = body.getByText("one@example.com").parentElement;
    await click(within(row).getByRole("button", { name: /Link/ }));
    assert.equal(copied.at(-1), "http://localhost/auth?invite=tok-1");
    await click(within(row).getByRole("button", { name: "Revoke" }));
    assert.deepEqual(rpc.calls.filter((c) => c[0] === "revoke"), [["revoke", "inv-1"]]);
  });
});

test("HUB-043: when the account changes while a Connect is in flight, no toast and no Contacts cache refresh happen for the old account", async () => {
  reset();
  seedContacts();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await withMounted(h(ContactsDialog, { open: true, onOpenChange: () => {} }), async () => {
    const body = within(document.body);
    rpc.find = async () => ({ profile_id: CHITRA, display_name: "Chitra Rao", avatar_url: null, state: "none", request_id: null });
    await type(body.getByLabelText("Phone, email or Katalist link"), "+919000000003");
    await click(body.getByRole("button", { name: "Find" }));
    await settle();
    const pending = deferred();
    rpc.send = () => pending.promise;
    const invalidated = [];
    const original = qc.invalidateQueries.bind(qc);
    qc.invalidateQueries = (filters) => { invalidated.push(filters?.queryKey?.[0]); return original(filters); };
    await click(body.getByRole("button", { name: /Connect/ }));
    assert.deepEqual(rpc.calls.filter((c) => c[0] === "send"), [["send", CHITRA]]);
    advanceIdentityEpoch(qc, { kind: "live", profileId: ZED });
    await act(async () => { pending.resolve(); await new Promise((r) => setTimeout(r, 20)); });
    assert.deepEqual(toasts.success, [], "a toast for the old account was shown");
    assert.deepEqual(invalidated.filter((k) => String(k).startsWith("hub-")), [], "the old account's Contacts caches were refreshed");
    qc.invalidateQueries = original;
  }, qc);
});

test("HUB-043: without an account change the same Connect toasts and refreshes the Contacts caches", async () => {
  reset();
  seedContacts();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await withMounted(h(ContactsDialog, { open: true, onOpenChange: () => {} }), async () => {
    const body = within(document.body);
    rpc.find = async () => ({ profile_id: CHITRA, display_name: "Chitra Rao", avatar_url: null, state: "none", request_id: null });
    rpc.send = async () => {};
    await type(body.getByLabelText("Phone, email or Katalist link"), "+919000000003");
    await click(body.getByRole("button", { name: "Find" }));
    await settle();
    const invalidated = [];
    const original = qc.invalidateQueries.bind(qc);
    qc.invalidateQueries = (filters) => { invalidated.push(filters?.queryKey?.[0]); return original(filters); };
    await click(body.getByRole("button", { name: /Connect/ }));
    await settle();
    assert.deepEqual(toasts.success, ["Request sent to Chitra"]);
    assert.ok(invalidated.includes("hub-contact-requests"));
    assert.ok(body.queryByText("Requested"), "the lookup row moves to Requested");
    qc.invalidateQueries = original;
  }, qc);
});

// ------------------------------------------------------------ HUB-034 ---

test("HUB-034: an email lookup with no match offers Invite, which calls create_invitation and copies /auth?invite=<token>", async () => {
  reset();
  seedContacts();
  const copied = [];
  Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { copied.push(t); } }, configurable: true });
  await withMounted(h(ContactsDialog, { open: true, onOpenChange: () => {} }), async () => {
    const body = within(document.body);
    rpc.find = async () => null;
    await type(body.getByLabelText("Phone, email or Katalist link"), "new.friend@example.com");
    await click(body.getByRole("button", { name: "Find" }));
    await settle();
    assert.ok(body.queryByText("Not on Katalist yet — invite by email"), "no invite offer for an unmatched email");
    await click(body.getByRole("button", { name: /^Invite$/ }));
    await settle();
    assert.deepEqual(rpc.calls.filter((c) => c[0] === "invite"), [["invite", "new.friend@example.com"]]);
    assert.equal(copied.at(-1), "http://localhost/auth?invite=tok-new");
  });
});

test("HUB-034: a phone lookup with no match does not offer an email invite", async () => {
  reset();
  seedContacts();
  await withMounted(h(ContactsDialog, { open: true, onOpenChange: () => {} }), async () => {
    const body = within(document.body);
    rpc.find = async () => null;
    await type(body.getByLabelText("Phone, email or Katalist link"), "+919000000099");
    await click(body.getByRole("button", { name: "Find" }));
    await settle();
    assert.equal(Boolean(body.queryByText("Not on Katalist yet — invite by email")), false);
    assert.equal(rpc.calls.some((c) => c[0] === "invite"), false);
  });
});

test("HUB-034: the /auth route keeps the invite token so the invite link can be redeemed (B-41)", async () => {
  mock.module("@/features/auth/gate/AuthGate", { namedExports: { AuthGate: () => null } });
  const { Route: authRoute } = await import("../../src/routes/auth.tsx");
  const search = authRoute.validateSearch({ invite: "tok-new", redirect: "/team" });
  assert.equal(search.redirect, "/team");
  assert.equal(search.invite, "tok-new", "the invite token is dropped by /auth, so nothing can redeem it");
});
