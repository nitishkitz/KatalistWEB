import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h } from "react";
import { renderHook, cleanup, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 06, `bucket-note-files`: the real `useBucketNoteFiles(noteId, ownerId)` with a fake
 * Supabase and a fake tus client (files over 6 MiB go through the resumable endpoint).
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.__KATALIST_TEST_ENV__ = { VITE_SUPABASE_URL: "https://project.example", VITE_SUPABASE_PUBLISHABLE_KEY: "anon-key" };
const MiB = 1024 * 1024;

const objects = new Set();
const rows = [];
const calls = [];
const tusUploads = [];
let insertError = null;
let listError = null;
let tusAutoFinish = true;

class FakeTusUpload {
  constructor(file, options) { this.file = file; this.options = options; this.aborted = false; tusUploads.push(this); }
  findPreviousUploads() { return Promise.resolve([]); }
  resumeFromPreviousUpload() {}
  start() {
    this.options.onProgress?.(this.file.size / 2, this.file.size);
    if (tusAutoFinish) this.finish();
  }
  finish() {
    if (this.aborted) return;
    objects.add(`bucket-note-files/${this.options.metadata.objectName}`);
    this.options.onSuccess?.();
  }
  abort() { this.aborted = true; return Promise.resolve(); }
}
mock.module("tus-js-client", { namedExports: { Upload: FakeTusUpload }, defaultExport: { Upload: FakeTusUpload } });

function tableBuilder(table) {
  const state = {};
  const b = {
    select: () => b, eq: () => b, is: () => b, order: () => b,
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
    auth: { getSession: async () => ({ data: { session: { access_token: "jwt" } } }) },
    storage: {
      from: (bucket) => ({
        list: async (prefix) => { calls.push({ op: "list", bucket, prefix }); return { data: [], error: listError }; },
        upload: async (path, file, opts) => { calls.push({ op: "upload", bucket, path, opts, size: file.size }); objects.add(`${bucket}/${path}`); return { data: { path }, error: null }; },
        remove: async (paths) => { calls.push({ op: "remove", bucket, paths }); for (const p of paths) objects.delete(`${bucket}/${p}`); return { data: [], error: null }; },
        createSignedUrl: async (path, ttl) => ({ data: { signedUrl: `https://signed.example/${path}?ttl=${ttl}` }, error: null }),
      }),
    },
    from: (table) => tableBuilder(table),
  } },
});

const { useBucketNoteFiles } = await import("@/features/buckets/use-bucket-note-files");

let qc;
const wrapper = ({ children }) => h(QueryClientProvider, { client: qc }, children);
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: 0 } } });
  objects.clear(); rows.length = 0; calls.length = 0; tusUploads.length = 0;
  insertError = null; listError = null; tusAutoFinish = true;
});
afterEach(() => cleanup());

/** File-like object of any size without allocating it (the hook reads name, size and type). */
const fakeFile = (name, size, type = "application/pdf") => ({ name, size, type });
/** Mounts the hook and lets its first attachment read finish (it replaces the tile list). */
async function mount() {
  const { result } = renderHook(() => useBucketNoteFiles("N1", "me"), { wrapper });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return result;
}

test("UPL-NOTE-001: a small file goes to bucket-note-files/<owner>/<note>/<id>-<name> with upsert false, then a row and a 15-minute signed URL", async () => {
  const hook = await mount();
  await act(async () => { await hook.current.upload(new File(["12345"], "brief.pdf", { type: "application/pdf" })); });
  const up = calls.find((c) => c.op === "upload");
  assert.equal(up.bucket, "bucket-note-files");
  assert.match(up.path, /^me\/N1\/[0-9a-f-]{36}-brief\.pdf$/);
  assert.deepEqual(up.opts, { upsert: false, contentType: "application/pdf" });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].storage_path, up.path);
  assert.equal(rows[0].byte_size, 5);
  const tile = hook.current.files[0];
  assert.equal(tile.state, "ready");
  assert.equal(tile.url, `https://signed.example/${up.path}?ttl=900`);
});

test("UPL-NOTE-002: exactly 200 MiB is accepted; 200 MiB + 1 byte is refused with '<name> exceeds the 200 MB limit.' and no request", async () => {
  const hook = await mount();
  await act(async () => { await hook.current.upload(fakeFile("video.mp4", 200 * MiB, "video/mp4")); });
  assert.equal(tusUploads.length, 1);
  calls.length = 0;
  await act(async () => { await assert.rejects(hook.current.upload(fakeFile("huge.mp4", 200 * MiB + 1, "video/mp4")), /huge\.mp4 exceeds the 200 MB limit\./); });
  assert.equal(calls.length, 0);
  assert.equal(tusUploads.length, 1);
});

