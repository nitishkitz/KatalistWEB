// Catalogue 03 · the DM/group Files tab on web (HubFilesPanel with the real
// useHubFiles): section order, upload limit and key, New folder, Rename,
// Pin/Unpin, Move, Delete, and open-only chat attachments (DM-011). Supabase
// tables and storage are in-memory recorders; the Radix dropdown is flattened
// to buttons as in hub-files-catalogue04. Nothing leaves the process.
import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock } from "node:test";
import { createElement as h, act, Fragment } from "react";
import { render, cleanup, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const ME = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const LIST = "11111111-1111-4111-8111-111111111111";

const tables = { hub_files: [] };
const log = [];
const storageCalls = [];
function from(table) {
  const st = { table, op: "select", filters: [], values: null, limit: null };
  const match = (row) => st.filters.every(([kind, col, v]) => {
    if (kind === "eq") return row[col] === v;
    if (kind === "is") return (row[col] ?? null) === v;
    if (kind === "ilike") return new RegExp(`^${String(v).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*")}$`, "i").test(row[col] ?? "");
    return true;
  });
  const run = () => {
    const rows = (tables[table] ??= []);
    if (st.op === "insert") {
      const added = [].concat(st.values).map((v) => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), deleted_at: null, pinned_at: null, parent_id: null, storage_path: null, mime: null, size: null, ...v }));
      rows.push(...added);
      return { data: added, error: null };
    }
    if (st.op === "update") {
      for (const r of rows.filter(match)) Object.assign(r, st.values);
      return { data: null, error: null };
    }
    let out = rows.filter(match).map((r) => ({ ...r }));
    if (st.limit != null) out = out.slice(0, st.limit);
    return { data: out, error: null };
  };
  const b = {
    select: () => b,
    insert: (v) => { st.op = "insert"; st.values = v; return b; },
    update: (v) => { st.op = "update"; st.values = v; return b; },
    eq: (c, v) => { st.filters.push(["eq", c, v]); return b; },
    is: (c, v) => { st.filters.push(["is", c, v]); return b; },
    ilike: (c, v) => { st.filters.push(["ilike", c, v]); return b; },
    limit: (n) => { st.limit = n; return b; },
    abortSignal: () => b,
    then: (resolve, reject) => { log.push({ table: st.table, op: st.op, values: st.values, filters: st.filters }); return Promise.resolve(run()).then(resolve, reject); },
  };
  return b;
}
const supabase = {
  from,
  storage: {
    from: (bucket) => ({
      upload: async (key, file, opts) => { storageCalls.push({ op: "upload", bucket, key, file, opts }); return { data: { path: key }, error: null }; },
      createSignedUrl: async (path, ttl) => { storageCalls.push({ op: "sign", bucket, path, ttl }); return { data: { signedUrl: `https://signed.example/${path}` }, error: null }; },
      remove: async (paths) => { storageCalls.push({ op: "remove", bucket, paths }); return { data: null, error: null }; },
    }),
  },
};

const toasts = { error: [], success: [] };
const history = { messages: [], error: null, hasMore: false };
const confirms = [];
let confirmAnswer = true;
let promptAnswer = null;

mock.module("@/integrations/supabase/client", { namedExports: { supabase } });
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ session: { user: { id: ME } }, user: { id: ME } }) } });
mock.module("@/features/people/directory", {
  namedExports: { getProfileIdentities: async () => [{ id: ME, display_name: "Asha Me", avatar_url: null }] },
});
mock.module("@/features/lists/use-list-messages", {
  namedExports: { useListAttachmentHistory: () => ({ ...history, isLoadingMore: false, loadMore: async () => {} }) },
});
mock.module("sonner", {
  namedExports: { toast: Object.assign(() => {}, { error: (m) => toasts.error.push(m), success: (m) => toasts.success.push(m) }) },
});
mock.module("@/components/ui/dropdown-menu", {
  namedExports: {
    DropdownMenu: ({ children }) => h(Fragment, null, children),
    DropdownMenuTrigger: ({ children }) => h(Fragment, null, children),
    DropdownMenuContent: ({ children }) => h("div", { role: "menu" }, children),
    DropdownMenuItem: ({ children, onClick }) => h("button", { type: "button", role: "menuitem", onClick }, children),
  },
});

const { HubFilesPanel } = await import("@/features/hub/components/HubFilesPanel");
const { useHubFiles } = await import("@/features/hub/use-hub-files");

window.open = () => null;
window.prompt = () => promptAnswer;
window.confirm = (m) => { confirms.push(m); return confirmAnswer; };

