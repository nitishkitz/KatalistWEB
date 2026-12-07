import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, createContext, useContext, Fragment } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { computeAccessibleName } from "dom-accessibility-api";

/**
 * Catalogue 03 (web /lists/$listId): detail states, view-only gating, the
 * person filter, and the Members & Permissions tab with the Invite dialog.
 * The real route, ListMembersSection and ListInviteDialog render; data hooks,
 * call/meeting machinery and the member RPC wrappers are scripted so nothing
 * leaves the process.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ME = { profileId: "p-me", actorId: "a-me", name: "Asha Owner", initials: "AO", role: "owner" };
const BALA = { profileId: "p-bala", actorId: "a-bala", name: "Bala Raman", initials: "BR", role: "collaborator" };
const CHITRA = { profileId: "p-chitra", actorId: "a-chitra", name: "Chitra Rao", initials: "CR", role: "collaborator" };
const DEV = { profileId: "p-dev", actorId: "a-dev", name: "Dev Iyer", initials: "DI", role: "view_only" };

const router = { params: { listId: "list-1" } };
let state;
const calls = { refetch: 0, add: [], role: [], remove: [], clipboard: [] };
const rpcImpl = { add: async () => ({}), role: async () => ({}), remove: async () => ({}) };
const toasts = [];
const props = { capsule: [], chat: [], things: [] };

function listRow(id, extra = {}) {
  return {
    id, name: id === "list-1" ? "Clinic rollout" : "Budget review", context: "work", role: "owner",
    description: null, coverUrl: null, ownerLine: "Owned by you", ownerActorId: "a-me",
    members: [ME, BALA, CHITRA, DEV], memberCount: 4, thingCount: 0, doneCount: 0, inProgressCount: 0,
    unread: 0, latestActivity: "", updatedAt: "", updatedAtIso: null, color: "", ...extra,
  };
}
function thing(id, title, assignee, owner = { id: "a-me", name: "Asha Owner", initials: "AO" }) {
  return {
    id, title, assignee, owner, creator: owner, workStatus: "not_started", acknowledgement: "waiting_for_catch",
    ownerImportance: "now", dueAt: null, files: [],
  };
}

mock.module("@tanstack/react-router", {
  namedExports: {
    createFileRoute: () => (opts) => ({ ...opts, useParams: () => router.params }),
    Link: ({ to, params: _p, children, viewTransition: _vt, ...rest }) => h("a", { href: to, ...rest }, children),
    useNavigate: () => () => Promise.resolve(),
    useRouterState: ({ select }) => select({ location: { searchStr: "", pathname: "/lists/list-1" } }),
  },
});
mock.module("@/components/layout/AppShell", {
  namedExports: {
    AppShell: ({ title, subtitle, children }) =>
      h("main", null, title ? h("h1", null, title) : null, subtitle ? h("p", { "data-subtitle": "" }, subtitle) : null, children),
  },
});
mock.module("@/features/catchup/ThingStatusCapsule", {
  namedExports: { ThingStatusCapsule: (p) => (props.capsule.push(p), h("div", { "data-testid": "capsule" })) },
});
mock.module("@/features/calls/use-list-call", {
  namedExports: { useListCall: () => ({ joined: false, connecting: false, join: async () => true, leave: () => {}, toggleCamera: () => {} }) },
});
mock.module("@/features/calls/call-identity", { namedExports: { useSelfCallIdentity: () => ({ name: "Asha Owner", avatarUrl: null }) } });
mock.module("@/features/calls/ListCallPanel", { namedExports: { ListCallPanel: () => null } });
mock.module("@/features/calls/call-lobby", { namedExports: { ringPeople: async () => {} } });
mock.module("@/features/calls/StartCallDialog", { namedExports: { StartCallDialog: () => null } });
mock.module("@/features/calls/autojoin-signal", { namedExports: { consumeAutojoin: () => false, onAutojoin: () => () => {} } });
mock.module("@/features/lists/use-list-meetings", {
  namedExports: { useListMeetings: () => ({ meetings: [], error: null, isLoading: false, refetch: async () => {}, cancel: { mutate: () => {} } }) },
});
mock.module("@/features/lists/ScheduleMeetingDialog", { namedExports: { ScheduleMeetingDialog: () => null } });
mock.module("@/components/katalist/ScreenSkeletons", {
  namedExports: { ListDetailSkeleton: () => h("div", { "data-testid": "skeleton" }), Shimmer: () => h("span") },
});
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ user: { id: "p-me" }, session: { user: { id: "p-me" } } }) } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => false, isPreviewMode: () => false, demoEnabled: false } });
mock.module("@/features/things/PDFViewer", { namedExports: { PDFViewer: () => null } });
mock.module("@/features/court/court-view-model", { namedExports: { formatCourtDue: () => ({ label: "" }) } });
mock.module("@/features/lists/use-list-things", {
  namedExports: { useListThings: () => ({ things: state.things, myActorId: "a-me", isLoading: false }) },
});
mock.module("@/features/lists/use-list-things-filter", { namedExports: { useListThingsFilter: () => ({ value: "all", setValue: () => {} }) } });
mock.module("@/features/lists/use-lists", {
  namedExports: {
    useList: (listId) => ({
      list: state.listsById[listId],
      isLoading: false,
      error: state.error,
      refetch: async () => { calls.refetch++; },
    }),
  },
});
mock.module("@/features/demo/identities", { namedExports: { currentDemoActorId: () => "demo" } });
mock.module("@/features/things/use-local-version", { namedExports: { useLocalVersion: () => 0 } });
mock.module("@/features/lists/use-list-messages", { namedExports: { useListMessages: () => ({ sendSystem: { mutate: () => {} } }) } });
mock.module("@/features/lists/ListChatPanel", {
  namedExports: { ListChatPanel: (p) => (props.chat.push(p), h("div", { "data-testid": "chat" })) },
});
mock.module("@/features/lists/components/ListThingsSection", {
  namedExports: {
    ListThingsSection: (p) => {
      props.things.push(p);
      return h("section", { "data-testid": "things" }, p.laneThings.map((t) => h("div", { key: t.id, "data-thing": t.id }, t.title)));
    },
  },
});
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: ({ name }) => h("span", { "data-avatar": name }) } });
mock.module("@/features/people/directory", { namedExports: { matchAvatarByName: () => null } });
mock.module("@/features/people/use-assignable", { namedExports: { useAssignablePeople: () => state.people } });
mock.module("@/features/things/rpc", {
  namedExports: {
    rpcAddListMember: (...a) => (calls.add.push(a), rpcImpl.add(...a)),
    rpcChangeListRole: (...a) => (calls.role.push(a), rpcImpl.role(...a)),
    rpcRemoveListMember: (...a) => (calls.remove.push(a), rpcImpl.remove(...a)),
  },
});
mock.module("@/features/code-activity/CodeActivityBoundary", { namedExports: { CodeActivityBoundary: ({ children }) => children } });
mock.module("@/features/code-activity/use-code-activity-enabled", { namedExports: { useCodeActivityEnabled: () => false } });
mock.module("@/features/designs/DesignsBoundary", { namedExports: { DesignsBoundary: ({ children }) => children } });
mock.module("@/features/qa/QaBoundary", { namedExports: { QaBoundary: ({ children }) => children } });
mock.module("@/features/qa/use-qa-enabled", { namedExports: { useQaEnabled: () => false } });
mock.module("sonner", {
  namedExports: {
    toast: Object.assign((m) => toasts.push(["info", m]), { success: (m) => toasts.push(["ok", m]), error: (m) => toasts.push(["error", m]) }),
  },
});
// Radix menus need pointer events jsdom lacks; a flat stand-in keeps every item clickable.
const RadioCtx = createContext(() => {});
mock.module("@/components/ui/dropdown-menu", {
  namedExports: {
    DropdownMenu: ({ children }) => h(Fragment, null, children),
    DropdownMenuTrigger: ({ children }) => h(Fragment, null, children),
    DropdownMenuContent: ({ children }) => h("div", { role: "menu" }, children),
    DropdownMenuLabel: ({ children }) => h("div", null, children),
    DropdownMenuItem: ({ children, onClick }) => h("button", { type: "button", role: "menuitem", onClick: (e) => onClick?.(e) }, children),
    DropdownMenuRadioGroup: ({ children, onValueChange }) => h(RadioCtx.Provider, { value: onValueChange }, children),
    DropdownMenuRadioItem: function RadioItem({ children, value }) {
      const onChange = useContext(RadioCtx);
      return h("button", { type: "button", role: "menuitemradio", onClick: () => onChange(value) }, children);
    },
  },
});

Object.defineProperty(globalThis.navigator, "clipboard", {
  value: {
    writeText: async (t) => {
      if (state.clipboardFails) throw new Error("denied");
      calls.clipboard.push(t);
    },
  },
  configurable: true,
});

const { Route } = await import("@/routes/lists.$listId");
const ListDetailPage = Route.component;
const { domainErrorMessage } = await import("@/lib/domain-error");
const { withReadDeadline } = await import("@/lib/read-request");
const { advanceIdentityEpoch } = await import("@/features/realtime/identity-cache-policy");

let qc;
beforeEach(() => {
  router.params = { listId: "list-1" };
  state = {
    listsById: { "list-1": listRow("list-1"), "list-2": listRow("list-2") },
    error: null,
    things: [],
    people: [],
    clipboardFails: false,
  };
  for (const k of Object.keys(calls)) calls[k] = Array.isArray(calls[k]) ? [] : 0;
  rpcImpl.add = async () => ({});
  rpcImpl.role = async () => ({});
  rpcImpl.remove = async () => ({});
  toasts.length = 0;
  props.capsule.length = 0;
  props.chat.length = 0;
  props.things.length = 0;
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => cleanup());

const tree = () => h(QueryClientProvider, { client: qc }, h(ListDetailPage));
async function mount() {
  let r;
  await act(async () => { r = render(tree()); });
  return r;
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const click = (el) => act(async () => { fireEvent.click(el); await new Promise((r) => setTimeout(r, 0)); });
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};
const withRole = (role) => { state.listsById["list-1"] = listRow("list-1", { role }); };
async function openMembers() {
  const r = await mount();
  await click(screen.getByRole("button", { name: "Members & Permissions" }));
  return r;
}
const memberRow = (name) => screen.getByText(name, { selector: "div" }).closest("[class*='rounded-[11px]']");
const thingTitles = () => [...document.querySelectorAll("[data-thing]")].map((n) => n.textContent);

// ── List detail: gating and states ──────────────────────────────────────────
for (const role of ["collaborator", "view_only"]) {
  test(`LIST-030: a ${role} member sees no Edit action on List detail, on any tab`, async () => {
    withRole(role);
    await mount();
    for (const tab of ["Things", "Chat", "Members & Permissions"]) {
      await click(screen.getByRole("button", { name: tab }));
      assert.equal(screen.queryByRole("button", { name: /edit/i }), null, `${tab}: no Edit button`);
      assert.equal(screen.queryByRole("menuitem", { name: /edit/i }), null, `${tab}: no Edit menu item`);
      assert.equal(screen.queryByText("Edit List"), null, `${tab}: no Edit List dialog`);
    }
  });
}

test("LIST-035: a personally shredded List (useList gives no row) shows Not found with Back to Lists", async () => {
  delete state.listsById["list-1"];
  await mount();
  assert.equal(document.querySelector("[data-subtitle]").textContent, "Not found");
  const back = screen.getByRole("link", { name: "Back to Lists" });
  assert.equal(back.getAttribute("href"), "/lists");
  assert.equal(screen.queryByRole("button", { name: "Members & Permissions" }), null, "no List content");
});

test("LIST-039: a transient 500 on detail shows the domain error message and Retry refetches", async () => {
  state.error = Object.assign(new Error("upstream connect error"), { status: 500 });
  await mount();
  assert.equal(document.querySelector("[data-subtitle]").textContent, "Couldn’t load");
  assert.ok(screen.getByText(domainErrorMessage(state.error)));
  assert.equal(screen.queryByText("You no longer have access to this List, or it no longer exists."), null);
  await click(screen.getByRole("button", { name: "Retry" }));
  assert.equal(calls.refetch, 1);
});

test("LIST-039: a read timeout on detail is transient too: its message plus Retry, not the access-lost state", async () => {
  state.error = await withReadDeadline(undefined, (signal) => new Promise((_r, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")))), 1).catch((e) => e);
  await mount();
  assert.ok(screen.getByText(domainErrorMessage(state.error)));
  assert.equal(screen.queryByRole("link", { name: "Back to Lists" }), null);
  await click(screen.getByRole("button", { name: "Retry" }));
  assert.equal(calls.refetch, 1);
});

test("LIST-045: a view-only member gets canMutate=false on the status capsule, a view-only chat and a view-only Things pane", async () => {
  withRole("view_only");
  await mount();
  assert.equal(props.capsule.at(-1).canMutate, false);
  assert.equal(props.things.at(-1).viewOnly, true);
  await click(screen.getByRole("button", { name: "Chat" }));
  assert.equal(props.chat.at(-1).viewOnly, true, "the chat panel hides its composer for view-only");
});

test("LIST-045: a collaborator gets canMutate=true and an editable chat (control)", async () => {
  withRole("collaborator");
  await mount();
  assert.equal(props.capsule.at(-1).canMutate, true);
  await click(screen.getByRole("button", { name: "Chat" }));
  assert.equal(props.chat.at(-1).viewOnly, false);
});

// Two different people who share a display name.
function twoPriyas() {
  const p1 = { profileId: "p-priya1", actorId: "a-priya1", name: "Priya", initials: "P1", role: "collaborator" };
  const p2 = { profileId: "p-priya2", actorId: "a-priya2", name: "Priya", initials: "P2", role: "view_only" };
  state.listsById["list-1"] = listRow("list-1", { members: [ME, p1, p2] });
  state.things = [
    thing("t1", "Priya one's Thing", { id: "a-priya1", name: "Priya", initials: "P1" }),
    thing("t2", "Priya two's Thing", { id: "a-priya2", name: "Priya", initials: "P2" }),
  ];
}

test("LIST-044: two people with the same name get their own Filter avatar, and each shows only that person's Things (B-L07)", async () => {
  twoPriyas();
  await mount();
  const filters = screen.getAllByRole("button", { name: "Filter by Priya" });
  assert.equal(filters.length, 2, "one filter avatar per person, not one per name");
  await click(filters[0]);
  assert.deepEqual(thingTitles(), ["Priya one's Thing"]);
});

test("LIST-044: the Members tab lists both people who share a name (B-L07)", async () => {
  twoPriyas();
  await openMembers();
  assert.equal(screen.getAllByText("Priya", { selector: "div" }).length, 2);
});

// ── Members & Permissions ───────────────────────────────────────────────────
test("MEM-001: members are grouped Owner / Collaborators / View only with counts and capability lines", async () => {
  await openMembers();
  assert.ok(screen.getByRole("heading", { name: "Owner (1)" }));
  assert.ok(screen.getByRole("heading", { name: "Collaborators (2)" }));
  assert.ok(screen.getByRole("heading", { name: "View Only (1)" }));
  assert.ok(within(memberRow("Asha Owner")).getByText("Can manage list and members"));
  assert.ok(within(memberRow("Bala Raman")).getByText("Can create, edit, catch, pace and reassign Things"));
  assert.ok(within(memberRow("Dev Iyer")).getByText("Can view list and Things"));
});

test("MEM-001: Search members and the role filter narrow the groups; no match says so", async () => {
  await openMembers();
  const search = screen.getByPlaceholderText("Search members");
  fireEvent.change(search, { target: { value: "chi" } });
  assert.ok(screen.getByRole("heading", { name: "Collaborators (1)" }));
  assert.equal(screen.queryByRole("heading", { name: /^Owner/ }), null);
  assert.equal(screen.queryByText("Bala Raman"), null);
  fireEvent.change(search, { target: { value: "" } });

  for (const [label, heading, names] of [
    ["View Only", "View Only (1)", ["Dev Iyer"]],
    ["Owner", "Owner (1)", ["Asha Owner"]],
    ["Collaborator", "Collaborators (2)", ["Bala Raman", "Chitra Rao"]],
  ]) {
    await click(screen.getByRole("menuitemradio", { name: label }));
    assert.ok(screen.getByRole("heading", { name: heading }), label);
    assert.equal(screen.getAllByRole("heading", { level: 3 }).filter((n) => /\(\d+\)$/.test(n.textContent)).length, 1, `${label}: one group`);
    for (const n of names) assert.ok(screen.getByText(n, { selector: "div" }), `${label}: ${n}`);
  }
  await click(screen.getByRole("menuitemradio", { name: "All Roles" }));
  assert.ok(screen.getByRole("heading", { name: "Owner (1)" }));
  assert.ok(screen.getByRole("heading", { name: "View Only (1)" }));

  fireEvent.change(search, { target: { value: "zzz" } });
  assert.ok(screen.getByText("No members match this filter."));
});

test("MEM-002: the owner sees Copy invite link, Invite people and a role menu on every non-owner row", async () => {
  await openMembers();
  assert.ok(screen.getByRole("button", { name: "Copy invite link" }));
  assert.ok(screen.getByRole("button", { name: "Invite people" }));
  assert.equal(within(memberRow("Asha Owner")).queryAllByRole("menuitem").length, 0, "no controls on the owner row");
  assert.ok(within(memberRow("Bala Raman")).getByRole("menuitem", { name: /Make View only/ }));
  assert.ok(within(memberRow("Chitra Rao")).getByRole("menuitem", { name: /Make View only/ }));
  assert.ok(within(memberRow("Dev Iyer")).getByRole("menuitem", { name: /Make Collaborator/ }));
  for (const n of ["Bala Raman", "Chitra Rao", "Dev Iyer"]) {
    assert.ok(within(memberRow(n)).getByRole("menuitem", { name: /Remove from list/ }), n);
  }
});

for (const role of ["collaborator", "view_only"]) {
  test(`MEM-002: a ${role} sees every role but no invite or role controls`, async () => {
    withRole(role);
    await openMembers();
    assert.equal(screen.queryByRole("button", { name: "Copy invite link" }), null);
    assert.equal(screen.queryByRole("button", { name: "Invite people" }), null);
    assert.equal(screen.queryAllByRole("menuitem").length, 0);
    assert.ok(within(memberRow("Asha Owner")).getAllByText("Owner").length >= 1);
    assert.ok(within(memberRow("Bala Raman")).getAllByText("Collaborator").length >= 1);
    assert.ok(within(memberRow("Dev Iyer")).getAllByText("View Only").length >= 1);
  });
}

test("MEM-003: Copy invite link copies the page address and toasts Invite link copied", async () => {
  window.history.pushState({}, "", "/lists/list-1?tab=members");
  await openMembers();
  await click(screen.getByRole("button", { name: "Copy invite link" }));
  assert.deepEqual(calls.clipboard, ["http://localhost/lists/list-1?tab=members"]);
  assert.deepEqual(toasts, [["ok", "Invite link copied"]]);
  window.history.pushState({}, "", "/");
});

test("MEM-003: a refused clipboard write says to copy from the address bar", async () => {
  state.clipboardFails = true;
  await openMembers();
  await click(screen.getByRole("button", { name: "Copy invite link" }));
  assert.deepEqual(toasts, [["error", "Couldn't copy the invite link. Copy it from the address bar instead."]]);
});

test("MEM-003: a non-member opening the invite link sees the no-access state; the link grants nothing", async () => {
  state.error = Object.assign(new Error("permission denied for table lists"), { code: "42501" });
  await mount();
  assert.ok(screen.getByText("You no longer have access to this List, or it no longer exists."));
  assert.equal(screen.queryByRole("button", { name: "Retry" }), null);
  assert.ok(screen.getByRole("link", { name: "Back to Lists" }));
  assert.equal(screen.queryByRole("button", { name: "Members & Permissions" }), null);
  assert.equal(calls.add.length, 0, "opening the link adds no membership");
});

const PEOPLE = [
  { id: "a-bala", profileId: "p-bala", name: "Bala Raman", initials: "BR" },
  { id: "a-esha", profileId: "p-esha", name: "Esha Nair", initials: "EN" },
  { id: "a-farid", profileId: "p-farid", name: "Farid Khan", initials: "FK" },
];
async function openInvite() {
  await openMembers();
  await click(screen.getByRole("button", { name: "Invite people" }));
  return screen.getByRole("dialog");
}
const addButtonFor = (dialog, name) => within(dialog).getByText(name).closest("div.flex.items-center.justify-between").querySelector("button");

test("MEM-004: Invite people shows the title, description, role choice, team list with count, In List and Done", async () => {
  state.people = PEOPLE;
  const dialog = await openInvite();
  assert.ok(within(dialog).getByRole("heading", { name: "Invite to Clinic rollout" }));
  assert.ok(within(dialog).getByText("Add an existing Katalist teammate. Email delivery is not configured."));
  const collab = within(dialog).getByRole("button", { name: "Collaborator" });
  const viewOnly = within(dialog).getByRole("button", { name: "View only" });
  assert.equal(collab.getAttribute("aria-pressed"), "true", "Collaborator is the default");
  assert.equal(viewOnly.getAttribute("aria-pressed"), "false");
  assert.ok(within(dialog).getByText("Your team members"));
  assert.ok(within(dialog).getByText("3 contacts"));
  assert.ok(within(dialog).getByPlaceholderText("Search team members"));
  const balaCell = within(dialog).getByText("Bala Raman").closest("div.flex.items-center.justify-between");
  assert.ok(within(balaCell).getByText("In List"));
  assert.equal(within(balaCell).queryByRole("button", { name: /Add/ }), null);
  await click(within(dialog).getByRole("button", { name: "Done" }));
  assert.equal(screen.queryByRole("heading", { name: "Invite to Clinic rollout" }), null, "Done closes the dialog");
});

test("MEM-004: Add runs one add at a time with the chosen role and shows Adding…", async () => {
  state.people = PEOPLE;
  const gate = deferred();
  rpcImpl.add = () => gate.promise;
  const dialog = await openInvite();
  await click(addButtonFor(dialog, "Esha Nair"));
  assert.deepEqual(calls.add, [["list-1", "p-esha", "collaborator"]]);
  assert.equal(addButtonFor(dialog, "Esha Nair").textContent, "Adding…");
  assert.equal(addButtonFor(dialog, "Farid Khan").disabled, true, "other Adds wait for this one");
  await act(async () => { gate.resolve({}); await new Promise((r) => setTimeout(r, 0)); });
  assert.deepEqual(toasts, [["ok", "Added Esha Nair as Collaborator"]]);
  assert.equal(addButtonFor(dialog, "Farid Khan").disabled, false);

  rpcImpl.add = async () => ({});
  await click(within(dialog).getByRole("button", { name: "View only" }));
  assert.equal(within(dialog).getByRole("button", { name: "View only" }).getAttribute("aria-pressed"), "true");
  await click(addButtonFor(dialog, "Farid Khan"));
  assert.deepEqual(calls.add.at(-1), ["list-1", "p-farid", "view_only"]);
  assert.deepEqual(toasts.at(-1), ["ok", "Added Farid Khan as View only"]);
});

test("MEM-017: a double-click on Add sends exactly one add request", async () => {
  state.people = PEOPLE;
  const gate = deferred();
  rpcImpl.add = () => gate.promise;
  const dialog = await openInvite();
  const add = addButtonFor(dialog, "Esha Nair");
  await act(async () => { add.click(); add.click(); });
  assert.equal(calls.add.length, 1);
  await act(async () => { gate.resolve({}); await new Promise((r) => setTimeout(r, 0)); });
  assert.equal(calls.add.length, 1);
});

test("MEM-017: a double-click on a role change or Remove sends exactly one request for that person", async () => {
  const roleGate = deferred();
  const removeGate = deferred();
  rpcImpl.role = () => roleGate.promise;
  rpcImpl.remove = () => removeGate.promise;
  await openMembers();
  const makeViewOnly = within(memberRow("Bala Raman")).getByRole("menuitem", { name: /Make View only/ });
  await act(async () => { makeViewOnly.click(); makeViewOnly.click(); });
  assert.deepEqual(calls.role, [["list-1", "p-bala", "view_only"]]);
  const remove = within(memberRow("Dev Iyer")).getByRole("menuitem", { name: /Remove from list/ });
  await act(async () => { remove.click(); remove.click(); });
  assert.deepEqual(calls.remove, [["list-1", "p-dev"]]);
  await act(async () => { roleGate.resolve({}); removeGate.resolve({}); await new Promise((r) => setTimeout(r, 0)); });
  assert.equal(calls.role.length, 1);
  assert.equal(calls.remove.length, 1);
});

test("MEM-018: an add, role change or Remove that finishes after an identity switch shows no toast", async () => {
  state.people = PEOPLE;
  const addGate = deferred();
  const roleGate = deferred();
  const removeGate = deferred();
  rpcImpl.add = () => addGate.promise;
  rpcImpl.role = () => roleGate.promise;
  rpcImpl.remove = () => removeGate.promise;
  const dialog = await openInvite();
  await click(addButtonFor(dialog, "Esha Nair"));
  await click(within(dialog).getByRole("button", { name: "Done" }));
  await click(within(memberRow("Bala Raman")).getByRole("menuitem", { name: /Make View only/ }));
  await click(within(memberRow("Dev Iyer")).getByRole("menuitem", { name: /Remove from list/ }));
  assert.equal(calls.add.length + calls.role.length + calls.remove.length, 3);
  advanceIdentityEpoch(qc, { kind: "live", profileId: "someone-else" });
  await act(async () => {
    addGate.resolve({});
    roleGate.reject(new Error("only the List Owner can change roles"));
    removeGate.resolve({});
    await new Promise((r) => setTimeout(r, 0));
  });
  await flush();
  assert.deepEqual(toasts, []);
});

test("MEM-018: an operation that finishes after navigating to another List shows no toast", async () => {
  const roleGate = deferred();
  const removeGate = deferred();
  rpcImpl.role = () => roleGate.promise;
  rpcImpl.remove = () => removeGate.promise;
  const r = await openMembers();
  await click(within(memberRow("Bala Raman")).getByRole("menuitem", { name: /Make View only/ }));
  await click(within(memberRow("Dev Iyer")).getByRole("menuitem", { name: /Remove from list/ }));
  router.params = { listId: "list-2" };
  await act(async () => { r.rerender(tree()); });
  assert.ok(screen.getByText("Budget review"), "now on the other List");
  await act(async () => {
    roleGate.resolve({});
    removeGate.reject(new Error("Failed"));
    await new Promise((res) => setTimeout(res, 0));
  });
  await flush();
  assert.deepEqual(toasts, []);
});

test("MEM-018: without a switch the same operations toast normally (control)", async () => {
  await openMembers();
  await click(within(memberRow("Bala Raman")).getByRole("menuitem", { name: /Make View only/ }));
  await click(within(memberRow("Dev Iyer")).getByRole("menuitem", { name: /Remove from list/ }));
  assert.deepEqual(toasts, [["ok", "Updated Bala Raman's role"], ["ok", "Removed Dev Iyer from list"]]);
});

test("MEM-024: a team search with no match says No team members match this search.", async () => {
  state.people = PEOPLE;
  const dialog = await openInvite();
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Search team members" }), { target: { value: "zzz" } });
  assert.ok(within(dialog).getByText("No team members match this search."));
  assert.equal(within(dialog).queryByText("Esha Nair"), null);
});

test("MEM-026: the Invite search is labelled Search team members and its clear button Clear member search", async () => {
  state.people = PEOPLE;
  const dialog = await openInvite();
  const search = within(dialog).getByRole("textbox", { name: "Search team members" });
  assert.equal(within(dialog).queryByRole("button", { name: "Clear member search" }), null, "no clear button while empty");
  fireEvent.change(search, { target: { value: "esha" } });
  await click(within(dialog).getByRole("button", { name: "Clear member search" }));
  assert.equal(search.value, "");
  assert.ok(within(dialog).getByText("Farid Khan"));
});

test("MEM-026: the Members search input has an accessible name, not only a placeholder", async () => {
  await openMembers();
  const input = screen.getByPlaceholderText("Search members");
  assert.equal(computeAccessibleName(input), "Search members");
});
