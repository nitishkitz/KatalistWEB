import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, Fragment, useRef, useState } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen, within, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 03 §7 (web Bucket notes, src/features/buckets/BucketNotesWorkspace.tsx):
 * the notes board, create, autosave states, conflict, delete, files, linked
 * work, Toss selection as Thing, the load error and accessible names.
 * TipTap is replaced by a textarea that drives the same onUpdate /
 * onSelectionUpdate callbacks; notesApi, files and links are scripted.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// ── TipTap stand-in ─────────────────────────────────────────────────────────
mock.module("@tiptap/react", {
  namedExports: {
    useEditor: (opts) => {
      const ref = useRef(null);
      if (!ref.current) {
        const first = opts.content?.content?.[0]?.content?.[0]?.text ?? "";
        const ed = {
          text: first,
          sel: { from: 0, to: 0 },
          opts,
          getText: () => ed.text,
          getJSON: () => ({ type: "doc", content: [{ type: "paragraph", content: ed.text ? [{ type: "text", text: ed.text }] : [] }] }),
          get state() { return { doc: { textBetween: (f, t) => ed.text.slice(f, t) }, selection: ed.sel }; },
        };
        ref.current = ed;
      }
      return ref.current;
    },
    EditorContent: function EditorContent({ editor }) {
      const [, force] = useState(0);
      return h("textarea", {
        "aria-label": "Note body",
        value: editor.text,
        onChange: (e) => { editor.text = e.target.value; force((n) => n + 1); editor.opts.onUpdate({ editor }); },
        onSelect: (e) => { editor.sel = { from: e.target.selectionStart, to: e.target.selectionEnd }; editor.opts.onSelectionUpdate({ editor }); },
      });
    },
  },
});
mock.module("@tiptap/starter-kit", { defaultExport: { configure: () => ({}) } });
mock.module("@tiptap/extension-placeholder", { defaultExport: { configure: () => ({}) } });
mock.module("@/features/things/PdfCanvas", { namedExports: { PdfCanvas: () => null } });

// ── Data seams ──────────────────────────────────────────────────────────────
let things;
let lists;
let summaries;
let media;
let links;
let linksSelectError;
let linkUpsertError;
let linkDeleteError;
let createThing;
const toasts = [];
const linkCalls = { upsert: [], delete: [] };

mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ user: { id: "me" }, session: null }) } });
mock.module("@/features/buckets/use-bucket-items", {
  namedExports: { useAccessibleThings: () => things, useAccessibleLists: () => lists },
});
mock.module("@/features/buckets/use-bucket-note-summaries", { namedExports: { useBucketNoteSummaries: () => ({ data: summaries }) } });
mock.module("@/features/buckets/use-bucket-note-files", { namedExports: { useBucketNoteFiles: () => media } });
mock.module("@/features/things/rpc", { namedExports: { rpcCreateThing: async (input) => createThing(input) } });
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      from: (table) => {
        assert.equal(table, "bucket_note_links");
        let op = "select";
        let payload = null;
        const eqs = [];
        const node = {
          select: () => node,
          upsert: (p) => { op = "upsert"; payload = p; return node; },
          delete: () => { op = "delete"; return node; },
          eq: (c, v) => { eqs.push([c, v]); return node; },
          single: async () => {
            if (op === "upsert") {
              linkCalls.upsert.push(payload);
              return linkUpsertError ? { data: null, error: linkUpsertError } : { data: { id: `link-${payload.target_id}`, target_kind: payload.target_kind, target_id: payload.target_id, relation: "reference" }, error: null };
            }
            linkCalls.delete.push(eqs);
            return linkDeleteError ? { data: null, error: linkDeleteError } : { data: { id: "x" }, error: null };
          },
          then: (res) => res(linksSelectError ? { data: null, error: linksSelectError } : { data: links, error: null }),
        };
        return node;
      },
    },
  },
});
mock.module("sonner", {
  namedExports: { toast: Object.assign((m) => toasts.push(["info", m]), { success: (m) => toasts.push(["ok", m]), error: (m) => toasts.push(["error", m]) }) },
});
mock.module("@/components/ui/alert-dialog", {
  namedExports: {
    AlertDialog: ({ open, children }) => (open ? h(Fragment, null, children) : null),
    AlertDialogContent: ({ children }) => h("div", { role: "alertdialog" }, children),
    AlertDialogHeader: ({ children }) => h("div", null, children),
    AlertDialogFooter: ({ children }) => h("div", null, children),
    AlertDialogTitle: ({ children }) => h("h2", null, children),
    AlertDialogDescription: ({ children }) => h("p", null, children),
    AlertDialogCancel: ({ children, disabled }) => h("button", { type: "button", disabled }, children),
    AlertDialogAction: ({ children, onClick, disabled }) => h("button", { type: "button", disabled, onClick }, children),
  },
});

