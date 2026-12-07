import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 03 (Work/Home mode, web): the real AppContextProvider with the
 * real mode switches (MobileContextSwitch, TopNav), the real
 * /team/$conversationId alignment and the real hub RPC wrappers. Supabase is
 * an in-memory stand-in for profiles.active_context and rpc().
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ME = "p-me";
const KEY = `katalist.active_context.live.${ME}`;
let db;
const toasts = [];
const navigations = [];
const router = { params: {}, search: {} };
const hub = { conversation: null };

// A stable session object, as the real hook returns between renders.
const SESSION = { user: { id: ME }, session: { user: { id: ME } } };
mock.module("@/hooks/useSession", { namedExports: { useSession: () => SESSION, getStoredDemoSession: () => null } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => false, isPreviewMode: () => false, demoEnabled: false } });
mock.module("@/features/demo/identities", { namedExports: { currentDemoActorId: () => "demo" } });
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      from: (table) => {
        assert.equal(table, "profiles");
        return {
          select: () => ({ eq: () => ({ maybeSingle: () => db.profileRead() }) }),
          update: (values) => ({
            eq: async (col, id) => {
              db.updates.push([values, col, id]);
              const result = db.updateResult();
              if (!result.error) db.saved = values.active_context;
              return result;
            },
          }),
        };
      },
      rpc: async (name, params) => {
        db.rpcs.push([name, params]);
        return db.rpcResult(name, params);
      },
    },
  },
});
mock.module("sonner", {
  namedExports: {
    toast: Object.assign((m) => toasts.push(["info", m]), { success: (m) => toasts.push(["ok", m]), error: (m) => toasts.push(["error", m]) }),
  },
});
mock.module("@tanstack/react-router", {
  namedExports: {
    createFileRoute: () => (opts) => ({ ...opts, useParams: () => router.params, useSearch: () => router.search }),
    Link: ({ to, children, ...rest }) => h("a", { href: to, ...rest }, children),
    useNavigate: () => (opts) => { navigations.push(opts); return Promise.resolve(); },
    useRouterState: ({ select }) => select({ location: { pathname: "/team" } }),
  },
});
mock.module("@/components/katalist/Logo", { namedExports: { Logo: () => null } });
mock.module("@/features/court/KatalistIcon", { namedExports: { KatalistIcon: () => null } });
mock.module("@/features/me/use-profile", { namedExports: { useProfile: () => ({ data: { display_name: "Asha Me" } }) } });
mock.module("@/features/people/directory", { namedExports: { useAvatarUrl: () => null, matchAvatarByName: () => null } });
mock.module("@/features/notifications/NotificationPanel", { namedExports: { NotificationBell: () => null } });
mock.module("@/features/catchup/CatchUpNavCapsule", { namedExports: { CatchUpNavCapsule: () => null } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: () => null } });
mock.module("@/features/hub/use-conversations", {
  namedExports: {
    useOtherModeUnread: () => ({ mode: "home", unread: 0 }),
    useConversation: () => ({ conversation: hub.conversation, isLoading: false, error: null, refetch: () => {} }),
  },
});
mock.module("@/features/hub/components/ConversationWorkspace", {
  namedExports: { ConversationWorkspace: (p) => h("div", { "data-testid": "workspace" }, p.listId) },
});

const { AppContextProvider } = await import("@/features/context/AppContextProvider");
const { MobileContextSwitch } = await import("@/components/layout/MobileContextSwitch");
const { TopNav } = await import("@/components/layout/TopNav");
const { Route: conversationRoute } = await import("../../src/routes/team.$conversationId.tsx");
const { rpcGetOrCreateDm, rpcCreateGroup } = await import("@/features/hub/rpc");
const ConversationRoute = conversationRoute.component;

let qc;
beforeEach(() => {
  db = {
    saved: "work",
    profileRead: async () => ({ data: { active_context: db.saved }, error: null }),
    updateResult: () => ({ error: null }),
    updates: [],
    rpcs: [],
    rpcResult: () => ({ data: { id: "conv-1", context: "work" }, error: null }),
  };
  toasts.length = 0;
  navigations.length = 0;
  router.params = {};
  hub.conversation = null;
  window.localStorage.clear();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
});
afterEach(() => { cleanup(); qc.clear(); });

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 10)); });
const tree = (...children) => h(QueryClientProvider, { client: qc }, h(AppContextProvider, null, ...children));
async function mount(...children) {
  let r;
  await act(async () => { r = render(tree(...children)); });
  await settle();
  return r;
}
const pressed = (root, name) => within(root).getByRole("button", { name: new RegExp(`^${name}`) }).getAttribute("aria-pressed");
const switchGroup = () => screen.getAllByRole("group", { name: "Work and Home context" });

// ── CTX-002 ─────────────────────────────────────────────────────────────────
for (const [label, Switch] of [["mobile switch", MobileContextSwitch], ["top bar switch", TopNav]]) {
  test(`CTX-002: when saving active_context fails, the ${label} rolls back to the previous mode and says so`, async () => {
    window.localStorage.setItem(KEY, "work");
    db.updateResult = () => ({ error: { message: "Failed to fetch" } });
    await mount(h(Switch));
    const [group] = switchGroup();
    assert.equal(pressed(group, "Work"), "true");
    await act(async () => { fireEvent.click(within(group).getByRole("button", { name: /^Home/ })); });
    await settle();
    assert.deepEqual(db.updates, [[{ active_context: "home" }, "id", ME]]);
    assert.equal(pressed(group, "Work"), "true", "back on Work");
    assert.equal(pressed(group, "Home"), "false");
    assert.equal(window.localStorage.getItem(KEY), "work", "the saved mode is rolled back too");
    assert.deepEqual(toasts, [["error", "Could not save the context. Try again."]]);
  });
}

