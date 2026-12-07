import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, afterEach, beforeEach } from "node:test";
import { createElement as h, Fragment, act, createContext, useContext, cloneElement } from "react";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 04 · web bell panel rows FEED-003, FEED-013 to FEED-016,
 * FEED-018, FEED-019, FEED-021, FEED-022 and FEED-023. The real
 * NotificationBell, useNotifications and useNotificationTargets run against
 * an in-memory Supabase stand-in (no network). Popover, Dialog and the
 * dropdown are replaced by small open-state-aware stand-ins so the flows can
 * be driven in jsdom.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ME_PROFILE = "profile-me";
const ME_ACTOR = "actor-me";
const OTHER_ACTOR = "actor-ravi";
const THING = "44444444-4444-4444-8444-444444444444";
const DM = "55555555-5555-4555-8555-555555555555";
const LIST = "66666666-6666-4666-8666-666666666666";

const state = {};
function reset() {
  Object.assign(state, {
    user: { id: ME_PROFILE },
    notifications: () => ({ data: [], error: null }),
    tables: {},
    rpc: {},
    calls: [],
    rpcCalls: [],
    toasts: { success: [], error: [] },
    navigations: [],
    thingRpc: [],
    thingRpcImpl: {},
    people: [],
    selectedRead: [],
  });
  state.rpc.unread_notification_count = () => ({ data: 0, error: null });
}
reset();

function chain(table) {
  const record = { table, filters: [] };
  state.calls.push(record);
  const run = async (single) => {
    const handler = table === "notifications" ? state.notifications : state.tables[table];
    const result = (await handler?.(record)) ?? { data: [], error: null };
    if (single && Array.isArray(result.data)) return { ...result, data: result.data[0] ?? null };
    return result;
  };
  const proxy = new Proxy({}, {
    get(_, key) {
      if (key === "then") return (ok, bad) => run(false).then(ok, bad);
      if (key === "maybeSingle" || key === "single") return () => run(true);
      return (...args) => { record.filters.push([key, ...args]); return proxy; };
    },
  });
  return proxy;
}
const supabase = {
  from: (table) => chain(table),
  rpc: async (fn, args) => {
    state.rpcCalls.push([fn, args]);
    return (await state.rpc[fn]?.(args)) ?? { data: null, error: null };
  },
};

const toast = Object.assign((...a) => state.toasts.success.push(a), {
  success: (...a) => state.toasts.success.push(a),
  error: (...a) => state.toasts.error.push(a),
  info: () => {},
});
mock.module("sonner", { namedExports: { toast, Toaster: () => null } });
mock.module("@/integrations/supabase/client", { namedExports: { supabase } });
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ user: state.user, session: { user: state.user } }), getStoredDemoSession: () => null, DEMO_PERSONAS: [] } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => false } });
mock.module("@/features/things/use-local-version", { namedExports: { useLocalVersion: () => 0 } });
mock.module("@/features/things/local-state", {
  namedExports: { getNotifications: () => [], markNotificationsRead: () => {}, markNotificationRead: () => {}, getThing: () => null, getListById: () => null },
});
mock.module("@/features/demo/identities", { namedExports: { currentDemoActorId: () => null } });
mock.module("@/features/lists/chat-schema", { namedExports: { isMissingSchemaError: () => false } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: () => null } });
mock.module("@tanstack/react-router", { namedExports: { useNavigate: () => async (to) => { state.navigations.push(to); } } });
mock.module("@/features/catchup/catchup-entry", { namedExports: { requestCatchupOpen: () => {} } });
mock.module("@/features/people/use-assignable", { namedExports: { useAssignablePeople: () => state.people } });
mock.module("@/features/things/rpc", {
  namedExports: {
    rpcCatchAndStart: async (...args) => { state.thingRpc.push(["rpcCatchAndStart", ...args]); return state.thingRpcImpl.rpcCatchAndStart?.(...args); },
    rpcReassignThing: async (...args) => { state.thingRpc.push(["rpcReassignThing", ...args]); return state.thingRpcImpl.rpcReassignThing?.(...args); },
  },
});
mock.module("@/features/things/query-updates", { namedExports: { withOptimisticPatch: async (_qc, _id, _patch, fn) => fn() } });
mock.module("@/features/things/use-thing", {
  namedExports: {
    useThing: (id) => {
      if (id) state.selectedRead.push(id);
      return id ? { thing: { id, title: "Send the audit pack" }, isLoading: false, refetch: async () => {} } : { thing: null, isLoading: false, refetch: async () => {} };
    },
  },
});
mock.module("@/features/things/ThingDetailContent", {
  namedExports: { ThingDetailContent: ({ initialThing }) => h("div", { "data-testid": "thing-detail" }, initialThing?.id) },
});

