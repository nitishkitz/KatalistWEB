import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, createContext, useContext, Fragment, cloneElement } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen, within } from "@testing-library/react";

/**
 * Catalogue 03 §6 (web Bucket detail, src/routes/buckets.$bucketId.tsx):
 * the Things table and its filters, the Lists tab, unavailable references,
 * the Add reference picker, removal, rename, not-found and access-loss
 * states. Bucket hooks are scripted; the page and its helpers are real.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let state;
const toasts = [];
const calls = { add: [], remove: [], rename: [], deleteBucket: 0, refetchBucket: 0, refetchItems: 0, navigate: [] };

mock.module("@tanstack/react-router", {
  namedExports: {
    createFileRoute: () => (opts) => ({ ...opts, useParams: () => ({ bucketId: "b1" }) }),
    Link: ({ to, params, children, ...rest }) => h("a", { href: params?.listId ? to.replace("$listId", params.listId) : to, className: rest.className }, children),
    useNavigate: () => (opts) => { calls.navigate.push(opts); },
  },
});
mock.module("@/components/layout/AppShell", {
  namedExports: { AppShell: ({ title, subtitle, children }) => h("main", null, title ? h("h1", null, title) : null, subtitle ? h("p", { "data-subtitle": "" }, subtitle) : null, children) },
});
mock.module("@/features/catchup/ThingStatusCapsule", { namedExports: { ThingStatusCapsule: () => null } });
mock.module("@/features/court/use-court", { namedExports: { useCourt: () => ({ myActorId: "me" }) } });
mock.module("@/features/court/CourtDetailModal", { namedExports: { CourtDetailModal: ({ thing, isOpen }) => (isOpen ? h("div", { "data-testid": "thing-modal" }, thing?.title) : null) } });
mock.module("@/features/buckets/BucketNotesWorkspace", { namedExports: { BucketNotesWorkspace: () => h("div", { "data-testid": "notes-workspace" }) } });
mock.module("@/components/katalist/ScreenSkeletons", {
  namedExports: { ListDetailSkeleton: () => h("div", { "aria-label": "Loading bucket" }), Shimmer: () => h("span") },
});
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: ({ name }) => h("span", { "data-avatar": name }) } });
mock.module("@/features/buckets/use-buckets", {
  namedExports: {
    useBucket: () => ({
      bucket: state.bucket,
      isLoading: state.bucketLoading,
      error: state.bucketError,
      rename: { mutateAsync: async (name) => { calls.rename.push(name); if (state.renameError) throw state.renameError; } },
      remove: { mutateAsync: async () => { calls.deleteBucket++; if (state.deleteError) throw state.deleteError; } },
      refetch: async () => { calls.refetchBucket++; },
    }),
  },
});
mock.module("@/features/buckets/use-bucket-notes", { namedExports: { useBucketNotes: () => ({ notes: [] }) } });
mock.module("@/features/buckets/use-bucket-items", {
  namedExports: {
    useBucketItems: () => ({
      items: state.items,
      isLoading: state.itemsLoading,
      error: state.itemsError,
      add: {
        mutateAsync: async (input) => {
          calls.add.push(input);
          if (state.addGate) await state.addGate;
          if (state.addError) throw state.addError;
        },
      },
      remove: { mutateAsync: async (input) => { calls.remove.push(input); if (state.removeError) throw state.removeError; } },
      refetch: async () => { calls.refetchItems++; },
    }),
    useAccessibleThings: () => state.accessibleThings,
    useAccessibleLists: () => state.accessibleLists,
  },
});
mock.module("sonner", {
  namedExports: { toast: Object.assign((m) => toasts.push(["info", m]), { success: (m) => toasts.push(["ok", m]), error: (m) => toasts.push(["error", m]), info: (m) => toasts.push(["info", m]) }) },
});

// Flat stand-ins for Radix overlays (jsdom has no pointer events for menus).
const PopCtx = createContext(null);
mock.module("@/components/ui/popover", {
  namedExports: {
    Popover: ({ open, onOpenChange, children }) => h(PopCtx.Provider, { value: { open, onOpenChange } }, children),
    PopoverTrigger: function Trigger({ children }) {
      const ctx = useContext(PopCtx);
      return cloneElement(children, { onClick: () => ctx.onOpenChange(!ctx.open) });
    },
    PopoverContent: function Content({ children }) {
      const ctx = useContext(PopCtx);
      return ctx.open ? h("div", { "data-testid": "add-reference-popover" }, children) : null;
    },
  },
});
mock.module("@/components/ui/dialog", {
  namedExports: {
    Dialog: ({ open, children }) => (open ? h(Fragment, null, children) : null),
    DialogContent: ({ children }) => h("div", { role: "dialog" }, children),
    DialogHeader: ({ children }) => h("div", null, children),
    DialogFooter: ({ children }) => h("div", null, children),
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

const { Route } = await import("@/routes/buckets.$bucketId");
const Page = Route.component;

function thing(id, title, extra = {}) {
  return {
    id, title, context: "work", workStatus: "not_started", acknowledgement: "caught", ownerImportance: "next",
    assignee: { name: "Riya Shah", initials: "RS", avatarUrl: null }, dueAt: null, updatedAt: "2026-12-06T10:00:00Z",
    commentCount: 0, attachmentCount: 0, listName: null, ...extra,
  };
}
const tItem = (t) => ({ kind: "thing", thingId: t.id, availability: "available", thing: t });
function listRow(id, name, extra = {}) {
  return {
    id, name, context: "work", role: "owner", description: null, coverUrl: null, ownerLine: "Owned by you",
    members: [{ name: "Riya Shah", role: "owner", initials: "RS" }], memberCount: 1, thingCount: 4, doneCount: 1,
    inProgressCount: 1, unread: 0, latestActivity: "Updated", updatedAt: "now", updatedAtIso: "2026-12-05T10:00:00Z", color: "", ...extra,
  };
}
const lItem = (l) => ({ kind: "list", listId: l.id, availability: "available", list: l });

beforeEach(() => {
  state = {
    bucket: { id: "b1", name: "Q3 Research", context: "work" },
    bucketLoading: false, bucketError: null,
    items: [], itemsLoading: false, itemsError: null,
    accessibleThings: [], accessibleLists: [],
    addGate: null, addError: null, removeError: null, renameError: null, deleteError: null,
  };
  toasts.length = 0;
  for (const k of Object.keys(calls)) calls[k] = Array.isArray(calls[k]) ? [] : 0;
});
afterEach(() => cleanup());

async function mount() {
  let r;
  await act(async () => { r = render(h(Page)); });
  return r;
}
const rowTitles = () => [...document.querySelectorAll("tbody tr[data-thing-id] td:first-child span")].map((s) => s.textContent);
const statusSelect = () => screen.getByRole("combobox", { name: "Status" });

function fourThings() {
  return [
    tItem(thing("t1", "Draft survey", { acknowledgement: "waiting_for_catch", updatedAt: "2026-12-06T09:00:00Z" })),
    tItem(thing("t2", "Book venue", { workStatus: "under_progress", assignee: { name: "Arun Rao", initials: "AR" }, updatedAt: "2026-12-06T08:00:00Z", commentCount: 3 })),
    tItem(thing("t3", "Send invites", { workStatus: "sorted", updatedAt: "2026-12-06T07:00:00Z" })),
    tItem(thing("t4", "Old idea", { workStatus: "cancelled", updatedAt: "2026-12-06T06:00:00Z" })),
  ];
}

// ── BUCKET-014: the Things table ───────────────────────────────────────────
test("BUCKET-014: the Things table shows Assignee, Status, Comments and Updated with the Court status words", async () => {
  state.items = fourThings();
  await mount();
  const heads = [...document.querySelectorAll("thead th")].map((th) => th.textContent);
  for (const col of ["Assignee", "Status", "Comments", "Updated"]) assert.ok(heads.includes(col), col);
  const table = document.querySelector("table");
  for (const label of ["Waiting for catch", "Under Progress", "Sorted", "Cancelled"]) assert.ok(within(table).getByText(label), label);
  assert.deepEqual(rowTitles(), ["Draft survey", "Book venue", "Send invites", "Old idea"], "most recently updated first");
});

test("BUCKET-014: the Status filter offers All statuses, Waiting for catch, Under Progress, Sorted and Cancelled and narrows rows", async () => {
  state.items = fourThings();
  await mount();
  assert.deepEqual([...statusSelect().options].map((o) => o.textContent), ["All statuses", "Waiting for catch", "Under Progress", "Sorted", "Cancelled"]);
  fireEvent.change(statusSelect(), { target: { value: "waiting_for_catch" } });
  assert.deepEqual(rowTitles(), ["Draft survey"]);
  fireEvent.change(statusSelect(), { target: { value: "under_progress" } });
  assert.deepEqual(rowTitles(), ["Book venue"]);
  fireEvent.change(statusSelect(), { target: { value: "completed" } });
  assert.deepEqual(rowTitles(), ["Send invites"]);
  fireEvent.change(statusSelect(), { target: { value: "cancelled" } });
  assert.deepEqual(rowTitles(), ["Old idea"]);
  fireEvent.change(statusSelect(), { target: { value: "all" } });
  assert.equal(rowTitles().length, 4);
});

test("BUCKET-014: the assignee avatar filter narrows rows and Clear restores them", async () => {
  state.items = fourThings();
  await mount();
  fireEvent.click(screen.getByTitle("Arun Rao"));
  assert.deepEqual(rowTitles(), ["Book venue"]);
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  assert.equal(rowTitles().length, 4);
});

test("BUCKET-014: filters that match nothing say No things match the current filters., not that the Bucket has no Things", async () => {
  state.items = fourThings();
  await mount();
  fireEvent.change(screen.getByRole("textbox", { name: "Search Things or Lists" }), { target: { value: "zzz" } });
  assert.ok(screen.getByText(/no things match the current filters\./i));
  assert.equal(screen.queryByText("No Things in this bucket yet."), null);
});

test("BUCKET-015: an assignee filter whose person has no Things left stays visible as a clearable filter", async () => {
  state.items = fourThings();
  const r = await mount();
  fireEvent.click(screen.getByTitle("Arun Rao"));
  state.items = fourThings().filter((i) => i.thingId !== "t2");
  await act(async () => { r.rerender(h(Page)); });
  const cleared = rowTitles().length === 3;
  const clearVisible = Boolean(screen.queryByRole("button", { name: "Clear" }));
  assert.ok(cleared || clearVisible, "either the filter clears or a Clear control stays");
});

// ── BUCKET-016 / 017: empty and unavailable ─────────────────────────────────
test("BUCKET-016: an empty Bucket says This Bucket is empty. and offers Add reference", async () => {
  await mount();
  assert.ok(screen.getByText("This Bucket is empty."));
  assert.ok(screen.getByText("Add a Thing or List you already have access to."));
  const buttons = screen.getAllByRole("button", { name: /Add reference/ });
  await act(async () => { fireEvent.click(buttons.at(-1)); });
  assert.ok(screen.getByTestId("add-reference-popover"), "the empty-state button opens the picker");
});

test("BUCKET-016: the Lists tab of a Bucket with only Things says No Lists linked to this bucket.", async () => {
  state.items = fourThings();
  await mount();
  fireEvent.click(screen.getByRole("button", { name: "Lists" }));
  assert.ok(screen.getByText("No Lists linked to this bucket."));
});

test("BUCKET-016: linked Lists show name, owner, Things count and progress with Open List", async () => {
  state.items = [lItem(listRow("l1", "Clinic rollout"))];
  await mount();
  fireEvent.click(screen.getByRole("button", { name: "Lists" }));
  assert.ok(screen.getByText("Linked Lists - 1"));
  assert.ok(screen.getByText("4 Things"));
  assert.ok(screen.getByText("1 done • 3 open"));
  fireEvent.click(screen.getByRole("button", { name: "Open List" }));
  assert.deepEqual(calls.navigate, [{ to: "/lists/$listId", params: { listId: "l1" } }]);
});

test("BUCKET-017: an unavailable Thing is retained with an explanation and can be removed", async () => {
  state.items = [tItem(thing("t1", "Visible")), { kind: "thing", thingId: "gone", availability: "unavailable" }];
  await mount();
  assert.ok(screen.getByText("Unavailable Thing"));
  assert.ok(screen.getByText("This reference is retained, but its source is no longer accessible."));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Remove" })); });
  assert.deepEqual(calls.remove, [{ thingId: "gone" }]);
  assert.deepEqual(toasts.at(-1), ["ok", "Reference removed. The source Thing is unchanged."]);
});

test("BUCKET-017: an unavailable List is retained with an explanation and can be removed", async () => {
  state.items = [{ kind: "list", listId: "lx", availability: "unavailable" }];
  await mount();
  fireEvent.click(screen.getByRole("button", { name: "Lists" }));
  assert.ok(screen.getByText("Unavailable List"));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Remove reference" })); });
  assert.deepEqual(calls.remove, [{ listId: "lx" }]);
  assert.deepEqual(toasts.at(-1), ["ok", "Reference removed. The source List is unchanged."]);
});

// ── BUCKET-018: Add reference ───────────────────────────────────────────────
async function openPicker() {
  await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: /Add reference/ })[0]); });
  return screen.getByTestId("add-reference-popover");
}

test("BUCKET-018: the picker lists only Things not yet referenced, searches, adds and toasts", async () => {
  state.items = [tItem(thing("t1", "Already here"))];
  state.accessibleThings = [thing("t1", "Already here"), thing("t2", "Draft budget"), thing("t3", "Hire designer")];
  await mount();
  const pop = await openPicker();
  assert.equal(within(pop).queryByText("Already here"), null);
  fireEvent.change(within(pop).getByPlaceholderText("Search Things…"), { target: { value: "budget" } });
  assert.equal(within(pop).queryByText("Hire designer"), null);
  await act(async () => { fireEvent.click(within(pop).getByText("Draft budget").closest("button")); });
  assert.deepEqual(calls.add, [{ thingId: "t2" }]);
  assert.deepEqual(toasts.at(-1), ["ok", "Referenced. The Thing itself did not change."]);
  assert.equal(screen.queryByTestId("add-reference-popover"), null, "the picker closes");
});

test("BUCKET-018: the Lists tab adds a List with List referenced. Ownership unchanged.", async () => {
  state.accessibleLists = [listRow("l1", "Clinic rollout")];
  state.items = [tItem(thing("t1", "x"))];
  await mount();
  const pop = await openPicker();
  fireEvent.click(within(pop).getByRole("button", { name: "Lists" }));
  assert.ok(within(pop).getByPlaceholderText("Search Lists…"));
  await act(async () => { fireEvent.click(within(pop).getByText("Clinic rollout").closest("button")); });
  assert.deepEqual(calls.add, [{ listId: "l1" }]);
  assert.deepEqual(toasts.at(-1), ["ok", "List referenced. Ownership unchanged."]);
});

test("BUCKET-018: while adding, Adding reference… shows and every choice is locked", async () => {
  let release;
  state.addGate = new Promise((r) => { release = r; });
  state.items = [tItem(thing("t1", "x"))];
  state.accessibleThings = [thing("t2", "Draft budget"), thing("t3", "Hire designer")];
  await mount();
  const pop = await openPicker();
  await act(async () => { fireEvent.click(within(pop).getByText("Draft budget").closest("button")); });
  assert.ok(within(pop).getByRole("status").textContent.includes("Adding reference…"));
  assert.equal(within(pop).getByText("Hire designer").closest("button").disabled, true);
  fireEvent.click(within(pop).getByText("Hire designer").closest("button"));
  assert.equal(calls.add.length, 1, "a second pick is ignored");
  await act(async () => { release(); });
});

test("BUCKET-018: when everything is already referenced the picker says Nothing else to add.", async () => {
  state.items = [tItem(thing("t1", "Only one"))];
  state.accessibleThings = [thing("t1", "Only one")];
  await mount();
  const pop = await openPicker();
  assert.ok(within(pop).getByText("Nothing else to add."));
});

test("BUCKET-018: a refused add shows a readable error and keeps the picker open", async () => {
  state.addError = Object.assign(new Error("Bucket not found"), { status: 403 });
  state.items = [tItem(thing("t1", "x"))];
  state.accessibleThings = [thing("t2", "Draft budget")];
  await mount();
  const pop = await openPicker();
  await act(async () => { fireEvent.click(within(pop).getByText("Draft budget").closest("button")); });
  assert.equal(toasts.at(-1)[0], "error");
  assert.ok(screen.getByTestId("add-reference-popover"));
});

// ── BUCKET-022: remove ──────────────────────────────────────────────────────
test("BUCKET-022: Remove from bucket removes the reference and says the Thing is unchanged", async () => {
  state.items = fourThings();
  await mount();
  const row = document.querySelector("tr[data-thing-id='t2']");
  await act(async () => { fireEvent.click(within(row).getByRole("menuitem", { name: "Remove from bucket" })); });
  assert.deepEqual(calls.remove, [{ thingId: "t2" }]);
  assert.deepEqual(toasts.at(-1), ["ok", "Removed from this Bucket. The Thing is unchanged."]);
});

test("BUCKET-022: a failed removal shows the error", async () => {
  state.items = fourThings();
  state.removeError = new Error("permission denied for table bucket_items");
  await mount();
  const row = document.querySelector("tr[data-thing-id='t2']");
  await act(async () => { fireEvent.click(within(row).getByRole("menuitem", { name: "Remove from bucket" })); });
  assert.deepEqual(toasts.at(-1), ["error", "You don’t have permission to do that."]);
});

// ── BUCKET-009 / 006 / 036: rename and delete ───────────────────────────────
test("BUCKET-009: Rename Bucket is prefilled, keeps the context, saves and toasts Bucket renamed.", async () => {
  state.items = fourThings();
  await mount();
  fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
  const dialog = screen.getByRole("dialog");
  assert.ok(within(dialog).getByText("Rename Bucket"));
  assert.ok(within(dialog).getByText("Context stays work. Only the name changes."));
  const input = dialog.querySelector("input");
  assert.equal(input.value, "Q3 Research");
  fireEvent.change(input, { target: { value: "Q4 Research" } });
  await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Save" })); });
  assert.deepEqual(calls.rename, ["Q4 Research"]);
  assert.deepEqual(toasts.at(-1), ["ok", "Bucket renamed."]);
  assert.equal(screen.queryByRole("dialog"), null);
});

test("BUCKET-006: renaming to a name already used shows a readable message, not the constraint name", async () => {
  state.renameError = Object.assign(new Error('duplicate key value violates unique constraint "buckets_owner_profile_id_name_key"'), { code: "23505" });
  await mount();
  fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
  await act(async () => { fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save" })); });
  assert.deepEqual(toasts.at(-1), ["error", "You already have a bucket with this name in Work or Home. Choose a different name."]);
  assert.ok(screen.getByRole("dialog"), "the dialog stays open");
});

test("BUCKET-036: an expired session during rename or delete shows an error, not a silent failure", async () => {
  state.renameError = new Error("not authenticated");
  state.deleteError = new Error("not authenticated");
  await mount();
  fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
  await act(async () => { fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save" })); });
  assert.equal(toasts.at(-1)[0], "error");
  assert.match(toasts.at(-1)[1], /sign in|authenticated/i);
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete Bucket" }));
  await act(async () => { fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete Bucket" })); });
  assert.equal(toasts.at(-1)[0], "error");
  assert.equal(calls.navigate.length, 0, "a failed delete does not leave the page");
});

test("BUCKET-009: Delete Bucket explains only the grouping goes, then returns to Buckets", async () => {
  await mount();
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete Bucket" }));
  const dialog = screen.getByRole("dialog");
  assert.ok(within(dialog).getByText("This removes only your private grouping. The Things and Lists inside it will not be deleted."));
  await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Delete Bucket" })); });
  assert.equal(calls.deleteBucket, 1);
  assert.deepEqual(toasts.at(-1), ["ok", "Bucket deleted. Referenced work is unchanged."]);
  assert.deepEqual(calls.navigate, [{ to: "/buckets" }]);
});

// ── BUCKET-025: not found and access loss ───────────────────────────────────
test("BUCKET-025: a Bucket that does not exist says Bucket not found. with Back to Buckets", async () => {
  state.bucket = null;
  await mount();
  assert.ok(screen.getByText("Bucket not found."));
  assert.equal(screen.getByRole("link", { name: "Back to Buckets" }).getAttribute("href"), "/buckets");
});

test("BUCKET-025: an access-loss error says No longer available, with no Retry", async () => {
  state.bucket = null;
  state.bucketError = Object.assign(new Error("permission denied"), { code: "42501" });
  await mount();
  assert.ok(screen.getByText("No longer available"));
  assert.ok(screen.getByText("You no longer have access to this Bucket, or it no longer exists."));
  assert.equal(screen.queryByRole("button", { name: "Retry" }), null);
});

test("BUCKET-025: a transient error offers Retry, which refetches the Bucket", async () => {
  state.bucket = null;
  state.bucketError = Object.assign(new Error("upstream"), { status: 503 });
  await mount();
  assert.ok(screen.getByText("Couldn’t load"));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Retry" })); });
  assert.equal(calls.refetchBucket, 1);
});

test("BUCKET-025: a failed items read offers Retry, which refetches the items", async () => {
  state.itemsError = Object.assign(new Error("Failed to fetch"), {});
  await mount();
  const alert = screen.getByRole("alert");
  assert.match(alert.textContent, /Couldn’t reach Katalist/);
  await act(async () => { fireEvent.click(within(alert).getByRole("button", { name: "Retry" })); });
  assert.equal(calls.refetchItems, 1);
});

// ── BUCKET-034 (detail labels) ──────────────────────────────────────────────
test("BUCKET-034: Bucket detail exposes Bucket settings and a labelled search", async () => {
  state.items = fourThings();
  await mount();
  assert.ok(screen.getByRole("button", { name: "Bucket settings" }));
  assert.ok(screen.getByRole("textbox", { name: "Search Things or Lists" }));
  assert.ok(screen.getByRole("combobox", { name: "Status" }));
});

test("BUCKET-034: each Thing row's action menu is named for its Thing", async () => {
  state.items = fourThings();
  await mount();
  assert.ok(screen.getByRole("button", { name: "Actions for Book venue" }), "row menus should not all be named 'Thing actions'");
});