const { BucketNotesWorkspace } = await import("@/features/buckets/BucketNotesWorkspace");

function note(id, extra = {}) {
  return { id, title: `Note ${id}`, body: "", contentJson: null, plainText: "", pinnedAt: null, revision: 1, createdAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-05T10:00:00Z", ...extra };
}

let api;
function makeApi(initial, overrides = {}) {
  const rec = { create: 0, remove: [], pin: [], saves: [], refetch: 0 };
  let setNotes = () => {};
  let current = initial;
  const value = {
    rec,
    get notes() { return current; },
    isLoading: false,
    error: null,
    createResult: "fresh",
    createError: null,
    saveImpl: async (input) => input.revision + 1,
    bind(set) { setNotes = set; },
    push(n) { current = [...current, n]; setNotes(current); },
    ...overrides,
  };
  return value;
}

function Harness({ addThingToBucket }) {
  const [notes, setNotes] = useState(api.notes);
  api.bind((n) => setNotes(n));
  const notesApi = {
    notes,
    isLoading: api.isLoading,
    error: api.error,
    refetch: async () => { api.rec.refetch++; if (api.pendingNew) { api.push(api.pendingNew); api.pendingNew = null; } },
    create: { mutateAsync: async () => { api.rec.create++; if (api.createError) throw api.createError; api.pendingNew = note(api.createResult, { title: "" }); return api.createResult; } },
    remove: { mutateAsync: async (id) => { api.rec.remove.push(id); } },
    pin: { mutateAsync: async (input) => { api.rec.pin.push(input); } },
    saveRich: async (input) => { api.rec.saves.push(input); return api.saveImpl(input); },
  };
  return h(BucketNotesWorkspace, { context: "work", myActorId: "actor-me", notesApi, onOpenThing: () => {}, addThingToBucket });
}

const added = [];
beforeEach(() => {
  things = [{ id: "t1", title: "Book venue", assignee: { name: "Riya" } }];
  lists = [{ id: "l1", name: "Clinic rollout" }];
  summaries = {};
  media = { files: [], loading: false, storageError: null, upload: async () => {}, remove: async () => {} };
  links = [];
  linksSelectError = null;
  linkUpsertError = null;
  linkDeleteError = null;
  createThing = async () => ({ id: "new-thing" });
  toasts.length = 0;
  linkCalls.upsert.length = 0;
  linkCalls.delete.length = 0;
  added.length = 0;
  api = makeApi([]);
});
afterEach(() => cleanup());

async function mount(addThingToBucket = async (id) => { added.push(id); }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  let r;
  await act(async () => { r = render(h(QueryClientProvider, { client: qc }, h(Harness, { addThingToBucket }))); });
  return r;
}
const cards = () => screen.queryAllByRole("button", { name: /^Open note / }).map((b) => b.getAttribute("aria-label"));
const status = () => screen.getByRole("status").textContent;
async function openNote(title) {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: `Open note ${title}` })); });
}