const PopoverCtx = createContext({ open: false, onOpenChange: () => {} });
mock.module("@/components/ui/popover", {
  namedExports: {
    Popover: ({ open, onOpenChange, children }) => h(PopoverCtx.Provider, { value: { open, onOpenChange } }, children),
    PopoverTrigger: ({ children }) => {
      const ctx = useContext(PopoverCtx);
      return cloneElement(children, { onClick: () => ctx.onOpenChange(!ctx.open) });
    },
    PopoverContent: ({ children }) => (useContext(PopoverCtx).open ? h("div", { "data-testid": "bell-popover" }, children) : null),
    PopoverAnchor: ({ children }) => h(Fragment, null, children),
  },
});
mock.module("@/components/ui/dialog", {
  namedExports: {
    Dialog: ({ open, children }) => (open ? h(Fragment, null, children) : null),
    DialogContent: ({ children }) => h("div", { role: "dialog" }, children),
    DialogTitle: ({ children }) => h("h2", null, children),
    DialogDescription: ({ children }) => h("p", null, children),
  },
});
mock.module("@/components/ui/dropdown-menu", {
  namedExports: {
    DropdownMenu: ({ children }) => h(Fragment, null, children),
    DropdownMenuTrigger: ({ children }) => h(Fragment, null, children),
    DropdownMenuContent: ({ children }) => h("div", { role: "menu" }, children),
    DropdownMenuItem: ({ children, onSelect }) => h("button", { type: "button", role: "menuitem", onClick: () => onSelect?.() }, children),
  },
});

const { NotificationBell } = await import("@/features/notifications/NotificationPanel");
const { advanceIdentityEpoch } = await import("@/features/realtime/identity-cache-policy");

const flush = (ms = 5) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };

function row(overrides = {}) {
  return {
    id: overrides.id ?? "n-1", title: "Thing for you", body: "Asha sent you a Thing", read_at: null,
    created_at: "2026-12-07T04:00:00.000Z", kind: "thing_assigned", thing_id: THING, list_id: null, actor_id: null, payload: null,
    ...overrides,
  };
}
const thingRow = (overrides = {}) => ({
  id: THING, title: "Send the audit pack", owner_actor_id: OTHER_ACTOR, current_assignee_actor_id: ME_ACTOR,
  acknowledgement: "waiting_for_catch", work_status: "not_started", cancelled_at: null, ...overrides,
});
function feed(rows, { things = [], lists = [] } = {}) {
  state.notifications = () => ({ data: rows, error: null });
  state.tables.things = () => ({ data: things, error: null });
  state.tables.lists = () => ({ data: lists, error: null });
  state.tables.actors = () => ({ data: [{ id: ME_ACTOR }], error: null });
}

async function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: 0 } } });
  const tree = (n) => h(QueryClientProvider, { client: qc }, h(NotificationBell, { n }));
  let view;
  await act(async () => { view = render(tree(0)); });
  await flush();
  return { qc, rerender: async (n) => { await act(async () => { view.rerender(tree(n)); }); await flush(); } };
}
const bell = () => screen.getByRole("button", { name: /^Notifications/ });
async function openBell() {
  await act(async () => { fireEvent.click(bell()); });
  await flush();
}
const click = async (el) => { await act(async () => { fireEvent.click(el); }); await flush(); };
const text = (el) => el?.textContent ?? null;

beforeEach(reset);
afterEach(cleanup);

// ------------------------------------------------------------ FEED-003 ---

test("FEED-003: with unread notifications the bell shows a dot, an 'Notifications, N unread' label and 'N new' in the header", async () => {
  feed([row()]);
  state.rpc.unread_notification_count = () => ({ data: 3, error: null });
  await mount();
  assert.equal(bell().getAttribute("aria-label"), "Notifications, 3 unread");
  assert.equal(Boolean(bell().querySelector("span.rounded-full")), true, "the purple unread dot is shown");
  await openBell();
  assert.equal(Boolean(screen.queryByText("3 new")), true);
});

test("FEED-003: with nothing unread the bell is labelled 'Notifications' with no dot and no 'new' count", async () => {
  feed([row({ read_at: "2026-12-07T05:00:00.000Z" })]);
  await mount();
  assert.equal(bell().getAttribute("aria-label"), "Notifications");
  assert.equal(Boolean(bell().querySelector("span.rounded-full")), false);
  await openBell();
  assert.equal(screen.queryByText(/ new$/), null);
});

