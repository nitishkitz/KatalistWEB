// Catalogue 04 · the Hub Files tab (HubFilesPanel with the real useHubFiles
// and searchHubFiles). Supabase tables and storage are an in-memory fake, so
// nothing leaves the process. The Radix dropdown is flattened to buttons, as
// in buckets-detail-catalogue.test.mjs.
import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock } from "node:test";
import { createElement as h, act, Fragment } from "react";
import { render, cleanup, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const ME = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const LIST = "11111111-1111-4111-8111-111111111111";

// ---------------------------------------------------------------- fakes ---

const tables = { hub_files: [] };
const failing = {};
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
    if (failing[table] && st.op === "select") return { data: null, error: { message: failing[table] } };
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
const opened = [];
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
const { useHubFiles, searchHubFiles } = await import("@/features/hub/use-hub-files");

window.open = (...args) => { opened.push(args); return null; };
window.prompt = () => promptAnswer;
window.confirm = () => true;

function reset() {
  tables.hub_files = [];
  for (const k of Object.keys(failing)) delete failing[k];
  log.length = 0;
  storageCalls.length = 0;
  toasts.error.length = 0;
  toasts.success.length = 0;
  history.messages = [];
  history.error = null;
  opened.length = 0;
  promptAnswer = null;
}
const row = (over) => ({
  id: crypto.randomUUID(), list_id: LIST, parent_id: null, is_folder: false, name: "file", storage_path: null,
  mime: null, size: 10, created_by: ME, created_at: "2026-12-01T09:00:00Z", pinned_at: null, deleted_at: null, ...over,
});
const settle = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
async function waitFor(check, timeout = 2000) {
  const start = Date.now();
  for (;;) {
    let ok = false;
    try { ok = Boolean(check()); } catch { ok = false; }
    if (ok) return;
    if (Date.now() - start > timeout) throw new Error("waitFor timed out");
    await settle(20);
  }
}
async function withPanel(props, fn) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { gcTime: 0 } } });
  let ui;
  await act(async () => {
    ui = render(h(QueryClientProvider, { client: qc }, h(HubFilesPanel, { listId: LIST, conversationTitle: "Design crew", ...props })));
  });
  try { await fn({ ui, qc }); } finally { cleanup(); qc.clear(); }
}
const click = (el) => act(async () => { fireEvent.click(el); await new Promise((r) => setTimeout(r, 20)); });
const bodyRows = (ui) => [...ui.container.querySelectorAll("tbody tr")].map((tr) => tr.querySelector("td").textContent);
const fileInput = (ui) => ui.container.querySelector('input[type="file"]');
const choose = (ui, file) => act(async () => { fireEvent.change(fileInput(ui), { target: { files: [file] } }); await new Promise((r) => setTimeout(r, 30)); });

// ---------------------------------------------------------------- tests ---

test("HUB-025: a file over 50 MiB is refused before any request with 'Files must be 50 MB or smaller.'", async () => {
  reset();
  await withPanel({}, async ({ ui }) => {
    await waitFor(() => ui.queryByText("This folder is empty"));
    const big = new File(["x"], "huge.mov", { type: "video/quicktime" });
    Object.defineProperty(big, "size", { value: 50 * 1024 * 1024 + 1 });
    await choose(ui, big);
    assert.deepEqual(toasts.error, ["Files must be 50 MB or smaller."]);
    assert.equal(storageCalls.filter((c) => c.op === "upload").length, 0);
    assert.equal(log.filter((c) => c.op === "insert").length, 0);
  });
});

test("HUB-025: an upload is stored at <listId>/<uuid>-<safe name ≤120> and then recorded in hub_files with created_by", async () => {
  reset();
  await withPanel({}, async ({ ui }) => {
    await waitFor(() => ui.queryByText("This folder is empty"));
    await choose(ui, new File(["hello"], "Q3 plan (final)?.pdf", { type: "application/pdf" }));
    await waitFor(() => log.some((c) => c.op === "insert"));
    const up = storageCalls.find((c) => c.op === "upload");
    assert.equal(up.bucket, "hub-files");
    assert.match(up.key, new RegExp(`^${LIST}/[0-9a-f-]{36}-Q3_plan_final_\\.pdf$`));
    const insert = log.find((c) => c.op === "insert").values;
    assert.equal(insert.storage_path, up.key);
    assert.equal(insert.name, "Q3 plan (final)?.pdf");
    assert.equal(insert.created_by, ME);
    assert.equal(insert.is_folder, false);
    await choose(ui, new File(["x"], `${"n".repeat(200)}.txt`, { type: "text/plain" }));
    await waitFor(() => storageCalls.filter((c) => c.op === "upload").length === 2);
    const long = storageCalls.filter((c) => c.op === "upload")[1].key;
    assert.ok(long.slice(`${LIST}/`.length + 37).length <= 120, "the safe name is cut to 120 characters");
  });
});

