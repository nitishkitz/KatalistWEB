import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, createContext, useContext, Fragment } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen, within, waitFor } from "@testing-library/react";

/**
 * Catalogue 03 §1 (web /lists): states, search, role filter, sort, row
 * actions, and the Create / Edit List dialog. useLists, storage and the RPC
 * wrappers are scripted; AsyncState and the page itself are real.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let state;
const calls = { create: [], refetch: 0, upload: [], cover: [], description: [], revoked: [], clipboard: [] };
let uploadError = null;
let createError = null;
const toasts = [];

mock.module("@tanstack/react-router", {
  namedExports: {
    createFileRoute: () => (opts) => opts,
    Link: ({ to, params, children, viewTransition: _vt, ...rest }) =>
      h("a", { href: params?.listId ? to.replace("$listId", params.listId) : to, ...rest }, children),
  },
});
mock.module("@/components/layout/AppShell", { namedExports: { AppShell: ({ children }) => h("main", null, children) } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: ({ name }) => h("span", { "data-avatar": name }) } });
mock.module("@/features/things/use-local-version", { namedExports: { useLocalVersion: () => 0 } });
mock.module("@/features/context/use-app-context", { namedExports: { useAppContext: () => ({ context: state.mode, setContext: () => {} }) } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewMode: () => false, isPreviewSession: () => false, demoEnabled: false } });
mock.module("@/features/lists/use-lists", {
  namedExports: {
    useLists: () => ({
      lists: state.lists,
      isLoading: state.isLoading,
      hasFetchedOnce: state.hasFetchedOnce,
      error: state.error,
      preview: false,
      refetch: async () => { calls.refetch++; },
      create: {
        mutateAsync: async (input) => {
          calls.create.push(input);
          if (createError) throw createError;
          return { id: "new-list-id" };
        },
        isPending: false,
      },
    }),
  },
});
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      storage: {
        from: (bucket) => ({
          upload: async (p, file, opts) => (calls.upload.push([bucket, p, file.name, opts?.contentType]), { error: uploadError }),
        }),
      },
    },
  },
});
mock.module("@/features/things/rpc", {
  namedExports: {
    rpcSetListCover: async (id, p) => calls.cover.push([id, p]),
    rpcSetListDescription: async (id, d) => calls.description.push([id, d]),
  },
});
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
    DropdownMenuItem: ({ children, onClick, asChild }) =>
      asChild ? h(Fragment, null, children) : h("button", { type: "button", role: "menuitem", onClick: (e) => onClick?.(e) }, children),
    DropdownMenuRadioGroup: ({ children, onValueChange }) => h(RadioCtx.Provider, { value: onValueChange }, children),
    DropdownMenuRadioItem: function RadioItem({ children, value }) {
      const onChange = useContext(RadioCtx);
      return h("button", { type: "button", role: "menuitemradio", onClick: () => onChange(value) }, children);
    },
  },
});

URL.createObjectURL = (f) => `blob:${f.name}`;
URL.revokeObjectURL = (u) => calls.revoked.push(u);
Object.defineProperty(globalThis.navigator, "clipboard", {
  value: { writeText: async (t) => { if (state.clipboardFails) throw new Error("denied"); calls.clipboard.push(t); } },
  configurable: true,
});

const { Route } = await import("@/routes/lists.index");
const ListsPage = Route.component;

function row(id, name, extra = {}) {
  return {
    id, name, context: "work", role: "owner", description: null, coverUrl: null,
    ownerLine: "Owned by you", ownerActorId: "me", members: [{ name: "Riya", role: "owner", initials: "R" }],
    memberCount: 1, thingCount: 0, doneCount: 0, inProgressCount: 0, unread: 0,
    latestActivity: "Updated", updatedAt: "now", updatedAtIso: "2026-12-01T10:00:00Z", color: "bg-violet-600", ...extra,
  };
}

beforeEach(() => {
  state = { mode: "work", lists: [], isLoading: false, hasFetchedOnce: true, error: null, clipboardFails: false };
  for (const k of Object.keys(calls)) calls[k] = Array.isArray(calls[k]) ? [] : 0;
  uploadError = null;
  createError = null;
  toasts.length = 0;
  Object.defineProperty(globalThis.navigator, "onLine", { get: () => true, configurable: true });
});
afterEach(() => cleanup());

async function mount() {
  let r;
  await act(async () => { r = render(h(ListsPage)); });
  return r;
}
// The name link carries a per-row view-transition name; the "Open List" menu link does not.
const names = () => [...document.querySelectorAll("tbody a[style*='list-title-']")].map((a) => a.textContent);
const file = (name, type, size) => {
  const f = new File(["x"], name, { type });
  Object.defineProperty(f, "size", { value: size });
  return f;
};

// ── States ──────────────────────────────────────────────────────────────────
test("LIST-005: the first load shows the skeleton, never the empty state", async () => {
  state = { ...state, isLoading: true, hasFetchedOnce: false };
  await mount();
  assert.equal(screen.queryByText("No Lists yet"), null);
  assert.ok(document.querySelector(".animate-in"), "the Lists skeleton is shown");
});

test("LIST-006: no Lists shows 'No Lists yet' with its description", async () => {
  await mount();
  assert.ok(screen.getByText("No Lists yet"));
  assert.ok(screen.getByText("Create your first List to start organizing shared work."));
});

test("LIST-007: a cold load error offers Retry, which refetches", async () => {
  state = { ...state, hasFetchedOnce: false, error: Object.assign(new Error("Network down"), { status: 500 }) };
  await mount();
  const retry = screen.getByRole("button", { name: /retry|try again/i });
  await act(async () => { fireEvent.click(retry); });
  assert.equal(calls.refetch, 1);
});

test("LIST-008: a background refresh error keeps the loaded Lists visible", async () => {
  state = { ...state, lists: [row("l1", "Clinic rollout")], error: new Error("refresh failed") };
  await mount();
  assert.deepEqual(names(), ["Clinic rollout"]);
});

test("LIST-009: offline with Lists already loaded still shows them and no empty state", async () => {
  Object.defineProperty(globalThis.navigator, "onLine", { get: () => false, configurable: true });
  state = { ...state, lists: [row("l1", "Clinic rollout")] };
  await mount();
  assert.deepEqual(names(), ["Clinic rollout"]);
  assert.equal(screen.queryByText("No Lists yet"), null);
});

// ── Search, role filter, sort ───────────────────────────────────────────────
function three() {
  return [
    row("l1", "Clinic rollout", { updatedAtIso: "2026-12-05T10:00:00Z", thingCount: 4, doneCount: 1 }),
    row("l2", "Budget", { role: "collaborator", ownerLine: "Owned by Ravi", members: [{ name: "Ravi", role: "owner" }, { name: "Meera", role: "collaborator" }], updatedAtIso: "2026-12-01T10:00:00Z", thingCount: 9, doneCount: 9 }),
    row("l3", "Audit", { role: "view_only", ownerLine: "Owned by Sam", updatedAtIso: null, thingCount: 1, doneCount: 0 }),
  ];
}

test("LIST-001: Lists are grouped under Owned by Me, Collaborating and View Only with counts", async () => {
  state.lists = three();
  await mount();
  for (const title of ["Owned by Me", "Collaborating", "View Only"]) {
    const heading = screen.getByRole("heading", { name: title });
    assert.equal(heading.parentElement.querySelector("span").textContent, "1", title);
  }
});

test("LIST-010: search matches the List name, the owner line or a member name; Clear search empties it", async () => {
  state.lists = three();
  await mount();
  const search = screen.getByRole("textbox", { name: "Search Lists" });
  fireEvent.change(search, { target: { value: "clinic" } });
  assert.deepEqual(names(), ["Clinic rollout"]);
  fireEvent.change(search, { target: { value: "sam" } });
  assert.deepEqual(names(), ["Audit"]);
  fireEvent.change(search, { target: { value: "meera" } });
  assert.deepEqual(names(), ["Budget"]);
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  assert.equal(search.value, "");
  assert.equal(names().length, 3);
});

test("LIST-011: a role pill narrows to that role; clicking it again returns to All", async () => {
  state.lists = three();
  await mount();
  fireEvent.click(screen.getByRole("button", { name: "Collaborating" }));
  assert.deepEqual(names(), ["Budget"]);
  fireEvent.click(screen.getByRole("button", { name: "Collaborating" }));
  assert.equal(names().length, 3);
  fireEvent.click(screen.getByRole("button", { name: "View only" }));
  assert.deepEqual(names(), ["Audit"]);
  fireEvent.click(screen.getByRole("button", { name: "All" }));
  assert.equal(names().length, 3);
});

test("LIST-012: filters that match nothing say so, and Clear all filters brings the Lists back", async () => {
  state.lists = three();
  await mount();
  fireEvent.change(screen.getByRole("textbox", { name: "Search Lists" }), { target: { value: "zzz" } });
  assert.ok(screen.getByText("No lists match your criteria"));
  fireEvent.click(screen.getByRole("button", { name: "Clear all filters" }));
  assert.equal(names().length, 3);
});

test("LIST-013: sort by recent (default, missing dates last), name, Things count and progress", async () => {
  // One role so the order is visible in a single group.
  state.lists = three().map((l) => ({ ...l, role: "owner" }));
  await mount();
  assert.deepEqual(names(), ["Clinic rollout", "Budget", "Audit"]);
  fireEvent.click(screen.getByRole("menuitemradio", { name: "Name (A to Z)" }));
  assert.deepEqual(names(), ["Audit", "Budget", "Clinic rollout"]);
  fireEvent.click(screen.getByRole("menuitemradio", { name: "Things count" }));
  assert.deepEqual(names(), ["Budget", "Clinic rollout", "Audit"]);
  fireEvent.click(screen.getByRole("menuitemradio", { name: "Progress" }));
  assert.deepEqual(names(), ["Budget", "Clinic rollout", "Audit"]);
});

test("LIST-014: a row shows members, Things, progress, unread and the update time with a full-date title", async () => {
  state.lists = [row("l1", "Clinic rollout", { thingCount: 4, doneCount: 1, unread: 3, memberCount: 5 }), row("l2", "Budget", { updatedAtIso: null })];
  await mount();
  const tr = screen.getAllByText("Clinic rollout").find((n) => n.closest("tr")).closest("tr");
  assert.ok(within(tr).getByText("4"));
  assert.ok(within(tr).getByText("1 done • 3 open"));
  assert.ok(within(tr).getByText("3"), "unread count");
  assert.ok(within(tr).getByText("+4"), "member overflow");
  const other = screen.getAllByText("Budget").find((n) => n.closest("tr")).closest("tr");
  assert.equal(other.querySelector("time").getAttribute("title"), "Update time unavailable");
  assert.ok(within(other).getByText("—"), "no unread shows a dash");
});

test("LIST-017: row actions: Edit details only for the owner, Copy Link copies the List URL and toasts", async () => {
  state.lists = [row("l1", "Clinic rollout"), row("l2", "Budget", { role: "collaborator" })];
  await mount();
  const ownerRow = screen.getAllByText("Clinic rollout").find((n) => n.closest("tr")).closest("tr");
  const collabRow = screen.getAllByText("Budget").find((n) => n.closest("tr")).closest("tr");
  assert.ok(within(ownerRow).getByRole("menuitem", { name: /Edit details/ }));
  assert.equal(within(collabRow).queryByRole("menuitem", { name: /Edit details/ }), null);
  await act(async () => { fireEvent.click(within(collabRow).getByRole("menuitem", { name: /Copy Link/ })); });
  assert.deepEqual(calls.clipboard, ["http://localhost/lists/l2"]);
  assert.deepEqual(toasts.at(-1), ["ok", "List link copied to clipboard"]);
  state.clipboardFails = true;
  await act(async () => { fireEvent.click(within(collabRow).getByRole("menuitem", { name: /Copy Link/ })); });
  assert.deepEqual(toasts.at(-1), ["error", "Couldn’t copy the List link."]);
});

// ── Create ──────────────────────────────────────────────────────────────────
async function openCreate() {
  await mount();
  fireEvent.click(screen.getByRole("button", { name: "New List" }));
}
const nameInput = () => screen.getByPlaceholderText("e.g. Q3 Marketing Plan");

test("LIST-019: Create New List shows the active mode, no context picker, focuses the name and stays disabled until a name is typed", async () => {
  state.mode = "home";
  await openCreate();
  assert.ok(screen.getByText("Create New List"));
  assert.ok(screen.getByText("Creating in Home mode"));
  assert.equal(screen.queryByRole("combobox"), null, "no context picker");
  assert.equal(document.activeElement, nameInput());
  const submit = screen.getByRole("button", { name: "Create List" });
  assert.equal(submit.disabled, true);
  fireEvent.change(nameInput(), { target: { value: "   " } });
  assert.equal(submit.disabled, true, "whitespace is not a name");
  fireEvent.change(nameInput(), { target: { value: "Q3 plan" } });
  assert.equal(submit.disabled, false);
});

test("LIST-020: Create sends the trimmed name and description, toasts and closes", async () => {
  await openCreate();
  fireEvent.change(nameInput(), { target: { value: "  Q3 plan  " } });
  fireEvent.change(screen.getByPlaceholderText("What is this list for?"), { target: { value: "  Hiring  " } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create List" })); });
  assert.deepEqual(calls.create, [{ name: "Q3 plan", description: "Hiring" }]);
  assert.deepEqual(toasts.at(-1), ["ok", "List created successfully."]);
  assert.equal(screen.queryByText("Create New List"), null);
});

test("LIST-022: the List name is limited to 120 characters, like mobile", async () => {
  await openCreate();
  assert.equal(nameInput().maxLength, 120);
});

test("LIST-023: the description is limited to 500 characters (the server limit)", async () => {
  await openCreate();
  assert.equal(screen.getByPlaceholderText("What is this list for?").maxLength, 500);
});

test("LIST-023: a too-long description refused by the server shows a readable message, not a constraint name", async () => {
  createError = Object.assign(new Error('new row for relation "lists" violates check constraint "lists_description_length"'), { code: "23514" });
  await openCreate();
  fireEvent.change(nameInput(), { target: { value: "Q3 plan" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create List" })); });
  const [, message] = toasts.at(-1);
  assert.doesNotMatch(message, /lists_description_length|violates check constraint/);
  assert.ok(screen.getByText("Create New List"), "the dialog stays open");
});

test("LIST-024: a non-image or an image over 5 MB is refused and nothing is staged", async () => {
  await openCreate();
  const input = document.querySelector("input[type=file]");
  fireEvent.change(input, { target: { files: [file("notes.pdf", "application/pdf", 10)] } });
  assert.deepEqual(toasts.at(-1), ["error", "Please choose an image file."]);
  fireEvent.change(input, { target: { files: [file("big.png", "image/png", 5 * 1024 * 1024 + 1)] } });
  assert.deepEqual(toasts.at(-1), ["error", "Image must be under 5 MB."]);
  assert.equal(screen.queryByAltText("Cover preview"), null);
});

test("LIST-025: a valid cover uploads to list-covers under the new List id, then set_list_cover", async () => {
  await openCreate();
  fireEvent.change(nameInput(), { target: { value: "Q3 plan" } });
  fireEvent.change(document.querySelector("input[type=file]"), { target: { files: [file("Cover.PNG", "image/png", 1000)] } });
  assert.ok(screen.getByAltText("Cover preview"));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create List" })); });
  assert.equal(calls.upload.length, 1);
  const [bucket, p, , type] = calls.upload[0];
  assert.equal(bucket, "list-covers");
  assert.match(p, /^new-list-id\/[0-9a-f-]{36}\.png$/);
  assert.equal(type, "image/png");
  assert.deepEqual(calls.cover, [["new-list-id", p]]);
});

test("LIST-026: a failed cover upload still creates the List and says the cover was not saved", async () => {
  uploadError = { message: "new row violates row-level security policy", statusCode: "403" };
  await openCreate();
  fireEvent.change(nameInput(), { target: { value: "Q3 plan" } });
  fireEvent.change(document.querySelector("input[type=file]"), { target: { files: [file("c.png", "image/png", 1000)] } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create List" })); });
  assert.equal(calls.create.length, 1);
  assert.equal(calls.cover.length, 0);
  assert.ok(toasts.some(([, m]) => m.startsWith("Saved, but the cover image could not be uploaded.")));
  assert.ok(toasts.some(([k, m]) => k === "ok" && m === "List created successfully."));
});

test("LIST-027: removing a staged cover clears the preview, revokes its blob URL and uploads nothing", async () => {
  await openCreate();
  fireEvent.change(nameInput(), { target: { value: "Q3 plan" } });
  fireEvent.change(document.querySelector("input[type=file]"), { target: { files: [file("c.png", "image/png", 1000)] } });
  fireEvent.click(screen.getByRole("button", { name: "Remove cover image" }));
  assert.equal(screen.queryByAltText("Cover preview"), null);
  assert.deepEqual(calls.revoked, ["blob:c.png"]);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create List" })); });
  assert.equal(calls.upload.length, 0);
});

test("LIST-052: an expired session during Create says to sign in again", async () => {
  createError = Object.assign(new Error("JWT expired"), { status: 401, code: "PGRST301" });
  await openCreate();
  fireEvent.change(nameInput(), { target: { value: "Q3 plan" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create List" })); });
  assert.equal(toasts.at(-1)[0], "error");
  assert.match(toasts.at(-1)[1], /sign in/i);
});

// ── Edit ────────────────────────────────────────────────────────────────────
async function openEdit(extra = {}) {
  state.lists = [row("l1", "Clinic rollout", { description: "Old", ...extra })];
  await mount();
  const tr = screen.getAllByText("Clinic rollout").find((n) => n.closest("tr")).closest("tr");
  fireEvent.click(within(tr).getByRole("menuitem", { name: /Edit details/ }));
}

test("LIST-028: Edit List keeps the name read-only, saves the description, then toasts List updated.", async () => {
  await openEdit();
  assert.ok(screen.getByText("Edit List"));
  assert.ok(screen.getByText("Update the description and cover image for this list."));
  assert.equal(nameInput().disabled, true);
  assert.equal(nameInput().value, "Clinic rollout");
  fireEvent.change(screen.getByPlaceholderText("What is this list for?"), { target: { value: "  " } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save Changes" })); });
  assert.deepEqual(calls.description, [["l1", null]], "a blank description is cleared");
  assert.deepEqual(toasts.at(-1), ["ok", "List updated."]);
  assert.equal(calls.create.length, 0);
});

test("LIST-029: removing the existing cover in Edit List clears it on the server", async () => {
  await openEdit({ coverUrl: "https://signed.example/l1/cover.png" });
  assert.ok(screen.getByAltText("Cover preview"));
  fireEvent.click(screen.getByRole("button", { name: "Remove cover image" }));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save Changes" })); });
  assert.deepEqual(calls.cover, [["l1", null]], "set_list_cover should be called to clear the cover");
});

// ── Accessibility and dirty close ───────────────────────────────────────────
test("LIST-049: the create dialog is a labelled modal and Escape closes it", async () => {
  await openCreate();
  const dialog = screen.getByRole("dialog", { name: "Create New List" });
  assert.equal(dialog.getAttribute("aria-modal"), "true");
  assert.ok(screen.getByLabelText("List Name"), "the name label is tied to its input");
  fireEvent.keyDown(dialog, { key: "Escape" });
  assert.equal(screen.queryByText("Create New List"), null);
});

test("LIST-050: closing the create dialog with a typed name asks before discarding", async () => {
  await openCreate();
  fireEvent.change(nameInput(), { target: { value: "Half typed" } });
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => assert.ok(screen.getByText("Discard your changes?")));
});