test("FEED-003: the unread count comes from unread_notification_count and is reused for 10 seconds", async () => {
  feed([]);
  state.rpc.unread_notification_count = () => ({ data: 2, error: null });
  const { qc } = await mount();
  const reads = () => state.rpcCalls.filter(([fn]) => fn === "unread_notification_count").length;
  assert.equal(reads(), 1);
  cleanup();
  await act(async () => { render(h(QueryClientProvider, { client: qc }, h(NotificationBell))); });
  await flush();
  assert.equal(reads(), 1, "a second bell within 10 s reuses the cached count");
  const query = qc.getQueryCache().find({ queryKey: ["notifications-unread", ME_PROFILE] });
  assert.equal(query?.options.staleTime, 10_000);
});

// ------------------------------------------------------------ FEED-013 ---

test("FEED-013: the waiting assignee is offered Catch, which calls rpcCatchAndStart and confirms 'Caught. Your Thing is under progress.'", async () => {
  feed([row()], { things: [thingRow()] });
  await mount();
  await openBell();
  await click(screen.getByRole("button", { name: "Catch" }));
  assert.deepEqual(state.thingRpc, [["rpcCatchAndStart", THING]]);
  assert.deepEqual(state.toasts.success.map((a) => a[0]), ["Caught. Your Thing is under progress."]);
});

test("FEED-013: a failed Catch shows an error toast and no success receipt", async () => {
  feed([row()], { things: [thingRow()] });
  state.thingRpcImpl.rpcCatchAndStart = async () => { throw new Error("network down"); };
  await mount();
  await openBell();
  await click(screen.getByRole("button", { name: "Catch" }));
  assert.equal(state.toasts.error.length, 1);
  assert.equal(state.toasts.success.length, 0);
});

test("FEED-013: someone who is not the waiting assignee is not offered Catch", async () => {
  feed([row()], { things: [thingRow({ current_assignee_actor_id: OTHER_ACTOR, owner_actor_id: ME_ACTOR })] });
  await mount();
  await openBell();
  assert.equal(screen.queryByRole("button", { name: "Catch" }), null);
});

// ------------------------------------------------------------ FEED-014 ---

test("FEED-014: the owner can Reassign to anyone except the current assignee; it calls rpcReassignThing and confirms 'Reassigned. Waiting for Catch.'", async () => {
  state.people = [
    { id: OTHER_ACTOR, name: "Ravi Kumar", initials: "RK" },
    { id: "actor-priya", name: "Priya Shah", initials: "PS" },
  ];
  feed([row({ kind: "nudged" })], { things: [thingRow({ owner_actor_id: ME_ACTOR, current_assignee_actor_id: OTHER_ACTOR })] });
  await mount();
  await openBell();
  assert.equal(Boolean(screen.queryByRole("button", { name: /Reassign/ })), true);
  const options = screen.getAllByRole("menuitem").map((el) => el.textContent);
  assert.deepEqual(options, ["Priya Shah"], "the current assignee is not offered");
  await click(screen.getByRole("menuitem", { name: "Priya Shah" }));
  assert.deepEqual(state.thingRpc, [["rpcReassignThing", THING, "actor-priya"]]);
  assert.deepEqual(state.toasts.success.map((a) => a[0]), ["Reassigned. Waiting for Catch."]);
});

test("FEED-014: an assignee who has caught the Thing can Reassign it", async () => {
  state.people = [{ id: OTHER_ACTOR, name: "Ravi Kumar", initials: "RK" }];
  feed([row()], { things: [thingRow({ acknowledgement: "caught" })] });
  await mount();
  await openBell();
  assert.equal(Boolean(screen.queryByRole("button", { name: /Reassign/ })), true);
  assert.equal(screen.queryByRole("button", { name: "Catch" }), null, "a caught Thing is not offered Catch again");
});

// ------------------------------------------------------------ FEED-015 ---

test("FEED-015: View Thing marks the row read and opens the Thing detail dialog", async () => {
  feed([row({ kind: "thing_comment", title: "New comment" })], { things: [thingRow()] });
  await mount();
  await openBell();
  await click(screen.getByRole("button", { name: /View Thing/ }));
  assert.deepEqual(state.rpcCalls.filter(([fn]) => fn === "mark_notification_read"), [["mark_notification_read", { p_notification_id: "n-1" }]]);
  assert.equal(text(screen.queryByTestId("thing-detail")), THING);
  assert.equal(screen.queryByTestId("bell-popover"), null, "the popover closes");
});