test("UPL-NOTE-003: a file over 6 MiB uses the resumable endpoint with bucket, object, type, x-upsert false and 6 MiB chunks", async () => {
  const hook = await mount();
  await act(async () => { await hook.current.upload(fakeFile("deck.pptx", 7 * MiB, "application/vnd.ms-powerpoint")); });
  assert.equal(calls.filter((c) => c.op === "upload").length, 0);
  const [t] = tusUploads;
  assert.equal(t.options.endpoint, "https://project.example/storage/v1/upload/resumable");
  assert.equal(t.options.headers["x-upsert"], "false");
  assert.equal(t.options.headers.authorization, "Bearer jwt");
  assert.equal(t.options.chunkSize, 6 * MiB);
  assert.equal(t.options.metadata.bucketName, "bucket-note-files");
  assert.match(t.options.metadata.objectName, /^me\/N1\/[0-9a-f-]{36}-deck\.pptx$/);
  assert.equal(t.options.metadata.contentType, "application/vnd.ms-powerpoint");
});

test("UPL-NOTE-003: exactly 6 MiB still uses the single upload", async () => {
  const hook = await mount();
  await act(async () => { await hook.current.upload(fakeFile("six.bin", 6 * MiB, "")); });
  assert.equal(tusUploads.length, 0);
  assert.equal(calls.filter((c) => c.op === "upload").length, 1);
  assert.equal(rows[0].mime_type, "application/octet-stream");
});

test("UPL-NOTE-003: a resumable upload reports progress on its tile", async () => {
  tusAutoFinish = false;
  const hook = await mount();
  let pending;
  await act(async () => { pending = hook.current.upload(fakeFile("big.zip", 10 * MiB, "application/zip")); await new Promise((r) => setTimeout(r, 0)); });
  await waitFor(() => assert.equal(hook.current.files[0]?.progress, 50));
  assert.equal(hook.current.files[0].state, "uploading");
  await act(async () => { tusUploads[0].finish(); await pending; });
  assert.equal(hook.current.files[0].state, "ready");
  assert.equal(hook.current.files[0].progress, 100);
});

test("UPL-NOTE-005: unicode, ../ and very long names give a safe key segment of at most 100 characters; the row keeps the name", async () => {
  const hook = await mount();
  for (const name of ["../../other/x.pdf", "नोट्स 7 दिसंबर.pdf", `${"z".repeat(300)}.txt`]) {
    await act(async () => { await hook.current.upload(fakeFile(name, 10)); });
  }
  for (const [i, c] of calls.filter((x) => x.op === "upload").entries()) {
    const parts = c.path.split("/");
    assert.equal(parts.length, 3, c.path);
    const segment = parts[2].slice(37);
    assert.match(segment, /^[A-Za-z0-9_.-]+$/);
    assert.ok(segment.length <= 100, `${segment.length}`);
    assert.equal(rows[i].file_name, ["../../other/x.pdf", "नोट्स 7 दिसंबर.pdf", `${"z".repeat(300)}.txt`][i]);
  }
});

test("UPL-NOTE-004: an empty (0-byte) file is refused before upload", async () => {
  const hook = await mount();
  await act(async () => { await assert.rejects(hook.current.upload(new File([], "empty.txt", { type: "text/plain" })), /empty/i); });
  assert.equal(calls.filter((c) => c.op === "upload").length, 0);
});

test("UPL-NOTE-007: removing a tile while it is still uploading aborts the transfer and leaves nothing behind", async () => {
  tusAutoFinish = false;
  const hook = await mount();
  let pending;
  await act(async () => { pending = hook.current.upload(fakeFile("long.mov", 30 * MiB, "video/quicktime")).catch((e) => e); await new Promise((r) => setTimeout(r, 0)); });
  await waitFor(() => assert.equal(hook.current.files[0]?.state, "uploading"));
  await act(async () => { await hook.current.remove(hook.current.files[0]); });
  assert.equal(hook.current.files.length, 0);
  await act(async () => { tusUploads[0].finish(); await pending; });
  assert.equal(tusUploads[0].aborted, true, "the tus upload is never aborted");
  assert.deepEqual([...objects], [], "the hidden upload still finishes and stores the object");
  assert.equal(rows.length, 0, "the hidden upload still writes its row");
});

test("UPL-NOTE-008: when the row insert fails after the upload, the object is deleted and the tile shows the error", async () => {
  insertError = Object.assign(new Error("new row violates row-level security policy"), { code: "42501" });
  const hook = await mount();
  await act(async () => { await assert.rejects(hook.current.upload(fakeFile("a.pdf", 10)), /row-level security/); });
  assert.equal(hook.current.files[0].state, "error");
  assert.deepEqual([...objects], [], "the uploaded object is orphaned");
});

test("UPL-NOTE-009: removing a ready file soft-deletes the row and deletes the object", async () => {
  const hook = await mount();
  await act(async () => { await hook.current.upload(fakeFile("a.pdf", 10)); });
  await act(async () => { await hook.current.remove(hook.current.files[0]); });
  assert.ok(calls.some((c) => c.op === "update" && typeof c.values.deleted_at === "string"));
  assert.deepEqual([...objects], []);
  assert.equal(hook.current.files.length, 0);
});

test("UPL-NOTE-010: a missing bucket says Note uploads aren’t ready yet… and adds no tile", async () => {
  listError = new Error("Bucket not found");
  const hook = await mount();
  await act(async () => { await assert.rejects(hook.current.upload(fakeFile("a.pdf", 10)), /Note uploads aren’t ready yet\. The private Notes storage bucket needs to be set up\./); });
  assert.equal(hook.current.files.length, 0);
  assert.match(hook.current.storageError, /aren’t ready yet/);
});
