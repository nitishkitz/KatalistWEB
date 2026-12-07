// Catalogue 03 · Team web screens: the Team rail people/conversation search
// (HubSidebar), New group (NewGroupDialog), the Contacts drawer
// (ContactsDialog) and Me → Blocked people. Unlike hub-ui-catalogue04, the
// real useTeam, useContacts, hub RPC wrappers and useBlockedPeople run here;
// only Supabase (tables + rpc) is an in-memory fake, so nothing leaves the
// process. Rows: TEAM-004, TEAM-005, TEAM-006, TEAM-007 (rail + Contacts
// dots), TEAM-019, TEAM-021, TEAM-024, TEAM-033, DM-016, DM-020, DM-022.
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
const ZED = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"; // sent ME a pending request
const EVE = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"; // ME sent a pending request
const FAY = "ffffffff-ffff-4fff-8fff-ffffffffffff"; // no relation at all
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------- fakes ---

const tables = {};
const rpcLog = [];
const rpcHandlers = {};
function from(table) {
  const st = { table, op: "select", filters: [], values: null, limit: null, single: false };
  const match = (row) => st.filters.every(([kind, col, v]) => {
    if (kind === "eq") return row[col] === v;
    if (kind === "neq") return row[col] !== v;
    if (kind === "is") return (row[col] ?? null) === v;
    if (kind === "in") return v.includes(row[col]);
    return true;
  });
  const run = () => {
    const rows = (tables[table] ??= []);
    let out = rows.filter(match).map((r) => ({ ...r }));
    if (st.limit != null) out = out.slice(0, st.limit);
    if (st.single) return { data: out[0] ?? null, error: null };
    return { data: out, error: null };
  };
  const b = {
    select: () => b,
    eq: (c, v) => { st.filters.push(["eq", c, v]); return b; },
    neq: (c, v) => { st.filters.push(["neq", c, v]); return b; },
    is: (c, v) => { st.filters.push(["is", c, v]); return b; },
    in: (c, v) => { st.filters.push(["in", c, v]); return b; },
    or: () => b,
    order: () => b,
    limit: (n) => { st.limit = n; return b; },
    abortSignal: () => b,
    maybeSingle: () => { st.single = true; return b; },
    then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
  };
  return b;
}
const supabase = {
  from,
  rpc: async (name, params) => {
    rpcLog.push([name, params]);
    const handler = rpcHandlers[name];
    if (!handler) return { data: null, error: null };
    try { return await handler(params); } catch (error) { return { data: null, error }; }
  },
};

const deferred = () => {
  let resolve; let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};
const settle = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
async function waitFor(check, { timeout = 1500 } = {}) {
  const started = Date.now();
  for (;;) {
    let ok = false;
    try { ok = Boolean(check()); } catch { ok = false; }
    if (ok) return true;
    if (Date.now() - started > timeout) return false;
    await settle(20);
  }
}

// --------------------------------------------------------------- mocks ---

const navigations = [];
const toasts = { error: [], success: [] };
const confirms = [];
let confirmAnswer = true;
const app = { context: "work" };
const state = { conversations: [], hasMore: false, refetchCalls: 0, online: new Set() };
const identities = [
  { id: ME, display_name: "Asha Me", avatar_url: null },
  { id: BALA, display_name: "Bala Raman", avatar_url: null },
  { id: CHITRA, display_name: "Chitra Rao", avatar_url: null },
  { id: ZED, display_name: "Zed Pending", avatar_url: null },
  { id: EVE, display_name: "Eve Requested", avatar_url: null },
  { id: FAY, display_name: "Fay Stranger", avatar_url: null },
];