test("FEED-015: an attention row offers Open Thing, which also marks it read and opens the Thing", async () => {
  feed([row()], { things: [thingRow()] });
  await mount();
  await openBell();
  await click(screen.getByRole("button", { name: /Open Thing/ }));
  assert.equal(state.rpcCalls.some(([fn, args]) => fn === "mark_notification_read" && args.p_notification_id === "n-1"), true);
  assert.equal(text(screen.queryByTestId("thing-detail")), THING);
});

// ------------------------------------------------------------ FEED-016 ---

test("FEED-016: Reply on a DM chat row opens /team/<id>?tab=chat and marks it read", async () => {
  feed([row({ kind: "list_message", title: "New message in Ravi", thing_id: null, list_id: DM })], { lists: [{ id: DM, name: "Ravi", kind: "dm" }] });
  await mount();
  await openBell();
  await click(screen.getByRole("button", { name: /Reply/ }));
  assert.deepEqual(state.navigations, [{ to: "/team/$conversationId", params: { conversationId: DM }, search: { tab: "chat" } }]);
  assert.equal(state.rpcCalls.some(([fn]) => fn === "mark_notification_read"), true);
});

test("FEED-016: Open on a List mention row opens /lists/<id>", async () => {
  feed([row({ kind: "mention", title: "Asha mentioned you", thing_id: null, list_id: LIST })], { lists: [{ id: LIST, name: "Payments", kind: "list" }] });
  await mount();
  await openBell();
  await click(screen.getByRole("button", { name: /^Open/ }));
  assert.deepEqual(state.navigations, [{ to: "/lists/$listId", params: { listId: LIST } }]);
});

test("FEED-016: Reply is disabled until targets load, and a missing conversation toasts 'This conversation is no longer available.'", async () => {
  const gate = deferred();
  feed([row({ kind: "list_message", title: "New message in Ravi", thing_id: null, list_id: DM })]);
  state.tables.lists = () => gate.promise;
  await mount();
  await openBell();
  assert.equal(screen.getByRole("button", { name: /Reply/ }).disabled, true, "Reply waits for the targets");
  await act(async () => { gate.resolve({ data: [], error: null }); });
  await flush();
  const reply = screen.getByRole("button", { name: /Reply/ });
  assert.equal(reply.disabled, false);
  await click(reply);
  assert.deepEqual(state.toasts.error.map((a) => a[0]), ["This conversation is no longer available."]);
  assert.deepEqual(state.navigations, []);
});

// ------------------------------------------------------------ FEED-018 ---

test("FEED-018: a contact request notification offers a way to open Team, not only Mark read", async () => {
  feed([row({ kind: "contact_request", title: "Ravi wants to connect", thing_id: null, list_id: null, payload: { path: "/team" } })]);
  await mount();
  await openBell();
  const buttons = [...screen.getByTestId("bell-popover").querySelectorAll("li button")].map((b) => b.textContent);
  const opener = buttons.find((t) => t && !/Mark read/.test(t));
  assert.ok(opener, `the row offers only: ${JSON.stringify(buttons)}`);
});

// ------------------------------------------------------------ FEED-019 ---

test("FEED-019: while the feed loads the panel shows 'Loading notifications…'", async () => {
  state.notifications = () => new Promise(() => {});
  await mount();
  await openBell();
  assert.equal(screen.getAllByRole("status").some((el) => el.textContent === "Loading notifications…"), true);
});

