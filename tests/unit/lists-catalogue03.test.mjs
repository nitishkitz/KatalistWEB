import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, createContext, useContext, Fragment } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 03 (web /lists): the real useLists / useList hooks and the real
 * create_list wrapper behind the Lists overview. Supabase is an in-memory
 * fake (lists, profile_object_state, rpc), so the personal-Shred lens, the
 * role-gated Edit action and the active-mode p_context are exercised end to
 * end inside the process.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ME = "p-me";
let state;
const rpcCalls = [];
const detailFetches = [];
const toasts = [];

function chain(table) {
  const st = { filters: [], nots: [] };
  const run = () => {
    if (table === "profile_object_state") return { data: state.shredRows, error: null };
    const rows = (state.tables[table] ?? []).filter((r) => st.filters.every(([c, v]) => r[c] === v));
    return { data: rows, error: null };
  };
  const b = {
    select: () => b,
    eq: (c, v) => { st.filters.push([c, v]); return b; },
    is: () => b,
    not: (...a) => { st.nots.push(a); return b; },
    in: () => b,
    order: () => b,
    limit: () => b,
    abortSignal: () => b,
    maybeSingle: async () => ({ data: run().data?.[0] ?? null, error: null }),
    then: (res, rej) => Promise.resolve(run()).then(res, rej),
  };
  return b;
}
const supabase = {
  from: (t) => chain(t),
  rpc: async (name, params) => {
    rpcCalls.push([name, params]);
    if (name === "create_list") return { data: { id: "new-list-id" }, error: null };
    return { data: null, error: null };
  },
  storage: { from: () => ({ upload: async () => ({ error: null }) }) },
};

mock.module("@tanstack/react-router", {
  namedExports: {
    createFileRoute: () => (opts) => opts,
    Link: ({ to, params, children, viewTransition: _vt, ...rest }) =>
      h("a", { href: params?.listId ? to.replace("$listId", params.listId) : to, ...rest }, children),
    useNavigate: () => () => Promise.resolve(),
  },
});
mock.module("@/components/layout/AppShell", { namedExports: { AppShell: ({ children }) => h("main", null, children) } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: ({ name }) => h("span", { "data-avatar": name }) } });
mock.module("@/features/things/use-local-version", { namedExports: { useLocalVersion: () => 0 } });
mock.module("@/features/context/use-app-context", { namedExports: { useAppContext: () => ({ context: state.mode, setContext: async () => {} }) } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewMode: () => false, isPreviewSession: () => false, demoEnabled: false } });
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ user: { id: ME }, session: { user: { id: ME } } }), getStoredDemoSession: () => null } });
mock.module("@/integrations/supabase/client", { namedExports: { supabase } });
mock.module("@/integrations/supabase/rpcs", { namedExports: { callUngeneratedRpc: (n, p) => supabase.rpc(n, p) } });
mock.module("@/features/lists/map-list-rows", {
  namedExports: {
    mapDbListRows: async (_qc, _pid, rows) =>
      rows.map((r) => ({
        id: r.id, name: r.name, context: r.context, role: r.role ?? "owner", description: null, coverUrl: null,
        ownerLine: r.role && r.role !== "owner" ? "Owned by Ravi" : "Owned by you", ownerActorId: "a-me",
        members: [], memberCount: 1, thingCount: 0, doneCount: 0, inProgressCount: 0, unread: 0,
        latestActivity: "", updatedAt: "", updatedAtIso: r.updated_at ?? null, color: "",
      })),
  },
});
mock.module("@/features/lists/fetch-list-detail", {
  namedExports: {
    fetchListDetail: async (_qc, _pid, listId) => {
      detailFetches.push(listId);
      const r = state.tables.lists.find((l) => l.id === listId);
      return r ? { id: r.id, name: r.name, context: r.context, role: "owner", members: [] } : null;
    },
  },
});
mock.module("@/features/lists/list-detail-seed", { namedExports: { getListDetailSeed: () => undefined } });
mock.module("sonner", {
  namedExports: {
    toast: Object.assign((m) => toasts.push(["info", m]), { success: (m) => toasts.push(["ok", m]), error: (m) => toasts.push(["error", m]), message: () => {} }),
  },
});
const RadioCtx = createContext(() => {});
mock.module("@/components/ui/dropdown-menu", {
  namedExports: {
    DropdownMenu: ({ children }) => h(Fragment, null, children),
    DropdownMenuTrigger: ({ children }) => h(Fragment, null, children),
    DropdownMenuContent: ({ children }) => h("div", { role: "menu" }, children),
    DropdownMenuLabel: ({ children }) => h("div", null, children),
    DropdownMenuItem: ({ children, onClick, asChild }) =>
      asChild ? h(Fragment, null, children) : h("button", { type: "button", role: "menuitem", onClick: (e) => onClick?.(e) }, children),
    DropdownMenuRadioGroup: ({ children, onValueChange }) => h(RadioCtx.Provider, { value: onValueChange }, children),
    DropdownMenuRadioItem: function RadioItem({ children, value }) {
      const onChange = useContext(RadioCtx);
      return h("button", { type: "button", role: "menuitemradio", onClick: () => onChange(value) }, children);
    },
  },
});