mock.module("@tanstack/react-router", {
  namedExports: {
    useNavigate: () => (opts) => { navigations.push(opts); return Promise.resolve(); },
    useParams: () => ({}),
    useSearch: () => ({}),
    Link: ({ children, to, ...rest }) => h("a", { href: to, ...rest }, children),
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
mock.module("@/integrations/supabase/client", { namedExports: { supabase } });
mock.module("@/hooks/useSession", {
  namedExports: { useSession: () => ({ session: { access_token: "t", user: { id: ME } }, user: { id: ME, app_metadata: {} } }) },
});
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => false, isPreviewMode: () => false, demoEnabled: false } });
mock.module("@/features/people/directory", {
  namedExports: {
    fetchProfileIdentities: async () => identities.map((p) => ({ ...p })),
    getProfileIdentities: async () => identities.map((p) => ({ ...p })),
    matchAvatarByName: () => null,
    useAvatarUrl: () => null,
  },
});
mock.module("@/features/demo/seed", { namedExports: { DEMO_ROSTER: [], DEMO_ONLINE_IDS: new Set() } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: () => h("span", { "data-avatar": "" }) } });
mock.module("@/features/people/presence", { namedExports: { usePresence: () => state.online } });
mock.module("@/features/context/use-app-context", {
  namedExports: { useAppContext: () => ({ context: app.context, setContext: async () => {} }) },
});
mock.module("@/features/hub/use-conversations", {
  namedExports: {
    useConversations: () => ({
      conversations: state.conversations,
      isLoading: false,
      error: null,
      refetch: async () => { state.refetchCalls += 1; },
      hasMore: state.hasMore,
      loadMore: () => {},
      isLoadingMore: false,
    }),
  },
});
mock.module("@/features/hub/chat-read-state", {
  namedExports: {
    useConversationUnreadCount: (c) => c.unreadCount ?? 0,
    useConversationMentionCount: (c) => c.mentionCount ?? 0,
    markConversationAsRead: () => {},
  },
});
mock.module("@/features/lists/use-lists", { namedExports: { useLists: () => ({ lists: [], isLoading: false }) } });
mock.module("@/features/things/rpc", { namedExports: { isUuid: (v) => typeof v === "string" && UUID.test(v) } });

window.confirm = (message) => { confirms.push(message); return confirmAnswer; };

const { HubSidebar } = await import("@/features/hub/components/HubSidebar");
const { NewGroupDialog } = await import("@/features/hub/components/NewGroupDialog");
const { ContactsDialog } = await import("@/features/hub/components/ContactsDialog");
const { BlockedPeopleSettings } = await import("@/features/me/BlockedPeopleSettings");
const { HubContext } = await import("@/features/hub/hub-context");

function seed() {
  for (const k of Object.keys(tables)) delete tables[k];
  tables.contact_requests = [
    { id: "acc-1", requester_profile_id: ME, addressee_profile_id: BALA, status: "accepted", created_at: "2026-12-01T00:00:00Z" },
    { id: "acc-2", requester_profile_id: CHITRA, addressee_profile_id: ME, status: "accepted", created_at: "2026-12-01T00:00:00Z" },
    { id: "in-1", requester_profile_id: ZED, addressee_profile_id: ME, status: "pending", created_at: "2026-12-02T00:00:00Z" },
    { id: "out-1", requester_profile_id: ME, addressee_profile_id: EVE, status: "pending", created_at: "2026-12-02T00:00:00Z" },
  ];
  tables.profiles = [
    { id: ME, email: "asha@example.com", phone_e164: null, occupation: "Lead", created_at: "2026-01-01T00:00:00Z" },
    { id: BALA, email: null, phone_e164: null, occupation: "Designer", created_at: "2026-01-01T00:00:00Z" },
    { id: CHITRA, email: null, phone_e164: null, occupation: "Planner", created_at: "2026-01-01T00:00:00Z" },
    { id: ZED, email: null, phone_e164: null, occupation: "Designer", created_at: "2026-01-01T00:00:00Z" },
    { id: EVE, email: null, phone_e164: null, occupation: "Designer", created_at: "2026-01-01T00:00:00Z" },
    { id: FAY, email: null, phone_e164: null, occupation: "Designer", created_at: "2026-01-01T00:00:00Z" },
  ];
  tables.public_identities = identities.map((p) => ({ id: p.id, occupation: tables.profiles.find((r) => r.id === p.id)?.occupation ?? null }));
  tables.invitations = [
    { id: "inv-1", email: "one@example.com", token: "tok-1", status: "pending", created_at: "2026-12-03T00:00:00Z" },
  ];
}
function reset() {
  seed();
  navigations.length = 0;
  toasts.error.length = 0;
  toasts.success.length = 0;
  confirms.length = 0;
  confirmAnswer = true;
  rpcLog.length = 0;
  for (const k of Object.keys(rpcHandlers)) delete rpcHandlers[k];
  rpcHandlers.my_connect_handle = async () => ({ data: "asha-me", error: null });
  rpcHandlers.get_or_create_dm = async (p) => ({ data: [{ id: `dm-${p.p_other_profile_id}` }], error: null });
  rpcHandlers.create_group = async () => ({ data: [{ id: "group-new" }], error: null });
  app.context = "work";
  Object.assign(state, { conversations: [], hasMore: false, refetchCalls: 0, online: new Set() });
}

const newQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
async function withMounted(element, fn, qc = newQc()) {
  let ui;
  await act(async () => {
    ui = render(h(QueryClientProvider, { client: qc }, h(HubContext.Provider, { value: { openContacts: () => {} } }, element)));
  });
  await settle(40);
  try { await fn({ ui, qc, body: within(document.body) }); } finally { cleanup(); qc.clear(); }
}
const click = (el) => act(async () => { fireEvent.click(el); await new Promise((r) => setTimeout(r, 15)); });
const type = (el, value) => act(async () => { fireEvent.change(el, { target: { value } }); await new Promise((r) => setTimeout(r, 15)); });
const rpcCalls = (name) => rpcLog.filter(([n]) => n === name).map(([, p]) => p);
const tabButton = (label) => within(document.body).getAllByRole("button").find((b) => b.textContent.startsWith(label));
const conversation = (over) => ({
  id: over.id, kind: "group", context: "work", title: over.id, avatarUrl: null, ownerId: ME, others: [], memberCount: 3,
  lastMessage: null, lastAt: null, lastAuthor: null, lastAuthorId: null, unreadCount: 0, mentionCount: 0, ...over,
});
const person = (id, name) => ({ id, name, initials: name.slice(0, 2), avatarUrl: null });
const railSearch = (ui) => ui.getByPlaceholderText("Search people, lists...");
const peopleSection = (ui) => ui.queryByText("People")?.parentElement ?? null;
const peopleNames = (ui) => {
  const section = peopleSection(ui);
  return section ? [...section.querySelectorAll("button")].map((b) => b.querySelector("span.min-w-0 > span")?.textContent) : [];
};

// ------------------------------------------------------- TEAM-004 search ---

test("TEAM-004: rail search shows people matching name or occupation under People", async () => {
  reset();
  await withMounted(h(HubSidebar), async ({ ui }) => {
    await waitFor(() => true);
    await type(railSearch(ui), "bala");
    assert.ok(await waitFor(() => peopleNames(ui).includes("Bala Raman")), "Bala is found by name");
    await type(railSearch(ui), "planner");
    assert.ok(await waitFor(() => peopleNames(ui).includes("Chitra Rao")), "Chitra is found by occupation");
    assert.equal(peopleNames(ui).includes("Bala Raman"), false, "a non-matching person is not listed");
  });
});

test("TEAM-004: rail search matches conversations by title, last message and participant name", async () => {
  reset();
  state.conversations = [
    conversation({ id: "c-title", title: "Launch crew", lastMessage: "see you", others: [person(BALA, "Bala Raman")] }),
    conversation({ id: "c-last", title: "Ops", lastMessage: "the launch is Friday", others: [person(BALA, "Bala Raman")] }),
    conversation({ id: "c-member", title: "Weekend plan", lastMessage: "pizza", others: [person(CHITRA, "Chitra Rao"), person(BALA, "Bala Raman")] }),
    conversation({ id: "c-none", title: "Budget", lastMessage: "numbers", others: [person(BALA, "Bala Raman")] }),
  ];
  await withMounted(h(HubSidebar), async ({ ui }) => {
    await type(railSearch(ui), "launch");
    assert.ok(ui.queryByText("Launch crew"), "title match");
    assert.ok(ui.queryByText("Ops"), "last-message match");
    assert.equal(Boolean(ui.queryByText("Budget")), false);
    await type(railSearch(ui), "chitra");
    assert.ok(ui.queryByText("Weekend plan"), "a conversation whose participant matches the query is not shown");
    assert.equal(Boolean(ui.queryByText("Budget")), false);
  });
});