// ── NOTE-001: the board ─────────────────────────────────────────────────────
test("NOTE-001: notes show pinned first, then most recently updated, with titles, excerpts and meta", async () => {
  api = makeApi([
    note("a", { title: "Older", updatedAt: "2026-12-01T10:00:00Z", plainText: "Kickoff agenda" }),
    note("b", { title: "", updatedAt: "2026-12-04T10:00:00Z" }),
    note("c", { title: "Pinned", updatedAt: "2026-11-01T10:00:00Z", pinnedAt: "2026-12-05T10:00:00Z" }),
  ]);
  summaries = { a: { thingCount: 2, listCount: 1, fileCount: 1 } };
  await mount();
  assert.deepEqual(cards(), ["Open note Pinned", "Open note Untitled note", "Open note Older"]);
  assert.ok(screen.getByText("Kickoff agenda"));
  assert.ok(screen.getAllByText("Start writing…").length >= 1, "an empty note shows Start writing…");
  const older = screen.getByRole("button", { name: "Open note Older" });
  assert.match(older.textContent, /2 Things/);
  assert.match(older.textContent, /1 List/);
  assert.match(older.textContent, /1 file/);
});

test("NOTE-001: Search notes filters by title or text and says No matching notes.", async () => {
  api = makeApi([note("a", { title: "Budget", plainText: "numbers" }), note("b", { title: "Venue", plainText: "hall booking" })]);
  await mount();
  fireEvent.change(screen.getByRole("textbox", { name: "Search notes" }), { target: { value: "hall" } });
  assert.deepEqual(cards(), ["Open note Venue"]);
  fireEvent.change(screen.getByRole("textbox", { name: "Search notes" }), { target: { value: "zzz" } });
  assert.ok(screen.getByText("No matching notes."));
});

test("NOTE-001: a Bucket with no notes says Capture your first note.; while loading it says Loading notes…", async () => {
  await mount();
  assert.ok(screen.getByText("Capture your first note."));
  cleanup();
  api = makeApi([], { isLoading: true });
  await mount();
  assert.ok(screen.getByText("Loading notes…"));
  assert.equal(screen.queryByText("Capture your first note."), null);
});

test("NOTE-007: Pin note and Unpin note toggle pinned_at", async () => {
  api = makeApi([note("a", { title: "A" }), note("b", { title: "B", pinnedAt: "2026-12-05T10:00:00Z" })]);
  await mount();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Pin note" })); });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Unpin note" })); });
  assert.deepEqual(api.rec.pin, [{ id: "a", pinned: true }, { id: "b", pinned: false }]);
});

// ── NOTE-002: create ────────────────────────────────────────────────────────
test("NOTE-002: New note creates a note and opens the editor on it", async () => {
  await mount();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /New note/ })); });
  assert.equal(api.rec.create, 1);
  await waitFor(() => assert.ok(screen.getByRole("textbox", { name: "Note title" })));
  assert.ok(screen.getByText("Private to you"));
});

test("NOTE-002: Write a note about this Bucket… also creates and opens a note", async () => {
  await mount();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Write a note about this Bucket…/ })); });
  assert.equal(api.rec.create, 1);
  await waitFor(() => assert.ok(screen.getByRole("textbox", { name: "Note title" })));
});

test("NOTE-002: a failed create says Couldn’t create note, not the raw database text", async () => {
  api = makeApi([], { createError: Object.assign(new Error('new row violates row-level security policy for table "bucket_notes"'), { code: "42501" }) });
  await mount();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /New note/ })); });
  assert.equal(toasts.at(-1)[0], "error");
  assert.match(toasts.at(-1)[1], /Couldn’t create note/);
  assert.equal(screen.queryByRole("textbox", { name: "Note title" }), null);
});