function reset() {
  tables.hub_files = [];
  log.length = 0;
  storageCalls.length = 0;
  toasts.error.length = 0;
  toasts.success.length = 0;
  history.messages = [];
  history.error = null;
  confirms.length = 0;
  confirmAnswer = true;
  promptAnswer = null;
}
const row = (over) => ({
  id: crypto.randomUUID(), list_id: LIST, parent_id: null, is_folder: false, name: "file", storage_path: null,
  mime: null, size: 10, created_by: ME, created_at: "2026-12-01T09:00:00Z", pinned_at: null, deleted_at: null, ...over,
});
const settle = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
async function waitFor(check, timeout = 1500) {
  const start = Date.now();
  for (;;) {
    let ok = false;
    try { ok = Boolean(check()); } catch { ok = false; }
    if (ok) return true;
    if (Date.now() - start > timeout) return false;
    await settle(20);
  }
}
// gcTime 0 so no 5-minute cache timers keep the test process alive after the last test.
const newQc = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { gcTime: 0 } } });
async function withPanel(props, fn) {
  const qc = newQc();
  let ui;
  await act(async () => {
    ui = render(h(QueryClientProvider, { client: qc }, h(HubFilesPanel, { listId: LIST, conversationTitle: "Bala Raman", ...props })));
  });
  try { await fn({ ui, qc }); } finally { cleanup(); qc.clear(); }
}
const click = (el) => act(async () => { fireEvent.click(el); await new Promise((r) => setTimeout(r, 20)); });
const bodyRows = (ui) => [...ui.container.querySelectorAll("tbody tr")].map((tr) => tr.querySelector("td").textContent);
const fileInput = (ui) => ui.container.querySelector('input[type="file"]');
const choose = (ui, file) => act(async () => { fireEvent.change(fileInput(ui), { target: { files: [file] } }); await new Promise((r) => setTimeout(r, 30)); });
const sized = (name, size, type = "application/pdf") => { const f = new File(["x"], name, { type }); Object.defineProperty(f, "size", { value: size }); return f; };
const menu = (ui, name, item) => within(ui.getByText(name, { selector: "tbody span" }).closest("tr")).getByRole("menuitem", { name: item });
const att = (name, mime = "application/pdf") => ({ key: `${LIST}/${ME}/${name}`, name, mime, size: 100, url: `https://signed.example/${name}` });

test("DM-011: the Files tab shows PINNED, then SHARED IN CHAT, then the rest of the files", async () => {
  reset();
  tables.hub_files.push(
    row({ name: "pinned-brief.pdf", storage_path: `${LIST}/x-pinned-brief.pdf`, pinned_at: "2026-12-05T09:00:00Z" }),
    row({ name: "notes.pdf", storage_path: `${LIST}/x-notes.pdf` }),
  );
  const chatAttachments = [{ id: "m1", attachment: att("from-chat.pdf"), author: "Bala", at: "2026-12-04T09:00:00Z" }];
  await withPanel({ chatAttachments }, async ({ ui }) => {
    await waitFor(() => bodyRows(ui).length === 2);
    const text = ui.container.textContent;
    const pinned = text.indexOf("Pinned");
    const shared = text.indexOf("Shared in chat");
    const rest = ui.container.querySelector("table") ? text.indexOf("notes.pdf") : -1;
    assert.ok(pinned >= 0 && shared > pinned && rest > shared, `order is Pinned (${pinned}) → Shared in chat (${shared}) → the rest (${rest})`);
    assert.ok(within(ui.getByText("Pinned").parentElement).queryByText("pinned-brief.pdf"), "the pinned file is in the PINNED section");
    assert.ok(within(ui.getByText("Shared in chat").parentElement).queryByText("from-chat.pdf"), "the chat attachment is in SHARED IN CHAT");
  });
});

test("DM-011: Upload accepts a file of exactly 50 MB, stores it at hub-files/<listId>/<uuid>-<name>, and refuses a larger one before any request", async () => {
  reset();
  await withPanel({}, async ({ ui }) => {
    await waitFor(() => ui.queryByText("This folder is empty"));
    await choose(ui, sized("over.mov", 50 * 1024 * 1024 + 1, "video/quicktime"));
    assert.equal(toasts.error.length, 1);
    assert.match(toasts.error[0], /50 MB/, "the refusal names the 50 MB limit");
    assert.equal(storageCalls.filter((c) => c.op === "upload").length, 0, "an over-limit file reached storage");
    await choose(ui, sized("exact.pdf", 50 * 1024 * 1024));
    await waitFor(() => log.some((c) => c.op === "insert"));
    const up = storageCalls.find((c) => c.op === "upload");
    assert.ok(up, "a 50 MB file is refused");
    assert.equal(up.bucket, "hub-files");
    assert.match(up.key, new RegExp(`^${LIST}/[0-9a-f-]{36}-exact\\.pdf$`));
    assert.ok(await waitFor(() => bodyRows(ui).includes("exact.pdf")), "the uploaded file is listed");
  });
});

test("DM-011: New folder with a blank name says 'A folder needs a name.' and creates nothing; a real name creates the folder", async () => {
  reset();
  await withPanel({}, async ({ ui }) => {
    await waitFor(() => ui.queryByText("This folder is empty"));
    await click(ui.getByRole("button", { name: /New folder/ }));
    await act(async () => { fireEvent.change(ui.getByPlaceholderText("Folder name"), { target: { value: "   " } }); });
    await click(ui.getByRole("button", { name: "Create" }));
    assert.equal(log.filter((c) => c.op === "insert").length, 0);
    const blankMessage = toasts.error.includes("A folder needs a name.") || /A folder needs a name\./.test(ui.container.textContent);
    await act(async () => { fireEvent.change(ui.getByPlaceholderText("Folder name"), { target: { value: "  Specs " } }); });
    await click(ui.getByRole("button", { name: "Create" }));
    assert.ok(await waitFor(() => bodyRows(ui).includes("Specs")), "the folder is listed");
    assert.deepEqual(log.filter((c) => c.op === "insert").map((c) => ({ name: c.values.name, is_folder: c.values.is_folder, list_id: c.values.list_id })), [{ name: "Specs", is_folder: true, list_id: LIST }]);
    assert.ok(blankMessage, "a blank folder name is ignored silently instead of saying 'A folder needs a name.'");
  });
});