test("TEAM-004: no conversation match says 'No matches in loaded conversations.' and, with more pages, notes that search covers loaded ones", async () => {
  reset();
  state.conversations = [conversation({ id: "c1", title: "Launch crew", lastMessage: "hi" })];
  state.hasMore = true;
  await withMounted(h(HubSidebar), async ({ ui }) => {
    assert.equal(Boolean(ui.queryByText("Search covers loaded conversations. Load more to include older ones.")), false, "the note only shows while searching");
    await type(railSearch(ui), "zzzz");
    assert.ok(ui.queryByText("No matches in loaded conversations."));
    assert.ok(ui.queryByText("Search covers loaded conversations. Load more to include older ones."));
  });
  state.hasMore = false;
  await withMounted(h(HubSidebar), async ({ ui }) => {
    await type(railSearch(ui), "zzzz");
    assert.ok(ui.queryByText("No matches in loaded conversations."));
    assert.equal(Boolean(ui.queryByText("Search covers loaded conversations. Load more to include older ones.")), false, "no note when every conversation is loaded");
  });
});

// ------------------------------------------------ TEAM-005 connected only ---

test("TEAM-005: rail people search lists only connected people, never the viewer or pending-request counterparts (B-W-C1)", async () => {
  reset();
  await withMounted(h(HubSidebar), async ({ ui }) => {
    await type(railSearch(ui), "e"); // matches every seeded name
    await waitFor(() => peopleNames(ui).length > 0);
    const names = peopleNames(ui);
    assert.ok(names.includes("Bala Raman") && names.includes("Chitra Rao"), `connected people are listed: ${names}`);
    const extra = names.filter((n) => !["Bala Raman", "Chitra Rao"].includes(n));
    assert.deepEqual(extra, [], `self, pending or unrelated people are offered to message: ${extra.join(", ")}`);
  });
});

test("TEAM-005: New group offers only connected people, never the viewer or pending-request counterparts (B-W-C1)", async () => {
  reset();
  await withMounted(h(NewGroupDialog, { open: true, onOpenChange: () => {} }), async ({ body }) => {
    await waitFor(() => body.queryByText("Bala Raman"));
    assert.ok(body.queryByText("Bala Raman"));
    assert.ok(body.queryByText("Chitra Rao"));
    for (const name of ["Asha Me", "Zed Pending", "Eve Requested", "Fay Stranger"]) {
      assert.equal(Boolean(body.queryByText(name)), false, `${name} is offered in New group`);
    }
  });
});

// ------------------------------------------------------- TEAM-006 open DM ---

test("TEAM-006: tapping a connected person runs get_or_create_dm(p_other_profile_id, p_context) in the active mode and opens the DM", async () => {
  reset();
  app.context = "home";
  await withMounted(h(HubSidebar), async ({ ui }) => {
    await type(railSearch(ui), "bala");
    await waitFor(() => peopleNames(ui).includes("Bala Raman"));
    await click(ui.getByText("Bala Raman").closest("button"));
    assert.deepEqual(rpcCalls("get_or_create_dm"), [{ p_other_profile_id: BALA, p_context: "home" }]);
    assert.deepEqual(navigations.at(-1), { to: "/team/$conversationId", params: { conversationId: `dm-${BALA}` } });
  });
});

test("TEAM-006: a failed DM shows a safe message (no raw database text) and stays on Team", async () => {
  reset();
  rpcHandlers.get_or_create_dm = async () => ({ data: null, error: { code: "42501", message: "permission denied for function get_or_create_dm" } });
  await withMounted(h(HubSidebar), async ({ ui }) => {
    await type(railSearch(ui), "bala");
    await waitFor(() => peopleNames(ui).includes("Bala Raman"));
    const button = ui.getByText("Bala Raman").closest("button");
    await click(button);
    assert.equal(toasts.error.length, 1);
    assert.equal(/permission denied for function|get_or_create_dm/.test(toasts.error[0]), false, `raw error leaked: ${toasts.error[0]}`);
    assert.equal(navigations.length, 0, "the user stays on Team");
    assert.equal(button.disabled, false, "the person can be tapped again");
  });
});

test("TEAM-006: a double tap while the DM is opening opens one DM", async () => {
  reset();
  const pending = deferred();
  rpcHandlers.get_or_create_dm = () => pending.promise;
  await withMounted(h(HubSidebar), async ({ ui }) => {
    await type(railSearch(ui), "bala");
    await waitFor(() => peopleNames(ui).includes("Bala Raman"));
    const button = ui.getByText("Bala Raman").closest("button");
    await click(button);
    await click(button);
    await act(async () => { pending.resolve({ data: [{ id: "dm-once" }], error: null }); await new Promise((r) => setTimeout(r, 15)); });
    assert.equal(rpcCalls("get_or_create_dm").length, 1, "the second tap started another get_or_create_dm");
    assert.equal(navigations.filter((n) => n.to === "/team/$conversationId").length, 1);
  });
});