// ── NOTE-003 / 004: autosave ────────────────────────────────────────────────
test("NOTE-003: an edit reads Unsaved changes, saves after the pause, then reads Saved", async () => {
  api = makeApi([note("a", { title: "Plan", revision: 3 })]);
  await mount();
  await openNote("Plan");
  assert.equal(status(), "Saved");
  fireEvent.change(screen.getByRole("textbox", { name: "Note title" }), { target: { value: "Plan v2" } });
  assert.equal(status(), "Unsaved changes");
  assert.equal(api.rec.saves.length, 0, "nothing is saved before the pause");
  await waitFor(() => assert.equal(api.rec.saves.length, 1), { timeout: 3000 });
  assert.equal(api.rec.saves[0].title, "Plan v2");
  assert.equal(api.rec.saves[0].revision, 3);
  await waitFor(() => assert.equal(status(), "Saved"));
});

test("NOTE-003: the body edit is saved with its plain text and the next save uses the new revision", async () => {
  api = makeApi([note("a", { title: "Plan", revision: 3 })]);
  await mount();
  await openNote("Plan");
  fireEvent.change(screen.getByRole("textbox", { name: "Note body" }), { target: { value: "First line" } });
  await waitFor(() => assert.equal(api.rec.saves.length, 1), { timeout: 3000 });
  assert.equal(api.rec.saves[0].plainText, "First line");
  await waitFor(() => assert.equal(status(), "Saved"));
  fireEvent.change(screen.getByRole("textbox", { name: "Note body" }), { target: { value: "First line, more" } });
  await waitFor(() => assert.equal(api.rec.saves.length, 2), { timeout: 3000 });
  assert.equal(api.rec.saves[1].revision, 4);
});

test("NOTE-003: a failed save reads Couldn’t save — retry, and Retry save saves", async () => {
  let fail = true;
  api = makeApi([note("a", { title: "Plan", revision: 1 })], { saveImpl: async (i) => { if (fail) throw new Error("Failed to fetch"); return i.revision + 1; } });
  await mount();
  await openNote("Plan");
  fireEvent.change(screen.getByRole("textbox", { name: "Note title" }), { target: { value: "Plan v2" } });
  await waitFor(() => assert.equal(status(), "Couldn’t save — retry"), { timeout: 3000 });
  fail = false;
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Retry save" })); });
  await waitFor(() => assert.equal(status(), "Saved"));
  assert.equal(api.rec.saves.at(-1).title, "Plan v2");
});

test("NOTE-004: a save after another device saved shows the conflict message", async () => {
  api = makeApi([note("a", { title: "Plan" })], { saveImpl: async () => { throw new Error("This note changed on another device. Copy your edits before reloading."); } });
  await mount();
  await openNote("Plan");
  fireEvent.change(screen.getByRole("textbox", { name: "Note title" }), { target: { value: "Mine" } });
  await waitFor(() => assert.deepEqual(toasts.at(-1), ["error", "This note changed on another device. Copy your edits before reloading."]), { timeout: 3000 });
  assert.equal(status(), "Couldn’t save — retry");
});

// ── NOTE-008: delete ────────────────────────────────────────────────────────
test("NOTE-008: Delete note asks first, then removes the note and returns to all notes", async () => {
  api = makeApi([note("a", { title: "Plan" })]);
  await mount();
  await openNote("Plan");
  fireEvent.click(screen.getByRole("button", { name: /Delete note/ }));
  const dialog = screen.getByRole("alertdialog");
  assert.ok(within(dialog).getByText("Delete this note?"));
  await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Delete note" })); });
  assert.deepEqual(api.rec.remove, ["a"]);
  assert.equal(screen.queryByRole("alertdialog"), null);
  assert.equal(screen.queryByRole("textbox", { name: "Note title" }), null);
});

test("NOTE-008: the delete dialog does not promise a permanent removal of the note and its attachments", async () => {
  api = makeApi([note("a", { title: "Plan" })]);
  await mount();
  await openNote("Plan");
  fireEvent.click(screen.getByRole("button", { name: /Delete note/ }));
  const text = screen.getByRole("alertdialog").textContent;
  assert.doesNotMatch(text, /permanently removes the note and its private attachments/, "the note is soft-deleted and its files are kept (B-L09)");
});

