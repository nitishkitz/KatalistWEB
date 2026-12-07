import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, Fragment, useRef, useState } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 07 XC-SESS-002 (web part): the session expired while a Bucket note is being edited.
 * When the note autosaves, the text is kept, the person is asked to sign in again, and once they
 * have, the save completes. Real BucketNotesWorkspace / NoteEditor; TipTap, notesApi, files and
 * links are the same stand-ins as tests/unit/bucket-notes-workspace-catalogue.test.mjs. The
 * expired session is the error supabase-js raises for an expired token (PGRST301, HTTP 401).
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

const expired = () => Object.assign(new Error("JWT expired"), { code: "PGRST301", details: null, hint: null, status: 401 });

test("XC-SESS-002: an autosave with an expired session keeps the note text and asks to sign in again; after sign-in the save completes", async () => {
  let signedIn = false;
  api = makeApi([note("a", { title: "Plan", revision: 2 })], {
    saveImpl: async (input) => { if (!signedIn) throw expired(); return input.revision + 1; },
  });
  await mount();
  await openNote("Plan");
  fireEvent.change(screen.getByRole("textbox", { name: "Note title" }), { target: { value: "Plan for the audit" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Note body" }), { target: { value: "Bring the signed forms" } });
  await waitFor(() => assert.equal(api.rec.saves.length >= 1, true), { timeout: 3000 });
  await waitFor(() => assert.equal(status(), "Couldn’t save — retry"), { timeout: 3000 });

  // The text is kept locally.
  assert.equal(screen.getByRole("textbox", { name: "Note title" }).value, "Plan for the audit");
  assert.equal(screen.getByRole("textbox", { name: "Note body" }).value, "Bring the signed forms");

  // The person is asked to sign in again (a toast or an inline message), never shown the raw token error.
  const shown = [...toasts.map(([, m]) => String(m)), ...screen.queryAllByRole("alert").map((el) => el.textContent), status()];
  assert.ok(shown.some((m) => /sign in/i.test(m)), `expected a sign-in prompt, saw: ${JSON.stringify(shown)}`);
  assert.ok(!shown.some((m) => /jwt/i.test(m)), "the raw token error is never shown");

  // After signing in again, the save completes with the kept text.
  signedIn = true;
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Retry save" })); });
  await waitFor(() => assert.equal(status(), "Saved"), { timeout: 3000 });
  assert.equal(api.rec.saves.at(-1).title, "Plan for the audit");
  assert.equal(api.rec.saves.at(-1).plainText, "Bring the signed forms");
});