// ---------------------------------------------- TEAM-007 presence surfaces ---

test("TEAM-007: an online person shows the online dot in rail people results and DM rows, and Contacts reads ' · Online'", async () => {
  reset();
  state.online = new Set([BALA]);
  state.conversations = [
    conversation({ id: "dm-bala", kind: "dm", title: "Bala Raman", others: [person(BALA, "Bala Raman")], lastMessage: "hi" }),
    conversation({ id: "dm-chitra", kind: "dm", title: "Chitra Rao", others: [person(CHITRA, "Chitra Rao")], lastMessage: "yo" }),
  ];
  const dot = (el) => Boolean(el.querySelector(".bg-\\[\\#12a15f\\]"));
  await withMounted(h(HubSidebar), async ({ ui }) => {
    assert.equal(dot(ui.getByText("Bala Raman").closest("button")), true, "Bala's DM row shows online");
    assert.equal(dot(ui.getByText("Chitra Rao").closest("button")), false, "Chitra's DM row shows offline");
    await type(railSearch(ui), "raman");
    await waitFor(() => peopleNames(ui).includes("Bala Raman"));
    const result = [...peopleSection(ui).querySelectorAll("button")].find((b) => b.textContent.includes("Bala Raman"));
    assert.equal(dot(result), true, "the people result shows online");
  });
  await withMounted(h(ContactsDialog, { open: true, onOpenChange: () => {} }), async ({ body }) => {
    await waitFor(() => tabButton("Contacts")?.textContent === "Contacts2");
    await click(tabButton("Contacts"));
    await waitFor(() => body.queryByText("Bala Raman"));
    assert.match(body.getByText("Bala Raman").parentElement.textContent, /Designer · Online/);
    assert.equal(/Online/.test(body.getByText("Chitra Rao").parentElement.textContent), false);
  });
});

// ------------------------------------------------------ TEAM-019 Disconnect ---

test("TEAM-019: Disconnect asks 'Disconnect from <First>? …', runs disconnect_contact and toasts 'Disconnected from <First>'", async () => {
  reset();
  rpcHandlers.disconnect_contact = async (p) => {
    tables.contact_requests = tables.contact_requests.filter((r) => !(r.status === "accepted" && [r.requester_profile_id, r.addressee_profile_id].includes(p.p_other_profile_id)));
    return { data: null, error: null };
  };
  await withMounted(h(ContactsDialog, { open: true, onOpenChange: () => {} }), async ({ body }) => {
    await waitFor(() => tabButton("Contacts")?.textContent === "Contacts2");
    await click(tabButton("Contacts"));
    await waitFor(() => body.queryByText("Bala Raman"));
    const row = () => body.getByText("Bala Raman").closest("div.flex-wrap");
    confirmAnswer = false;
    await click(within(row()).getByRole("button", { name: "Disconnect" }));
    assert.deepEqual(confirms, ["Disconnect from Bala? Shared Lists and history stay as they are."]);
    assert.equal(rpcCalls("disconnect_contact").length, 0, "cancelling the confirm does nothing");
    confirmAnswer = true;
    await click(within(row()).getByRole("button", { name: "Disconnect" }));
    assert.deepEqual(rpcCalls("disconnect_contact"), [{ p_other_profile_id: BALA }]);
    assert.deepEqual(toasts.success, ["Disconnected from Bala"]);
    assert.ok(await waitFor(() => !body.queryByText("Bala Raman")), "Bala leaves the Contacts list");
  });
});

// ----------------------------------------------- TEAM-021 block refreshes ---