// ── NOTE-009: files ─────────────────────────────────────────────────────────
test("NOTE-009: attached files list under Files · N and Remove <name> removes one", async () => {
  const removed = [];
  media = {
    ...media,
    files: [
      { id: "f1", name: "plan.pdf", mime: "application/pdf", size: 2048, path: "me/a/f1-plan.pdf", url: "https://signed/f1", progress: 100, state: "ready" },
      { id: "f2", name: "photo.png", mime: "image/png", size: 4096, path: "me/a/f2-photo.png", url: null, progress: 40, state: "uploading" },
    ],
    remove: async (f) => { removed.push(f.id); },
  };
  api = makeApi([note("a", { title: "Plan" })]);
  await mount();
  await openNote("Plan");
  assert.ok(screen.getByText("Files · 2"));
  assert.ok(screen.getByText("40%"), "an uploading file shows its progress");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Remove plan.pdf" })); });
  assert.deepEqual(removed, ["f1"]);
});

test("NOTE-009: Attach → Choose files uploads each picked file and toasts a refused one", async () => {
  const uploaded = [];
  media = { ...media, upload: async (f) => { uploaded.push(f.name); if (f.name === "big.mov") throw new Error("big.mov exceeds the 200 MB limit."); } };
  api = makeApi([note("a", { title: "Plan" })]);
  await mount();
  await openNote("Plan");
  fireEvent.click(screen.getByRole("button", { name: /Attach/ }));
  assert.ok(screen.getByRole("button", { name: "Choose files" }));
  const input = document.querySelector("input[type=file]");
  await act(async () => { fireEvent.change(input, { target: { files: [new File(["x"], "a.pdf"), new File(["y"], "big.mov")] } }); });
  assert.deepEqual(uploaded, ["a.pdf", "big.mov"]);
  assert.deepEqual(toasts.at(-1), ["error", "big.mov exceeds the 200 MB limit."]);
});

test("NOTE-009: a missing storage bucket shows Note uploads aren’t ready yet…", async () => {
  media = { ...media, storageError: "Note uploads aren’t ready yet. The private Notes storage bucket needs to be set up." };
  api = makeApi([note("a", { title: "Plan" })]);
  await mount();
  await openNote("Plan");
  assert.ok(screen.getAllByRole("alert").some((a) => /Note uploads aren’t ready yet/.test(a.textContent)));
});

// ── NOTE-010: linked work ───────────────────────────────────────────────────
test("NOTE-010: Link work finds a Thing, links it and shows it under Linked work", async () => {
  api = makeApi([note("a", { title: "Plan" })]);
  await mount();
  await openNote("Plan");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Link work/ })); });
  fireEvent.change(screen.getByPlaceholderText("Find a Thing or List"), { target: { value: "venue" } });
  assert.equal(screen.queryByText("Clinic rollout"), null);
  await act(async () => { fireEvent.click(screen.getByText("Book venue").closest("button")); });
  assert.equal(linkCalls.upsert[0].target_kind, "thing");
  assert.equal(linkCalls.upsert[0].thing_id, "t1");
  assert.equal(linkCalls.upsert[0].note_id, "a");
  assert.ok(screen.getByText("Linked work"));
  assert.ok(screen.getByRole("button", { name: "Remove thing link: Book venue" }));
});

test("NOTE-010: a failed link says Couldn’t link this item. Try again.", async () => {
  linkUpsertError = { code: "42501", message: "permission denied" };
  api = makeApi([note("a", { title: "Plan" })]);
  await mount();
  await openNote("Plan");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Link work/ })); });
  await act(async () => { fireEvent.click(screen.getByText("Clinic rollout").closest("button")); });
  assert.ok(screen.getAllByRole("alert").some((a) => a.textContent === "Couldn’t link this item. Try again."));
});