test("HUB-026: a blank folder name is refused with 'A folder needs a name.' and nothing is inserted", async () => {
  reset();
  let api;
  function Probe() { api = useHubFiles(LIST, null); return null; }
  const qc = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 } } });
  await act(async () => { render(h(QueryClientProvider, { client: qc }, h(Probe))); });
  try {
    let error = null;
    await act(async () => { try { await api.createFolder.mutateAsync("   "); } catch (e) { error = e; } });
    assert.equal(error?.message, "A folder needs a name.");
    assert.equal(log.filter((c) => c.op === "insert").length, 0);
  } finally { cleanup(); qc.clear(); }
  await withPanel({}, async ({ ui }) => {
    await click(ui.getByRole("button", { name: /New folder/ }));
    await click(ui.getByRole("button", { name: "Create" }));
    assert.equal(log.filter((c) => c.op === "insert").length, 0, "a blank folder was created from the panel");
  });
});

test("HUB-026: breadcrumbs open a folder and navigate back to the conversation's Files root", async () => {
  reset();
  const folder = row({ is_folder: true, name: "Specs", size: null });
  tables.hub_files.push(folder, row({ name: "inside.pdf", parent_id: folder.id, storage_path: `${LIST}/x-inside.pdf` }), row({ name: "root.pdf", storage_path: `${LIST}/x-root.pdf` }));
  await withPanel({}, async ({ ui }) => {
    await waitFor(() => ui.queryByText("Specs"));
    assert.equal(Boolean(ui.queryByText("inside.pdf")), false);
    await click(ui.getByText("Specs").closest("button"));
    await waitFor(() => ui.queryByText("inside.pdf"));
    assert.equal(Boolean(ui.queryByText("root.pdf")), false);
    assert.equal(Boolean(ui.getAllByRole("button").find((b) => b.textContent === "Specs")), true, "the folder appears in the breadcrumb");
    await click(ui.getByRole("button", { name: "Design crew / Files" }));
    await waitFor(() => ui.queryByText("root.pdf"));
  });
});

test("HUB-026: Rename skips unchanged and empty names and saves a real change", async () => {
  reset();
  tables.hub_files.push(row({ name: "plan.pdf", storage_path: `${LIST}/x-plan.pdf` }));
  await withPanel({}, async ({ ui }) => {
    await waitFor(() => ui.queryByText("plan.pdf"));
    const rename = () => within(ui.getByText("plan.pdf").closest("tr")).getByRole("menuitem", { name: /Rename/ });
    for (const answer of ["plan.pdf", "", null]) {
      promptAnswer = answer;
      await click(rename());
    }
    promptAnswer = "   ";
    await click(rename());
    assert.equal(log.filter((c) => c.op === "update").length, 0, "an unchanged or empty rename reached the database");
    promptAnswer = "plan v2.pdf";
    await click(rename());
    await waitFor(() => ui.queryByText("plan v2.pdf"));
    assert.deepEqual(log.filter((c) => c.op === "update").map((c) => c.values), [{ name: "plan v2.pdf" }]);
  });
});

test("HUB-026: Pin sets pinned_at and sorts pinned first, then folders, then by name; Unpin clears it", async () => {
  reset();
  const c = row({ name: "c.pdf", storage_path: `${LIST}/x-c.pdf` });
  tables.hub_files.push(c, row({ name: "a.pdf", storage_path: `${LIST}/x-a.pdf` }), row({ name: "Zeta", is_folder: true, size: null }));
  await withPanel({}, async ({ ui }) => {
    await waitFor(() => bodyRows(ui).length === 3);
    assert.deepEqual(bodyRows(ui), ["Zeta", "a.pdf", "c.pdf"], "folders first, then by name");
    await click(within(ui.getByText("c.pdf").closest("tr")).getByRole("menuitem", { name: /Pin/ }));
    await waitFor(() => bodyRows(ui)[0] === "c.pdf");
    assert.deepEqual(bodyRows(ui), ["c.pdf", "Zeta", "a.pdf"]);
    assert.ok(tables.hub_files.find((r) => r.id === c.id).pinned_at, "pinned_at was set");
    await click(ui.getByRole("button", { name: "Unpin file" }));
    await waitFor(() => bodyRows(ui)[0] === "Zeta");
    assert.equal(tables.hub_files.find((r) => r.id === c.id).pinned_at, null);
  });
});