test("TEAM-021: blocking from Contacts updates Me → Blocked people at once and refreshes the conversation sidebar (B-W-C5)", async () => {
  reset();
  const blocks = [];
  rpcHandlers.list_my_blocks = async () => ({ data: blocks.map((b) => ({ ...b })), error: null });
  rpcHandlers.block_contact = async (p) => {
    blocks.push({ profile_id: p.p_other_profile_id, display_name: "Bala Raman", blocked_at: "2026-12-07T09:00:00Z" });
    tables.contact_requests = tables.contact_requests.filter((r) => !(r.status === "accepted" && [r.requester_profile_id, r.addressee_profile_id].includes(p.p_other_profile_id)));
    return { data: null, error: null };
  };
  const qc = newQc();
  const invalidated = [];
  const original = qc.invalidateQueries.bind(qc);
  qc.invalidateQueries = (filters) => { invalidated.push(filters?.queryKey?.[0]); return original(filters); };
  const both = h("div", null, h(BlockedPeopleSettings), h(ContactsDialog, { open: true, onOpenChange: () => {} }));
  await withMounted(both, async ({ body }) => {
    assert.ok(await waitFor(() => body.queryByText("You haven’t blocked anyone.")));
    await waitFor(() => tabButton("Contacts")?.textContent === "Contacts2");
    await click(tabButton("Contacts"));
    await waitFor(() => body.queryByText("Bala Raman"));
    await click(within(body.getByText("Bala Raman").closest("div.flex-wrap")).getByRole("button", { name: "Block" }));
    assert.deepEqual(confirms, ["Block Bala? They can't send you requests, Things or messages."]);
    assert.deepEqual(rpcCalls("block_contact"), [{ p_other_profile_id: BALA }]);
    assert.deepEqual(toasts.success, ["Bala is blocked"]);
    const listed = await waitFor(() => body.queryByRole("list", { name: "Blocked people" })?.textContent.includes("Bala Raman"), { timeout: 600 });
    const problems = [];
    if (!listed) problems.push("Me → Blocked people does not show the newly blocked person");
    if (!invalidated.includes("my-blocks")) problems.push("my-blocks is not invalidated");
    if (!invalidated.includes("hub-conversations")) problems.push("hub-conversations (the sidebar) is not invalidated");
    assert.deepEqual(problems, [], `after a block: ${problems.join("; ")} (invalidated: ${invalidated.join(", ")})`);
  }, qc);
});

// --------------------------------------------------------- TEAM-024 Invites ---

test("TEAM-024: Create invite validates the email, runs create_invitation and lists it under pending with Link and Revoke (revoke_invitation)", async () => {
  reset();
  const copied = [];
  Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { copied.push(t); } }, configurable: true });
  rpcHandlers.create_invitation = async (p) => {
    const row = { id: "inv-new", email: p.p_email, token: "tok-new", status: "pending", created_at: "2026-12-07T00:00:00Z" };
    tables.invitations.unshift(row);
    return { data: [{ id: row.id, token: row.token, email: row.email }], error: null };
  };
  rpcHandlers.revoke_invitation = async (p) => {
    for (const r of tables.invitations) if (r.id === p.p_id) r.status = "revoked";
    return { data: null, error: null };
  };
  await withMounted(h(ContactsDialog, { open: true, onOpenChange: () => {} }), async ({ body }) => {
    await waitFor(() => tabButton("Invites")?.textContent === "Invites1");
    await click(tabButton("Invites"));
    const email = body.getByPlaceholderText("name@company.com");
    const create = body.getByRole("button", { name: "Create invite" });
    await type(email, "nobody@");
    await click(create);
    assert.deepEqual(toasts.error, ["Enter a valid email."]);
    assert.equal(rpcCalls("create_invitation").length, 0);
    await type(email, "  new.person@example.com ");
    await click(create);
    await settle(30);
    assert.deepEqual(rpcCalls("create_invitation"), [{ p_email: "new.person@example.com" }]);
    assert.equal(copied.at(-1), "http://localhost/auth?invite=tok-new", "the invite link is copied");
    assert.equal(email.value, "", "the email box clears");
    assert.ok(await waitFor(() => body.queryByText("new.person@example.com")), "the new invite is listed under pending");
    assert.equal(tabButton("Invites").textContent, "Invites2");
    const row = body.getByText("new.person@example.com").parentElement;
    await click(within(row).getByRole("button", { name: /Link/ }));
    assert.equal(copied.at(-1), "http://localhost/auth?invite=tok-new", "Link re-copies (resend) the invite");
    await click(within(row).getByRole("button", { name: "Revoke" }));
    assert.deepEqual(rpcCalls("revoke_invitation"), [{ p_id: "inv-new" }]);
    assert.ok(await waitFor(() => !body.queryByText("new.person@example.com")), "a revoked invite leaves the pending list");
  });
});