test("NOTE-010: a failed unlink says Couldn’t remove this link. Try again. and keeps the link", async () => {
  links = [{ id: "k1", target_kind: "list", target_id: "l1", relation: "reference" }];
  linkDeleteError = { message: "boom" };
  api = makeApi([note("a", { title: "Plan" })]);
  await mount();
  await openNote("Plan");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Remove list link: Clinic rollout" })); });
  assert.deepEqual(toasts.at(-1), ["error", "Couldn’t remove this link. Try again."]);
  assert.ok(screen.getByRole("button", { name: "Remove list link: Clinic rollout" }));
});

test("NOTE-010: a missing links table says Links aren’t ready yet…", async () => {
  linksSelectError = { code: "PGRST205", message: "Could not find the table 'public.bucket_note_links' in the schema cache" };
  api = makeApi([note("a", { title: "Plan" })]);
  await mount();
  await openNote("Plan");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Link work/ })); });
  assert.ok(screen.getAllByRole("alert").some((a) => a.textContent === "Links aren’t ready yet. The private Notes data needs to be set up."));
});

// ── NOTE-011: Toss selection as Thing ───────────────────────────────────────
test("NOTE-011: Toss selection as Thing creates a Thing from the selection, adds it to the Bucket and links it", async () => {
  const created = [];
  createThing = async (input) => { created.push(input); return { id: "new-thing" }; };
  api = makeApi([note("a", { title: "Plan" })]);
  await mount();
  await openNote("Plan");
  const body = screen.getByRole("textbox", { name: "Note body" });
  const long = `Call the caterer ${"x".repeat(300)}`;
  fireEvent.change(body, { target: { value: long } });
  body.setSelectionRange(0, long.length);
  fireEvent.select(body);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Toss selection as Thing/ })); });
  assert.equal(created.length, 1);
  assert.equal(created[0].title.length, 240);
  assert.equal(created[0].context, "work");
  assert.equal(created[0].assigneeActorId, "actor-me");
  assert.deepEqual(added, ["new-thing"]);
  assert.equal(linkCalls.upsert.at(-1).thing_id, "new-thing");
  assert.ok(toasts.some((t) => t[0] === "ok" && t[1] === "Thing created and linked to this note."));
});

// ── NOTE-018 / 019 ──────────────────────────────────────────────────────────
test("NOTE-018: a failed notes read shows Couldn’t load notes. with Retry", async () => {
  api = makeApi([], { error: new Error("boom") });
  await mount();
  const alert = screen.getByRole("alert");
  assert.match(alert.textContent, /Couldn’t load notes\./);
  await act(async () => { fireEvent.click(within(alert).getByRole("button", { name: "Retry" })); });
  assert.equal(api.rec.refetch, 1);
});

test("NOTE-018: a failed notes read is not presented as an empty Bucket", async () => {
  api = makeApi([], { error: new Error("boom") });
  await mount();
  assert.equal(screen.queryByText("Capture your first note."), null);
});

test("NOTE-019: the editor exposes a status region, Note title, and named card, file and link controls", async () => {
  links = [{ id: "k1", target_kind: "thing", target_id: "t1", relation: "reference" }];
  media = { ...media, files: [{ id: "f1", name: "plan.pdf", mime: "application/pdf", size: 10, path: "p", url: null, progress: 100, state: "ready" }] };
  api = makeApi([note("a", { title: "Plan" })]);
  await mount();
  assert.ok(screen.getByRole("button", { name: "Open note Plan" }));
  await openNote("Plan");
  assert.ok(screen.getByRole("status"));
  assert.ok(screen.getByRole("textbox", { name: "Note title" }));
  assert.ok(screen.getByRole("button", { name: "Remove plan.pdf" }));
  await waitFor(() => assert.ok(screen.getByRole("button", { name: "Remove thing link: Book venue" })));
});
