import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h } from "react";
import { renderHook, cleanup, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 06, `hub-files`: the real `useHubFiles(listId, parentId)` upload and remove against a
 * fake Supabase (storage objects and `hub_files` rows kept in memory). The 50 MB check lives in
 * HubFilesPanel (catalogue 04 HUB-025) and is not repeated here.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const objects = new Set();
const rows = [];
const calls = [];
let insertError = null;
let removeError = null;

function tableBuilder(table) {
  const state = { table };
  const b = {
    select: () => b, eq: () => b, is: () => b, ilike: () => b, limit: () => b, order: () => b, abortSignal: () => b,
    insert: (values) => { state.insert = values; return b; },
    update: (values) => { state.update = values; return b; },
    then: (resolve) => {
      if (state.insert) {
        calls.push({ op: "insert", table, values: state.insert });
        if (insertError) return resolve({ data: null, error: insertError });
        rows.push(state.insert);
        return resolve({ data: null, error: null });
      }
      if (state.update) { calls.push({ op: "update", table, values: state.update }); return resolve({ data: null, error: null }); }
      return resolve({ data: [], error: null });
    },
  };
  return b;
}
mock.module("@/integrations/supabase/client", {
  namedExports: { supabase: {
    storage: {
      from: (bucket) => ({
        upload: async (path, file, opts) => {
          calls.push({ op: "upload", bucket, path, opts });
          objects.add(`${bucket}/${path}`);
          return { data: { path }, error: null };
        },
        remove: async (paths) => {
          calls.push({ op: "remove", bucket, paths });
          if (removeError) return { data: null, error: removeError };
          for (const p of paths) objects.delete(`${bucket}/${p}`);
          return { data: [], error: null };
        },
        createSignedUrl: async (path, ttl) => ({ data: { signedUrl: `https://signed.example/${path}?ttl=${ttl}` }, error: null }),
      }),
    },
    from: (table) => tableBuilder(table),
  } },
});
mock.module("@/hooks/useSession", {
  namedExports: { useSession: () => ({ user: { id: "me" } }), DEMO_PERSONAS: [], getStoredDemoSession: () => null },
});
mock.module("@/features/people/directory", {
  namedExports: { getProfileIdentities: async () => [{ id: "me", display_name: "Me" }] },
});

const { useHubFiles, getHubFileUrl } = await import("@/features/hub/use-hub-files");

let qc;
const wrapper = ({ children }) => h(QueryClientProvider, { client: qc }, children);
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: 0 } } });
  objects.clear(); rows.length = 0; calls.length = 0; insertError = null; removeError = null;
});
afterEach(() => cleanup());

const file = (name, body = "data", type = "application/pdf") => new File([body], name, { type });
async function withHook(fn, parentId = null) {
  const { result } = renderHook(() => useHubFiles("L1", parentId), { wrapper });
  await act(async () => { await fn(result.current); });
}

test("UPL-HUB-001: a file goes to hub-files/<listId>/<uuid>-<name> and a row records list, folder, name, path, type, size and uploader", async () => {
  await withHook((hub) => hub.upload.mutateAsync(file("plan.pdf", "12345")), "F1");
  const up = calls.find((c) => c.op === "upload");
  assert.equal(up.bucket, "hub-files");
  assert.match(up.path, /^L1\/[0-9a-f-]{36}-plan\.pdf$/);
  assert.deepEqual(up.opts, { contentType: "application/pdf", upsert: false });
  assert.deepEqual(rows, [{ list_id: "L1", parent_id: "F1", is_folder: false, name: "plan.pdf", storage_path: up.path, mime: "application/pdf", size: 5, created_by: "me" }]);
});

test("UPL-HUB-005: unicode, ../ and very long names give a safe key segment of at most 120 characters; the row keeps the name", async () => {
  for (const name of ["../../L2/secret.pdf", "दस्तावेज़ final.docx", `${"y".repeat(400)}.zip`]) {
    rows.length = 0; calls.length = 0;
    await withHook((hub) => hub.upload.mutateAsync(file(name)));
    const path = calls.find((c) => c.op === "upload").path;
    const parts = path.split("/");
    assert.equal(parts.length, 2, `${name}: no slash from the name`);
    const segment = parts[1].slice(37);
    assert.match(segment, /^[A-Za-z0-9_.-]+$/, name);
    assert.ok(segment.length <= 120, `${name}: ${segment.length}`);
    assert.equal(rows[0].name, name);
  }
});

test("UPL-HUB-006: the same name twice creates two objects and two rows", async () => {
  await withHook(async (hub) => { await hub.upload.mutateAsync(file("same.pdf")); await hub.upload.mutateAsync(file("same.pdf")); });
  assert.equal(objects.size, 2);
  assert.equal(rows.length, 2);
});

test("UPL-HUB-004: an empty (0-byte) file is refused before upload", async () => {
  await withHook((hub) => assert.rejects(hub.upload.mutateAsync(new File([], "empty.pdf", { type: "application/pdf" })), /empty/i));
  assert.equal(calls.filter((c) => c.op === "upload").length, 0);
});

test("UPL-HUB-007: when the row insert fails after the upload, the uploaded object is deleted", async () => {
  insertError = Object.assign(new Error("new row violates row-level security policy for table \"hub_files\""), { code: "42501" });
  await withHook((hub) => assert.rejects(hub.upload.mutateAsync(file("viewer.pdf")), /row-level security/));
  assert.deepEqual([...objects], [], "the object is orphaned in hub-files");
});

test("UPL-HUB-008: deleting a file soft-deletes the row and removes the object", async () => {
  await withHook((hub) => hub.upload.mutateAsync(file("old.pdf")));
  const path = rows[0].storage_path;
  await withHook((hub) => hub.remove.mutateAsync({ id: "row1", storagePath: path, isFolder: false }));
  const update = calls.find((c) => c.op === "update");
  assert.ok(update && typeof update.values.deleted_at === "string", "deleted_at is set");
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual([...objects], []);
});

test("UPL-HUB-008: when storage refuses the object removal (not the uploader), the leftover is reported, not silently kept", async () => {
  await withHook((hub) => hub.upload.mutateAsync(file("theirs.pdf")));
  const path = rows[0].storage_path;
  removeError = Object.assign(new Error("new row violates row-level security policy"), { statusCode: "403" });
  let outcome;
  await withHook(async (hub) => { outcome = await hub.remove.mutateAsync({ id: "row1", storagePath: path, isFolder: false }).then(() => "resolved", (e) => e); });
  assert.notEqual(outcome, "resolved", "a refused blob removal is swallowed (fire-and-forget), so the object stays with no report");
});

test("UPL-HUB-011: a stored file is opened through a 1-hour signed URL", async () => {
  const url = await getHubFileUrl("L1/x-plan.pdf");
  assert.equal(url, "https://signed.example/L1/x-plan.pdf?ttl=3600");
});