test("CTX-002: a saved switch keeps the new mode and shows no error (control)", async () => {
  window.localStorage.setItem(KEY, "work");
  await mount(h(MobileContextSwitch));
  const [group] = switchGroup();
  await act(async () => { fireEvent.click(within(group).getByRole("button", { name: /^Home/ })); });
  await settle();
  assert.equal(pressed(group, "Home"), "true");
  assert.equal(window.localStorage.getItem(KEY), "home");
  assert.deepEqual(toasts, []);
});

// ── CTX-007 ─────────────────────────────────────────────────────────────────
test("CTX-007: when the profile refresh throws offline at start, the locally saved mode is kept", async () => {
  window.localStorage.setItem(KEY, "home");
  db.profileRead = async () => { throw new TypeError("Failed to fetch"); };
  await mount(h(MobileContextSwitch));
  await settle();
  const [group] = switchGroup();
  assert.equal(pressed(group, "Home"), "true");
  assert.equal(window.localStorage.getItem(KEY), "home");
  assert.deepEqual(toasts, []);
});

test("CTX-007: when the profile refresh returns an error result, the locally saved mode is kept", async () => {
  window.localStorage.setItem(KEY, "home");
  db.profileRead = async () => ({ data: null, error: { message: "Failed to fetch" } });
  await mount(h(MobileContextSwitch));
  await settle();
  assert.equal(pressed(switchGroup()[0], "Home"), "true");
  assert.equal(window.localStorage.getItem(KEY), "home");
});

test("CTX-007: when the profile refresh succeeds, the server's mode replaces the local one (control)", async () => {
  window.localStorage.setItem(KEY, "home");
  db.profileRead = async () => ({ data: { active_context: "work" }, error: null });
  await mount(h(MobileContextSwitch));
  await settle();
  assert.equal(pressed(switchGroup()[0], "Work"), "true");
  assert.equal(window.localStorage.getItem(KEY), "work");
});

// ── CTX-005 ─────────────────────────────────────────────────────────────────
test("CTX-005: arriving at a conversation from the other mode aligns the mode once; a later toggle goes to /team", async () => {
  window.localStorage.setItem(KEY, "work");
  hub.conversation = { id: "conv-home", context: "home" };
  router.params = { conversationId: "conv-home" };
  // The provider is already settled when the user follows the link, as in the app shell.
  const r = await mount(h(MobileContextSwitch));
  await act(async () => { r.rerender(tree(h(MobileContextSwitch), h(ConversationRoute))); });
  await settle();
  const [group] = switchGroup();
  assert.equal(pressed(group, "Home"), "true", "the mode follows the conversation");
  assert.deepEqual(db.updates.map(([v]) => v.active_context), ["home"], "aligned exactly once");
  assert.deepEqual(navigations, []);
  assert.ok(screen.getByTestId("workspace"));

  await act(async () => { fireEvent.click(within(group).getByRole("button", { name: /^Work/ })); });
  await settle();
  assert.equal(pressed(group, "Work"), "true");
  assert.deepEqual(navigations.map((n) => n.to), ["/team"], "toggling leaves the chat for that mode's Team home");
  assert.deepEqual(db.updates.map(([v]) => v.active_context), ["home", "work"], "the route does not switch back");
});

test("CTX-005: a conversation already in the active mode changes nothing", async () => {
  window.localStorage.setItem(KEY, "work");
  hub.conversation = { id: "conv-work", context: "work" };
  router.params = { conversationId: "conv-work" };
  const r = await mount(h(MobileContextSwitch));
  await act(async () => { r.rerender(tree(h(MobileContextSwitch), h(ConversationRoute))); });
  await settle();
  assert.equal(pressed(switchGroup()[0], "Work"), "true");
  assert.deepEqual(db.updates, []);
  assert.deepEqual(navigations, []);
});

// ── CTX-004 (DMs and groups) ────────────────────────────────────────────────
test("CTX-004: get_or_create_dm and create_group are called with the given mode as p_context", async () => {
  db.rpcResult = (name, p) => ({ data: [{ id: `${name}-1`, context: p.p_context }], error: null });
  const dm = await rpcGetOrCreateDm("p-bala", "home");
  const group = await rpcCreateGroup("Weekend crew", ["p-bala", "p-chitra"], "work");
  assert.deepEqual(db.rpcs, [
    ["get_or_create_dm", { p_other_profile_id: "p-bala", p_context: "home" }],
    ["create_group", { p_name: "Weekend crew", p_member_ids: ["p-bala", "p-chitra"], p_context: "work" }],
  ]);
  assert.equal(dm.context, "home");
  assert.equal(group.context, "work");
});

test("CTX-004: the server's 22023 'needs a mode' refusal reaches the caller unchanged for a DM and a group", async () => {
  db.rpcResult = (name) => ({
    data: null,
    error: { code: "22023", message: name === "get_or_create_dm" ? "a direct message needs a mode" : "a group needs a mode" },
  });
  await assert.rejects(rpcGetOrCreateDm("p-bala", null), (e) => e.code === "22023" && e.message === "a direct message needs a mode");
  await assert.rejects(rpcCreateGroup("Crew", ["p-bala"], null), (e) => e.code === "22023" && e.message === "a group needs a mode");
});