test("DM-011: Rename, Pin and Unpin update the row and the list", async () => {
  reset();
  const file = row({ name: "plan.pdf", storage_path: `${LIST}/x-plan.pdf` });
  tables.hub_files.push(file, row({ name: "agenda.pdf", storage_path: `${LIST}/x-agenda.pdf` }));
  await withPanel({}, async ({ ui }) => {
    await waitFor(() => bodyRows(ui).length === 2);
    promptAnswer = "plan v2.pdf";
    await click(menu(ui, "plan.pdf", /Rename/));
    assert.ok(await waitFor(() => bodyRows(ui).includes("plan v2.pdf")));
    assert.equal(tables.hub_files.find((r) => r.id === file.id).name, "plan v2.pdf");
    await click(menu(ui, "plan v2.pdf", /Pin/));
    assert.ok(await waitFor(() => bodyRows(ui)[0] === "plan v2.pdf"), "a pinned file sorts first");
    assert.ok(tables.hub_files.find((r) => r.id === file.id).pinned_at);
    assert.ok(within(ui.getByText("Pinned").parentElement).queryByText("plan v2.pdf"));
    await click(menu(ui, "plan v2.pdf", /Unpin/));
    assert.ok(await waitFor(() => !ui.queryByText("Pinned")), "the PINNED section goes away");
    assert.equal(tables.hub_files.find((r) => r.id === file.id).pinned_at, null);
  });
});

test("DM-011: Delete asks first; cancelling keeps the file; confirming soft-deletes the row and removes the stored object", async () => {
  reset();
  const file = row({ name: "old.pdf", storage_path: `${LIST}/x-old.pdf` });
  tables.hub_files.push(file);
  await withPanel({}, async ({ ui }) => {
    await waitFor(() => bodyRows(ui).includes("old.pdf"));
    confirmAnswer = false;
    await click(menu(ui, "old.pdf", /Delete/));
    assert.equal(confirms.length, 1);
    assert.match(confirms[0], /^Delete "old\.pdf"\?/);
    assert.equal(tables.hub_files[0].deleted_at, null, "a cancelled delete changed the row");
    assert.equal(storageCalls.filter((c) => c.op === "remove").length, 0);
    confirmAnswer = true;
    await click(menu(ui, "old.pdf", /Delete/));
    assert.ok(await waitFor(() => !bodyRows(ui).includes("old.pdf")), "the file leaves the list");
    assert.ok(tables.hub_files[0].deleted_at, "the row is soft-deleted (deleted_at set), not hard-deleted");
    assert.equal(tables.hub_files.length, 1);
    assert.deepEqual(storageCalls.filter((c) => c.op === "remove").map((c) => [c.bucket, c.paths]), [["hub-files", [`${LIST}/x-old.pdf`]]]);
  });
});

test("DM-011: chat attachments are open-only: a link to the file with no rename, pin, move or delete actions", async () => {
  reset();
  const chatAttachments = [{ id: "m1", attachment: att("from-chat.pdf"), author: "Bala", at: "2026-12-04T09:00:00Z" }];
  await withPanel({ chatAttachments }, async ({ ui }) => {
    const section = ui.getByText("Shared in chat").parentElement;
    const link = within(section).getByText("from-chat.pdf").closest("a");
    assert.equal(link.getAttribute("href"), "https://signed.example/from-chat.pdf");
    assert.equal(within(section).queryAllByRole("menuitem").length, 0, "chat attachments offer file actions");
    assert.equal(within(section).queryByRole("button", { name: "File actions" }), null);
  });
});

test("DM-011: Move (useHubFiles.move) re-parents the file into the chosen folder and back to the root", async () => {
  reset();
  const folder = row({ is_folder: true, name: "Specs", size: null });
  const file = row({ name: "spec.pdf", storage_path: `${LIST}/x-spec.pdf` });
  tables.hub_files.push(folder, file);
  let api;
  function Probe() { api = useHubFiles(LIST, null); return null; }
  const qc = newQc();
  await act(async () => { render(h(QueryClientProvider, { client: qc }, h(Probe))); });
  try {
    await act(async () => { await api.move.mutateAsync({ id: file.id, targetParentId: folder.id }); });
    assert.equal(tables.hub_files.find((r) => r.id === file.id).parent_id, folder.id);
    await act(async () => { await api.move.mutateAsync({ id: file.id, targetParentId: null }); });
    assert.equal(tables.hub_files.find((r) => r.id === file.id).parent_id, null);
  } finally { cleanup(); qc.clear(); }
});