test("HUB-027: deleting a folder hides its children from the folder and from search (B-39)", async () => {
  reset();
  const folder = row({ is_folder: true, name: "Old specs", size: null });
  tables.hub_files.push(folder, row({ name: "child-spec.pdf", parent_id: folder.id, storage_path: `${LIST}/x-child-spec.pdf` }));
  await withPanel({}, async ({ ui, qc }) => {
    await waitFor(() => ui.queryByText("Old specs"));
    await click(within(ui.getByText("Old specs").closest("tr")).getByRole("menuitem", { name: /Delete/ }));
    await waitFor(() => !ui.queryByText("Old specs"));
    const found = await searchHubFiles(qc, LIST, "child");
    assert.deepEqual(found.map((f) => f.name), [], "a file inside the deleted folder is still found by search");
  });
});

test("HUB-028: a failed files read shows an error, not 'This folder is empty' (B-40)", async () => {
  reset();
  failing.hub_files = "permission denied for table hub_files";
  await withPanel({}, async ({ ui }) => {
    await settle(200);
    assert.equal(Boolean(ui.queryByText("This folder is empty")), false, "a load failure reads as an empty folder");
    assert.equal(Boolean(ui.queryByRole("alert")), true, "no error is shown for the failed files read");
  });
});

test("HUB-029: an image opens in the preview dialog and other files open a one-hour signed URL in a new tab", async () => {
  reset();
  tables.hub_files.push(
    row({ name: "photo.png", mime: "image/png", storage_path: `${LIST}/x-photo.png` }),
    row({ name: "brief.pdf", mime: "application/pdf", storage_path: `${LIST}/x-brief.pdf` }),
  );
  await withPanel({}, async ({ ui }) => {
    await waitFor(() => ui.queryByText("photo.png"));
    await click(ui.getByText("photo.png").closest("button"));
    await waitFor(() => document.body.querySelector('img[alt="photo.png"]'));
    assert.equal(document.body.querySelector('img[alt="photo.png"]').getAttribute("src"), `https://signed.example/${LIST}/x-photo.png`);
    assert.equal(opened.length, 0, "an image is not opened in a new tab");
    await act(async () => { fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" }); });
    await settle();
    await click(ui.getByText("brief.pdf").closest("button"));
    assert.deepEqual(opened.at(-1), [`https://signed.example/${LIST}/x-brief.pdf`, "_blank", "noopener"]);
    assert.ok(storageCalls.filter((c) => c.op === "sign").every((c) => c.ttl === 3600 && c.bucket === "hub-files"));
  });
});

test("HUB-029: 'Shared in chat' merges chat attachments without duplicates, newest first", async () => {
  reset();
  const att = (name, mime = "application/pdf") => ({ key: `k/${name}`, name, mime, size: 100, url: `https://signed.example/${name}` });
  history.messages = [
    { id: "a1", attachment: att("first.pdf"), author: "Bala", at: "2026-12-01T09:00:00Z" },
    { id: "a3", attachment: att("middle.pdf"), author: "Bala", at: "2026-12-03T09:00:00Z" },
  ];
  const chatAttachments = [
    { id: "a1", attachment: att("first.pdf"), author: "Bala", at: "2026-12-01T09:00:00Z" },
    { id: "a2", attachment: att("latest.pdf"), author: "Asha", at: "2026-12-05T09:00:00Z" },
  ];
  await withPanel({ chatAttachments }, async ({ ui }) => {
    const section = ui.getByText("Shared in chat").parentElement;
    const names = [...section.querySelectorAll("a")].map((a) => a.querySelector("span span").textContent);
    assert.deepEqual(names, ["latest.pdf", "middle.pdf", "first.pdf"]);
  });
});

test("HUB-029: a failed chat-attachment read shows 'Couldn't load chat files.'", async () => {
  reset();
  history.error = new Error("boom");
  await withPanel({}, async ({ ui }) => {
    assert.equal(ui.getByRole("alert").textContent, "Couldn't load chat files.");
  });
});