// ------------------------------------------------------ TEAM-033 a11y names ---

function accessibleNameOf(input) {
  const aria = input.getAttribute("aria-label")?.trim();
  if (aria) return aria;
  const by = input.getAttribute("aria-labelledby");
  if (by) return by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim();
  if (input.id) {
    const forLabel = document.querySelector(`label[for="${input.id}"]`);
    if (forLabel?.textContent.trim()) return forLabel.textContent.trim();
  }
  const wrapping = input.closest("label");
  if (wrapping?.textContent.trim()) return wrapping.textContent.trim();
  return input.getAttribute("title")?.trim() ?? "";
}

test("TEAM-033: the rail 'Search people, lists...' and New group 'Search people' inputs have accessible names, not placeholder only", async () => {
  reset();
  const unnamed = [];
  await withMounted(h(HubSidebar), async ({ ui }) => {
    if (!/search/i.test(accessibleNameOf(railSearch(ui)))) unnamed.push("rail 'Search people, lists...'");
  });
  await withMounted(h(NewGroupDialog, { open: true, onOpenChange: () => {} }), async ({ body }) => {
    if (!/search/i.test(accessibleNameOf(body.getByPlaceholderText("Search people")))) unnamed.push("New group 'Search people'");
    if (!/name/i.test(accessibleNameOf(body.getByPlaceholderText("Group name")))) unnamed.push("New group 'Group name'");
  });
  assert.deepEqual(unnamed, [], `inputs with a placeholder only and no accessible name: ${unnamed.join(", ")}`);
});

test("TEAM-033: an online dot has a text alternative, not colour only", async () => {
  reset();
  state.online = new Set([BALA]);
  state.conversations = [conversation({ id: "dm-bala", kind: "dm", title: "Bala Raman", others: [person(BALA, "Bala Raman")], lastMessage: "hi" })];
  await withMounted(h(HubSidebar), async ({ ui }) => {
    const row = ui.getByText("Bala Raman").closest("button");
    const dot = row.querySelector(".bg-\\[\\#12a15f\\]");
    assert.ok(dot, "the online dot is drawn");
    const alt = [dot.getAttribute("aria-label"), dot.getAttribute("title"), row.getAttribute("aria-label"), ...[...row.querySelectorAll(".sr-only")].map((n) => n.textContent)].filter(Boolean).join(" ");
    assert.match(alt, /online/i, "the online state is conveyed by colour only");
  });
});

// ------------------------------------------------------------ DM-016 group ---

test("DM-016: Create group needs a name and a member, shows 'Creating…', calls create_group(p_name, p_member_ids, p_context) and opens the group", async () => {
  reset();
  app.context = "home";
  const pending = deferred();
  rpcHandlers.create_group = () => pending.promise;
  const changes = [];
  await withMounted(h(NewGroupDialog, { open: true, onOpenChange: (v) => changes.push(v) }), async ({ body }) => {
    await waitFor(() => body.queryByText("Bala Raman"));
    const create = () => body.getByRole("button", { name: /^(Create group|Creating…)$/ });
    await click(create());
    assert.deepEqual(toasts.error, ["Give the group a name."]);
    await type(body.getByPlaceholderText("Group name"), "  Design crew ");
    await click(create());
    assert.deepEqual(toasts.error, ["Give the group a name.", "Add at least one member."]);
    assert.equal(rpcCalls("create_group").length, 0);
    await click(body.getByText("Bala Raman").closest("button"));
    await click(body.getByText("Chitra Rao").closest("button"));
    await click(create());
    assert.equal(create().textContent, "Creating…");
    assert.equal(create().disabled, true);
    await act(async () => { pending.resolve({ data: [{ id: "group-7" }], error: null }); await new Promise((r) => setTimeout(r, 20)); });
    assert.deepEqual(rpcCalls("create_group"), [{ p_name: "Design crew", p_member_ids: [BALA, CHITRA], p_context: "home" }]);
    assert.deepEqual(changes, [false], "the sheet closes");
    assert.deepEqual(navigations.at(-1), { to: "/team/$conversationId", params: { conversationId: "group-7" } });
  });
});