test("FEED-019: a load error with no rows shows 'Couldn't load notifications.' and Try again reloads", async () => {
  state.notifications = () => ({ data: null, error: { message: "boom" } });
  await mount();
  await openBell();
  assert.match(text(screen.getByRole("alert")), /Couldn't load notifications\./);
  const before = state.calls.filter((c) => c.table === "notifications").length;
  await click(screen.getByRole("button", { name: "Try again" }));
  assert.ok(state.calls.filter((c) => c.table === "notifications").length > before, "Try again re-reads the feed");
});

test("FEED-019: a targets failure shows 'Couldn't check current Thing actions.' with Retry", async () => {
  feed([row()]);
  state.tables.things = () => ({ data: null, error: { message: "things failed" } });
  await mount();
  await openBell();
  assert.equal(screen.getAllByRole("status").some((el) => /Couldn't check current Thing actions\./.test(el.textContent)), true);
  const before = state.calls.filter((c) => c.table === "things").length;
  await click(screen.getByRole("button", { name: "Retry" }));
  assert.ok(state.calls.filter((c) => c.table === "things").length > before, "Retry re-reads the targets");
});

test("FEED-019: an empty feed says 'You're caught up'", async () => {
  feed([]);
  await mount();
  await openBell();
  assert.equal(Boolean(screen.queryByText("You're caught up")), true);
});

test("FEED-019: the Needs attention tab says 'Checking current Things…' before targets load", async () => {
  feed([row({ kind: "thing_comment" })]);
  state.tables.things = () => new Promise(() => {});
  await mount();
  await openBell();
  await click(screen.getByRole("tab", { name: "Needs attention" }));
  assert.equal(Boolean(screen.queryByText("Checking current Things…")), true);
});

// ------------------------------------------------------------ FEED-021 ---

test("FEED-021: View all notifications opens a dialog that pages with 'Load older notifications'", async () => {
  const page1 = Array.from({ length: 40 }, (_, i) => row({ id: `p1-${i}`, kind: "thing_comment", thing_id: null, title: `Update ${i}`, read_at: "2026-12-07T05:00:00.000Z", created_at: new Date(Date.UTC(2026, 11, 7, 4, 0, 40 - i)).toISOString() }));
  const page2 = [row({ id: "p2-0", kind: "thing_comment", thing_id: null, title: "The oldest update", read_at: "2026-12-07T05:00:00.000Z", created_at: "2026-12-01T04:00:00.000Z" })];
  state.notifications = (record) => ({ data: record.filters.some(([k]) => k === "or") ? page2 : page1, error: null });
  await mount();
  await openBell();
  await click(screen.getByRole("button", { name: /View all notifications/ }));
  assert.equal(screen.queryByTestId("bell-popover"), null, "the popover closes");
  const dialog = screen.getByRole("dialog");
  assert.match(dialog.textContent, /All notifications/);
  await click(screen.getByRole("button", { name: "Load older notifications" }));
  assert.equal(Boolean(screen.queryByText("The oldest update")), true, "the older page is appended");
});

// ------------------------------------------------------------ FEED-022 ---

test("FEED-022: the targets query (things, lists, viewer actor) runs only while the bell is open", async () => {
  feed([row(), row({ id: "n-2", kind: "list_message", thing_id: null, list_id: DM })], { things: [thingRow()], lists: [{ id: DM, name: "Ravi", kind: "dm" }] });
  await mount();
  const targetReads = () => state.calls.filter((c) => ["things", "lists", "actors"].includes(c.table)).length;
  assert.equal(targetReads(), 0, "no target reads while closed");
  await openBell();
  assert.equal(targetReads(), 3, "things, lists and the viewer actor are read once on open");
  await click(bell());
  assert.equal(screen.queryByTestId("bell-popover"), null);
  const afterClose = targetReads();
  await flush(30);
  assert.equal(targetReads(), afterClose, "no further target reads after closing");
});

// ------------------------------------------------------------ FEED-023 ---

test("FEED-023: an account switch closes the bell, the full dialog and the Thing detail, and resets the tab to All", async () => {
  feed([row({ kind: "thing_comment" })], { things: [thingRow()] });
  const view = await mount();
  await openBell();
  await click(screen.getByRole("tab", { name: "Needs attention" }));
  state.user = { id: "profile-other" };
  await view.rerender(1);
  assert.equal(screen.queryByTestId("bell-popover"), null, "the popover closes on account switch");
  await openBell();
  assert.equal(screen.getByRole("tab", { name: "All" }).getAttribute("aria-selected"), "true", "the tab resets to All");

  await click(screen.getByRole("button", { name: /View all notifications/ }));
  assert.equal(Boolean(screen.queryByRole("dialog")), true);
  state.user = { id: ME_PROFILE };
  await view.rerender(2);
  assert.equal(screen.queryByRole("dialog"), null, "the full dialog closes on account switch");

  await openBell();
  await click(screen.getByRole("button", { name: /View Thing/ }));
  assert.equal(text(screen.queryByTestId("thing-detail")), THING);
  state.user = { id: "profile-other" };
  await view.rerender(3);
  assert.equal(screen.queryByTestId("thing-detail"), null, "the Thing detail closes on account switch");
});

test("FEED-023: a Catch that finishes after an account switch shows no toast for the old account", async () => {
  feed([row()], { things: [thingRow()] });
  const gate = deferred();
  state.thingRpcImpl.rpcCatchAndStart = () => gate.promise;
  const { qc } = await mount();
  await openBell();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Catch" })); });
  advanceIdentityEpoch(qc, { kind: "live", profileId: "profile-other" });
  await act(async () => { gate.resolve(); });
  await flush();
  assert.deepEqual(state.toasts.success, [], "the old account's receipt is suppressed");
  assert.equal(state.rpcCalls.some(([fn]) => fn === "mark_notification_read"), false, "the old account's row is not marked read");
});