const { Route } = await import("@/routes/lists.index");
const ListsPage = Route.component;
const { useList } = await import("@/features/lists/use-lists");

let qc;
beforeEach(() => {
  state = {
    mode: "work",
    tables: {
      lists: [
        { id: "l1", name: "Clinic rollout", context: "work", kind: "list", role: "owner", updated_at: "2026-12-05T10:00:00Z" },
        { id: "l2", name: "Shredded plan", context: "work", kind: "list", role: "owner", updated_at: "2026-12-04T10:00:00Z" },
      ],
    },
    shredRows: [],
  };
  rpcCalls.length = 0;
  detailFetches.length = 0;
  toasts.length = 0;
  // Infinite gcTime schedules no garbage-collection timers, so the process can exit after the run.
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
});
afterEach(() => { cleanup(); qc.clear(); });

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
async function waitFor(check, timeout = 3000) {
  const start = Date.now();
  for (;;) {
    let ok = false;
    try { ok = Boolean(check()); } catch { ok = false; }
    if (ok) return;
    if (Date.now() - start > timeout) throw new Error("waitFor timed out");
    await settle();
  }
}
async function mountPage() {
  await act(async () => { render(h(QueryClientProvider, { client: qc }, h(ListsPage))); });
  await settle();
}
const names = () => [...document.querySelectorAll("tbody a[style*='list-title-']")].map((a) => a.textContent);
const rowOf = (name) => screen.getAllByText(name).find((n) => n.closest("tr")).closest("tr");

let probe;
function Probe({ id }) {
  probe = useList(id);
  return null;
}

// ── LIST-035 ────────────────────────────────────────────────────────────────
test("LIST-035: a List the user personally shredded is hidden from the Lists overview", async () => {
  state.shredRows = [{ object_id: "l2", object_type: "list" }];
  await mountPage();
  await waitFor(() => names().length > 0);
  await settle();
  assert.deepEqual(names(), ["Clinic rollout"]);
  assert.equal(screen.queryByText("Shredded plan"), null);
});

test("LIST-035: the same overview shows the List when it is not shredded (control)", async () => {
  await mountPage();
  await waitFor(() => names().length === 2);
  assert.deepEqual(names().sort(), ["Clinic rollout", "Shredded plan"]);
});

test("LIST-035: useList for a shredded List gives no row (not loading, no error), the input detail needs to render Not found", async () => {
  state.shredRows = [{ object_id: "l2", object_type: "list" }];
  await act(async () => { render(h(QueryClientProvider, { client: qc }, h(Probe, { id: "l2" }))); });
  await waitFor(() => qc.getQueryData(["shredded", ME]) !== undefined);
  await settle();
  assert.equal(probe.list, undefined);
  assert.equal(probe.isLoading, false);
  assert.equal(probe.error, null);
  // Once the shred lens is known, the row is withheld whatever the detail read returned.
  await act(async () => { await qc.refetchQueries(); });
  await settle();
  assert.equal(probe.list, undefined);
});

test("LIST-035: useList for a List that is not shredded loads its row (control)", async () => {
  await act(async () => { render(h(QueryClientProvider, { client: qc }, h(Probe, { id: "l1" }))); });
  await waitFor(() => probe.list !== undefined);
  assert.equal(probe.list.name, "Clinic rollout");
  assert.ok(detailFetches.includes("l1"));
});

// ── LIST-030 ────────────────────────────────────────────────────────────────
test("LIST-030: the overview shows Edit details only on owned rows, never for a collaborator or view-only member", async () => {
  state.tables.lists = [
    { id: "l1", name: "Mine", context: "work", kind: "list", role: "owner" },
    { id: "l2", name: "Shared with me", context: "work", kind: "list", role: "collaborator" },
    { id: "l3", name: "Read only", context: "work", kind: "list", role: "view_only" },
  ];
  await mountPage();
  await waitFor(() => names().length === 3);
  assert.ok(within(rowOf("Mine")).getByRole("menuitem", { name: /Edit details/ }));
  assert.equal(within(rowOf("Shared with me")).queryByRole("menuitem", { name: /Edit details/ }), null);
  assert.equal(within(rowOf("Read only")).queryByRole("menuitem", { name: /Edit details/ }), null);
});

// ── CTX-004 (create_list) ───────────────────────────────────────────────────
for (const mode of ["work", "home"]) {
  test(`CTX-004: a List created from the overview in ${mode} mode is sent to create_list with p_context '${mode}'`, async () => {
    state.mode = mode;
    state.tables.lists = [];
    await mountPage();
    fireEvent.click(screen.getByRole("button", { name: "New List" }));
    fireEvent.change(screen.getByPlaceholderText("e.g. Q3 Marketing Plan"), { target: { value: "Weekend jobs" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create List" })); });
    await settle();
    const create = rpcCalls.filter(([n]) => n === "create_list");
    assert.equal(create.length, 1);
    assert.deepEqual(create[0][1], { p_name: "Weekend jobs", p_context: mode });
    assert.deepEqual(toasts.at(-1), ["ok", "List created successfully."]);
  });
}
