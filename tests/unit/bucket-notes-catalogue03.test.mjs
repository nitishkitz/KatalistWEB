import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, Fragment } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 03 §7 NOTE-006 (web side): a note formatted on web keeps its
 * TipTap structure (headings, lists, marks) on the web read and write path.
 * Unlike bucket-notes-workspace-catalogue.test.mjs this uses the REAL TipTap
 * editor and the REAL useBucketNotes hook against a scripted Supabase client,
 * so the stored `content_json` is what is asserted.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// ProseMirror measures layout; jsdom has none.
const zeroRect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() {} });
window.Range.prototype.getBoundingClientRect = zeroRect;
window.Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} });
window.Element.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} });
document.elementFromPoint = () => null;
globalThis.getSelection = window.getSelection.bind(window);
globalThis.Node = window.Node;
globalThis.Element = window.Element;
globalThis.HTMLElement = window.HTMLElement;
globalThis.DOMParser = window.DOMParser;
globalThis.Range = window.Range;
globalThis.Text = window.Text;
globalThis.ClipboardEvent ??= window.Event;
globalThis.DragEvent ??= window.Event;

const ME = "11111111-1111-4111-8111-111111111111";
const BUCKET = "44444444-4444-4444-8444-444444444444";
const NOTE = "55555555-5555-4555-8555-555555555555";

const RICH = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Goals" }] },
    { type: "bulletList", content: [
      { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Ship it" }] }] },
      { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Tell the team" }] }] },
    ] },
    { type: "orderedList", attrs: { start: 1 }, content: [
      { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Step one" }] }] },
    ] },
    { type: "paragraph", content: [{ type: "text", text: "Important", marks: [{ type: "bold" }] }] },
  ],
};

const db = {};
const toasts = [];
function resetDb() {
  db.rows = [{
    id: NOTE, title: "Plan", body: "Goals\nShip it\nTell the team\nStep one\nImportant", content_json: structuredClone(RICH),
    plain_text: "Goals\nShip it\nTell the team\nStep one\nImportant", pinned_at: null, revision: 3,
    created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-05T10:00:00Z",
  }];
  db.updates = [];
}

function builder(table) {
  const st = { table, op: "select", payload: null, filters: [] };
  const run = async () => {
    if (table === "bucket_notes" && st.op === "update") {
      db.updates.push({ payload: st.payload, filters: st.filters });
      return { data: { revision: st.payload.revision ?? 0 }, error: null };
    }
    if (table === "bucket_notes") return { data: db.rows, error: null };
    return { data: [], error: null };
  };
  const node = new Proxy({}, {
    get(_t, prop) {
      if (prop === "then") return (resolve, reject) => run().then(resolve, reject);
      if (prop === "update") return (payload) => { st.op = "update"; st.payload = payload; return node; };
      if (prop === "eq") return (col, value) => { st.filters.push([col, value]); return node; };
      if (prop === "maybeSingle" || prop === "single") return () => run();
      return () => node;
    },
  });
  return node;
}

mock.module("@/integrations/supabase/client", { namedExports: { supabase: { from: (table) => builder(table) } } });
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ user: { id: ME }, session: null }) } });
mock.module("@/features/buckets/use-bucket-items", { namedExports: { useAccessibleThings: () => [], useAccessibleLists: () => [] } });
mock.module("@/features/buckets/use-bucket-note-summaries", { namedExports: { useBucketNoteSummaries: () => ({ data: {} }) } });
mock.module("@/features/buckets/use-bucket-note-files", {
  namedExports: { useBucketNoteFiles: () => ({ files: [], loading: false, storageError: null, upload: async () => {}, remove: async () => {} }) },
});
mock.module("@/features/things/rpc", { namedExports: { rpcCreateThing: async () => ({ id: "t" }) } });
mock.module("@/features/things/PdfCanvas", { namedExports: { PdfCanvas: () => null } });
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
    AlertDialogCancel: ({ children }) => h("button", { type: "button" }, children),
    AlertDialogAction: ({ children, onClick }) => h("button", { type: "button", onClick }, children),
  },
});

const { useBucketNotes } = await import("@/features/buckets/use-bucket-notes");
const { BucketNotesWorkspace } = await import("@/features/buckets/BucketNotesWorkspace");

function Harness() {
  const notesApi = useBucketNotes(BUCKET);
  return h(BucketNotesWorkspace, { context: "work", myActorId: "actor-me", notesApi, onOpenThing: () => {}, addThingToBucket: async () => {} });
}

beforeEach(() => {
  resetDb();
  toasts.length = 0;
});
afterEach(() => cleanup());

async function mountAndOpen(expectText = "Goals") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: 0 } } });
  await act(async () => { render(h(QueryClientProvider, { client: qc }, h(Harness))); });
  const open = await waitFor(() => screen.getByRole("button", { name: "Open note Plan" }));
  await act(async () => { fireEvent.click(open); });
  return waitFor(() => {
    const prose = document.querySelector(".ProseMirror");
    assert.ok(prose, "the TipTap editor is mounted");
    assert.ok(prose.textContent.includes(expectText), "the editor has the note content");
    return prose;
  }, { timeout: 3000 });
}

/** The node and mark types of a TipTap document, in document order. */
function shape(doc) {
  const out = [];
  const walk = (node) => {
    out.push(node.type);
    for (const mark of node.marks ?? []) out.push(`mark:${mark.type}`);
    for (const child of node.content ?? []) walk(child);
  };
  walk(doc);
  return out;
}

test("NOTE-006: a note formatted on web opens with its heading, lists and bold text, not flattened to plain paragraphs", async () => {
  const prose = await mountAndOpen();
  assert.equal(prose.querySelector("h2")?.textContent, "Goals");
  assert.deepEqual([...prose.querySelectorAll("ul > li")].map((li) => li.textContent), ["Ship it", "Tell the team"]);
  assert.deepEqual([...prose.querySelectorAll("ol > li")].map((li) => li.textContent), ["Step one"]);
  assert.equal(prose.querySelector("strong")?.textContent, "Important");
});

test("NOTE-006: saving a web-formatted note writes its headings, lists and marks back to content_json", async () => {
  await mountAndOpen();
  await act(async () => { fireEvent.change(screen.getByRole("textbox", { name: "Note title" }), { target: { value: "Plan v2" } }); });
  await waitFor(() => assert.equal(db.updates.length, 1), { timeout: 3000 });
  const { payload, filters } = db.updates[0];
  assert.equal(payload.title, "Plan v2");
  assert.deepEqual(shape(payload.content_json), shape(RICH), "the formatting survives the save");
  assert.deepEqual(payload.content_json.content[0], RICH.content[0], "the heading level is kept");
  assert.match(payload.plain_text, /Goals/);
  assert.match(payload.plain_text, /Ship it/);
  assert.equal(payload.body, payload.plain_text, "body mirrors the plain text for older readers");
  assert.equal(payload.revision, 4);
  assert.deepEqual(filters, [["id", NOTE], ["revision", 3]], "the save only lands on the revision it was edited from");
});

test("NOTE-006: a note with no content_json (written as plain text) opens as plain paragraphs of its body", async () => {
  db.rows[0] = { ...db.rows[0], content_json: null, body: "Just text", plain_text: "Just text" };
  const prose = await mountAndOpen("Just text");
  assert.equal(prose.querySelector("h2"), null);
  assert.equal(prose.querySelector("ul"), null);
  assert.match(prose.textContent, /Just text/);
});