test("DM-016: one unconnected member aborts create_group with 42501; the sheet stays open with the choices kept", async () => {
  reset();
  rpcHandlers.create_group = async () => ({ data: null, error: { code: "42501", message: "permission denied: not connected to every member" } });
  const changes = [];
  await withMounted(h(NewGroupDialog, { open: true, onOpenChange: (v) => changes.push(v) }), async ({ body }) => {
    await waitFor(() => body.queryByText("Bala Raman"));
    await type(body.getByPlaceholderText("Group name"), "Crew");
    await click(body.getByText("Bala Raman").closest("button"));
    await click(body.getByRole("button", { name: "Create group" }));
    assert.equal(rpcCalls("create_group").length, 1);
    assert.deepEqual(toasts.error, ["You don’t have permission to do that."]);
    assert.deepEqual(changes, [], "the sheet was closed");
    assert.equal(navigations.length, 0);
    assert.equal(body.getByPlaceholderText("Group name").value, "Crew", "the name is kept");
    assert.ok(body.queryByRole("button", { name: "Remove Bala Raman" }), "the picked member is kept");
    assert.equal(body.getByRole("button", { name: "Create group" }).disabled, false);
  });
});

// ------------------------------------------------- DM-020 Contacts actions ---

test("DM-020: Message on a contact without a profile uuid says 'This contact cannot be messaged yet.' and opens nothing", async () => {
  reset();
  tables.contact_requests.push({ id: "acc-legacy", requester_profile_id: "legacy-actor-7", addressee_profile_id: ME, status: "accepted", created_at: "2026-12-01T00:00:00Z" });
  await withMounted(h(ContactsDialog, { open: true, onOpenChange: () => {} }), async ({ body }) => {
    await waitFor(() => tabButton("Contacts")?.textContent === "Contacts3");
    await click(tabButton("Contacts"));
    await waitFor(() => body.queryAllByText("Member").length > 0);
    const row = body.getAllByText("Member")[0].closest("div.flex-wrap");
    await click(within(row).getByRole("button", { name: /Message/ }));
    assert.deepEqual(toasts.error, ["This contact cannot be messaged yet."]);
    assert.equal(rpcCalls("get_or_create_dm").length, 0);
    assert.equal(navigations.length, 0);
  });
});

test("DM-020: 'Call <name>' opens the DM at /team/$id?start=call and closes the drawer", async () => {
  reset();
  const changes = [];
  await withMounted(h(ContactsDialog, { open: true, onOpenChange: (v) => changes.push(v) }), async ({ body }) => {
    await waitFor(() => tabButton("Contacts")?.textContent === "Contacts2");
    await click(tabButton("Contacts"));
    await waitFor(() => body.queryByText("Bala Raman"));
    await click(body.getByRole("button", { name: "Call Bala Raman" }));
    assert.deepEqual(rpcCalls("get_or_create_dm"), [{ p_other_profile_id: BALA, p_context: "work" }]);
    assert.deepEqual(navigations.at(-1), { to: "/team/$conversationId", params: { conversationId: `dm-${BALA}` }, search: { start: "call" } });
    assert.deepEqual(changes, [false]);
    await click(tabButton("Contacts"));
  });
});

// ------------------------------------------------------- DM-022 badge titles ---

test("DM-022: unknown unread and mention counts carry the titles 'Unread count unavailable' and 'Mention count unavailable'", async () => {
  reset();
  state.conversations = [
    conversation({ id: "unknown", title: "Unknown group", unreadCount: "unknown", mentionCount: "unknown", lastMessage: "?" }),
    conversation({ id: "known", title: "Known group", unreadCount: 3, mentionCount: 2, lastMessage: "hey" }),
  ];
  await withMounted(h(HubSidebar), async ({ ui }) => {
    const unknown = ui.getByText("Unknown group").closest("button");
    assert.ok(unknown.querySelector('[title="Unread count unavailable"]'), "the unknown unread badge has its title");
    assert.ok(unknown.querySelector('[title="Mention count unavailable"]'), "the unknown mention badge has its title");
    const known = ui.getByText("Known group").closest("button");
    assert.ok(known.querySelector('[title="2 mentions"]'), "a known mention count has a title");
    assert.ok(ui.queryByText("Some unread counts are unavailable."), "the rail says some counts are unavailable");
  });
});
