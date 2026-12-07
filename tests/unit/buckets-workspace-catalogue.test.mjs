import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, Fragment } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen, within } from "@testing-library/react";

/**
 * Catalogue 03 §6 (web /buckets workspace, src/routes/buckets.index.tsx with
 * BucketThingsTable and AddToBucketDialog): empty and loading states,
 * creation errors, the workspace table's filters and row actions, the
 * multi-pick Add to bucket dialog, and accessible names.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let state;
const toasts = [];
const calls = { create: [], add: [], remove: [], refetchBuckets: 0, refetchItems: 0 };

mock.module("@tanstack/react-router", {
  namedExports: {
    createFileRoute: () => (opts) => opts,
    Link: ({ to, params, children }) => h("a", { href: params?.listId ? to.replace("$listId", params.listId) : to }, children),
  },
});
mock.module("@/components/layout/AppShell", { namedExports: { AppShell: ({ children }) => h("main", null, children) } });
mock.module("@/features/things/use-local-version", { namedExports: { useLocalVersion: () => 0 } });
mock.module("@/features/court/CourtDetailModal", { namedExports: { CourtDetailModal: () => null } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: ({ name }) => h("span", { "data-avatar": name }) } });
mock.module("@/features/lists/use-list-things", { namedExports: { useListThings: () => ({ things: [], isLoading: false }) } });
mock.module("@/features/buckets/use-buckets", {
  namedExports: {
    useBuckets: () => ({
      buckets: state.buckets,
      isLoading: state.bucketsLoading,
      hasFetchedOnce: state.hasFetchedOnce,
      error: state.bucketsError,
      refetch: async () => { calls.refetchBuckets++; },
      create: { isPending: false, mutateAsync: async (name) => { calls.create.push(name); if (state.createError) throw state.createError; } },
    }),
  },
});
mock.module("@/features/buckets/use-bucket-items", {
  namedExports: {
    useBucketItems: () => ({
      items: state.items,
      isLoading: state.itemsLoading,
      error: state.itemsError,
      refetch: async () => { calls.refetchItems++; },
      add: { mutateAsync: async (t) => { calls.add.push(t); const err = state.addErrors?.[t.thingId ?? t.listId]; if (err) throw err; } },
      remove: { mutateAsync: async (t) => { calls.remove.push(t); } },
    }),
    useAccessibleThings: () => state.accessibleThings,
    useAccessibleLists: () => state.accessibleLists,
  },
});
mock.module("sonner", {
  namedExports: { toast: Object.assign((m) => toasts.push(["info", m]), { success: (m) => toasts.push(["ok", m]), error: (m) => toasts.push(["error", m]) }) },
});
mock.module("@/components/ui/dropdown-menu", {
  namedExports: {
    DropdownMenu: ({ children }) => h(Fragment, null, children),
    DropdownMenuTrigger: ({ children }) => h(Fragment, null, children),
    DropdownMenuContent: ({ children }) => h("div", { role: "menu" }, children),
    DropdownMenuItem: ({ children, onSelect, asChild, disabled }) =>
      asChild ? h(Fragment, null, children) : h("button", { type: "button", role: "menuitem", disabled, onClick: () => onSelect?.() }, children),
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

const { Route } = await import("@/routes/buckets.index");
const Page = Route.component;

function bucket(id, name, extra = {}) {
  return { id, name, context: "work", thingCount: 2, listCount: 1, progressTotal: 4, progressCompleted: 1, color: "", ...extra };
}
function thing(id, title, extra = {}) {
  return {
    id, title, context: "work", workStatus: "not_started", acknowledgement: "caught", ownerImportance: "next", listId: null,
    assignee: { name: "Riya Shah", initials: "RS", avatarUrl: null }, dueAt: null, updatedAt: "2026-12-06T10:00:00Z", ...extra,
  };
}
const tItem = (t) => ({ kind: "thing", thingId: t.id, availability: "available", thing: t });
const listRow = (id, name) => ({ id, name, context: "work", role: "owner", ownerLine: "Owned by you", members: [{ name: "Riya Shah", role: "owner", initials: "RS" }], thingCount: 3, doneCount: 0, inProgressCount: 0, coverUrl: null, updatedAtIso: "2026-12-01T10:00:00Z" });

beforeEach(() => {
  state = {
    buckets: [], bucketsLoading: false, hasFetchedOnce: true, bucketsError: null, createError: null,
    items: [], itemsLoading: false, itemsError: null, accessibleThings: [], accessibleLists: [], addErrors: null,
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
const rows = () => [...document.querySelectorAll("[data-testid=bucket-thing-row] .buckets-thing-title")].map((b) => b.textContent);
const menuItem = (name) => screen.getAllByRole("menuitem").find((b) => b.textContent === name);

// ── BUCKET-002 / 003: states ────────────────────────────────────────────────
test("BUCKET-002: no Buckets shows No Buckets yet and Your private focus space", async () => {
  await mount();
  assert.ok(screen.getByText("No Buckets yet"));
  assert.ok(screen.getByText("Create a private collection of Things and Lists."));
  assert.ok(screen.getByText("Your private focus space"));
});

test("BUCKET-003: a slow first load shows the Loading buckets placeholder and no empty state", async () => {
  state.bucketsLoading = true;
  state.hasFetchedOnce = false;
  await mount();
  assert.ok(screen.getByLabelText("Loading buckets"));
  assert.equal(screen.queryByText("No Buckets yet"), null);
  assert.equal(screen.queryByText("Your private focus space"), null);
});

test("BUCKET-006: creating a Bucket whose name already exists shows a readable message", async () => {
  state.createError = Object.assign(new Error('duplicate key value violates unique constraint "buckets_owner_profile_id_name_key"'), { code: "23505" });
  await mount();
  fireEvent.click(screen.getByRole("button", { name: /Create bucket/ }));
  fireEvent.change(screen.getByPlaceholderText("e.g. My priorities, Q3 Research"), { target: { value: " Q3 " } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create" })); });
  assert.deepEqual(calls.create, ["Q3"]);
  assert.deepEqual(toasts.at(-1), ["error", "You already have a bucket with this name in Work or Home. Choose a different name."]);
  assert.ok(screen.getByText("Create Bucket"), "the form stays open");
});

test("BUCKET-036: an expired session during create shows an error, not a silent failure", async () => {
  state.createError = new Error("not authenticated");
  await mount();
  fireEvent.click(screen.getByRole("button", { name: /Create bucket/ }));
  fireEvent.change(screen.getByPlaceholderText("e.g. My priorities, Q3 Research"), { target: { value: "Q3" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create" })); });
  assert.equal(toasts.at(-1)[0], "error");
  assert.match(toasts.at(-1)[1], /sign in|authenticated/i);
});

// ── BUCKET-014 / 016 / 022 on the workspace table ──────────────────────────
function seeded() {
  state.buckets = [bucket("b1", "Q3 Research"), bucket("b2", "Home reno", { progressTotal: 0, progressCompleted: 0 })];
  state.items = [
    tItem(thing("t1", "Draft survey", { acknowledgement: "waiting_for_catch", updatedAt: "2026-12-06T09:00:00Z" })),
    tItem(thing("t2", "Book venue", { workStatus: "under_progress", assignee: { name: "Arun Rao", initials: "AR" }, updatedAt: "2026-12-06T08:00:00Z" })),
    tItem(thing("t3", "Send invites", { workStatus: "sorted", updatedAt: "2026-12-06T07:00:00Z" })),
  ];
}

test("BUCKET-014: the workspace table filters by status and assignee, and no match offers Clear filters", async () => {
  seeded();
  await mount();
  assert.deepEqual(rows(), ["Draft survey", "Book venue", "Send invites"]);
  fireEvent.click(menuItem("In progress"));
  assert.deepEqual(rows(), ["Book venue"]);
  fireEvent.click(menuItem("All status"));
  fireEvent.click(menuItem("Arun Rao"));
  assert.deepEqual(rows(), ["Book venue"]);
  fireEvent.change(screen.getByRole("textbox", { name: "Search things in bucket" }), { target: { value: "zzz" } });
  assert.ok(screen.getByText("No things match the current filters."));
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  assert.equal(rows().length, 3);
});

test("BUCKET-016: an empty Bucket in the workspace says it is empty", async () => {
  state.buckets = [bucket("b1", "Q3 Research")];
  await mount();
  assert.ok(screen.getByText(/this bucket is empty\./i));
  assert.ok(screen.getByText("Add a Thing or List you already have access to."));
});

test("BUCKET-016: a failed items read in the workspace offers Retry", async () => {
  state.buckets = [bucket("b1", "Q3 Research")];
  state.itemsError = new Error("boom");
  await mount();
  const alert = screen.getByRole("alert");
  await act(async () => { fireEvent.click(within(alert).getByRole("button", { name: "Retry" })); });
  assert.equal(calls.refetchItems, 1);
});

test("BUCKET-022: removing a Thing from the workspace says the Thing itself is unchanged", async () => {
  seeded();
  await mount();
  const row = screen.getByText("Book venue").closest("[data-testid=bucket-thing-row]");
  await act(async () => { fireEvent.click(within(row).getByRole("menuitem", { name: "Remove from bucket" })); });
  assert.deepEqual(calls.remove, [{ thingId: "t2" }]);
  assert.equal(toasts.at(-1)[0], "ok");
  assert.match(toasts.at(-1)[1], /unchanged/i, "same reassurance as Bucket detail: the source Thing is not touched");
});

// ── BUCKET-034: accessible names ────────────────────────────────────────────
test("BUCKET-034: the workspace exposes its navigation, Bucket buttons, progress and table controls by name", async () => {
  seeded();
  await mount();
  assert.ok(screen.getByRole("complementary", { name: "Bucket navigation" }));
  assert.ok(screen.getByRole("navigation", { name: "Your buckets" }));
  const show = screen.getByRole("button", { name: "Show Q3 Research" });
  assert.equal(show.getAttribute("aria-pressed"), "true");
  const progress = screen.getByRole("progressbar", { name: "Q3 Research progress" });
  assert.equal(progress.getAttribute("aria-valuenow"), "25");
  assert.ok(screen.getByRole("button", { name: "Actions for Book venue" }));
  assert.ok(screen.getByRole("textbox", { name: "Search things in bucket" }));
  assert.ok(screen.getByRole("button", { name: "Filter by assignee" }));
  assert.ok(screen.getByRole("button", { name: "Filter by status" }));
});

test("BUCKET-034: switching Bucket updates the pressed button and the progress label", async () => {
  seeded();
  await mount();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Show Home reno" })); });
  assert.equal(screen.getByRole("button", { name: "Show Home reno" }).getAttribute("aria-pressed"), "true");
  assert.ok(screen.getByRole("progressbar", { name: "Home reno progress" }));
  assert.match(document.querySelector(".buckets-completion").textContent, /—\s*complete/);
});

// ── BUCKET-019: Add to bucket dialog ────────────────────────────────────────
async function openAdd() {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Add reference/ })); });
  return screen.getByRole("dialog");
}

test("BUCKET-019: picking several Things and Lists adds each and toasts Added <n> to <bucket>.", async () => {
  seeded();
  state.accessibleThings = [thing("t1", "Draft survey"), thing("t9", "New thing")];
  state.accessibleLists = [listRow("l1", "Clinic rollout")];
  await mount();
  const dialog = await openAdd();
  assert.ok(within(dialog).getByText("Add to Q3 Research"));
  assert.equal(within(dialog).queryByText("Draft survey"), null, "already referenced Things are hidden");
  assert.ok(within(dialog).getByText("Nothing selected"));
  fireEvent.click(within(dialog).getByText("New thing").closest("button"));
  fireEvent.click(within(dialog).getByRole("tab", { name: /Lists/ }));
  fireEvent.click(within(dialog).getByText("Clinic rollout").closest("button"));
  assert.ok(within(dialog).getByText("2 selected"));
  await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Add 2" })); });
  assert.deepEqual(calls.add, [{ thingId: "t9" }, { listId: "l1" }]);
  assert.deepEqual(toasts.at(-1), ["ok", "Added 2 to Q3 Research."]);
  assert.equal(screen.queryByRole("dialog"), null);
});

test("BUCKET-019: when one add fails, the others are added, the first failure is toasted and the dialog stays", async () => {
  seeded();
  state.accessibleThings = [thing("t8", "A"), thing("t9", "B")];
  state.addErrors = { t9: new Error("permission denied") };
  await mount();
  const dialog = await openAdd();
  fireEvent.click(within(dialog).getByText("A").closest("button"));
  fireEvent.click(within(dialog).getByText("B").closest("button"));
  await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Add 2" })); });
  assert.ok(toasts.some((t) => t[0] === "ok" && t[1] === "Added 1 to Q3 Research."));
  assert.deepEqual(toasts.at(-1), ["error", "You don’t have permission to do that."]);
  assert.ok(screen.getByRole("dialog"));
});

test("BUCKET-019: a search with no result says No matches.; with nothing left it says Nothing else to add.", async () => {
  seeded();
  state.accessibleThings = [thing("t1", "Draft survey")];
  await mount();
  const dialog = await openAdd();
  assert.ok(within(dialog).getByText("Nothing else to add."));
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Search" }), { target: { value: "zzz" } });
  assert.ok(within(dialog).getByText("No matches."));
});
