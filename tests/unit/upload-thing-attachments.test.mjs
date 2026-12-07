import assert from "node:assert/strict";
import { test, mock, beforeEach } from "node:test";

/**
 * Catalogue 06, `thing-attachments`: the web saga `uploadThingAttachment` (staging upload →
 * reserve_thing_attachment → /api/things/complete-attachment → signed URL) against fakes.
 * The server limits it must agree with are in tests/unit/backend/upload-thing-attachments-sql.test.mjs.
 */
const MiB = 1024 * 1024;
const objects = new Set();
const calls = [];
let reserveError = null;
let completeStatus = 200;

const rpcResult = (fn, params) => {
  calls.push({ op: "rpc", fn, params });
  if (fn === "reserve_thing_attachment") {
    if (reserveError) return { data: null, error: reserveError };
    return { data: { id: "att-1", storage_key: `things/T1/att-1/${params.p_staging_key.split("/").pop()}` }, error: null };
  }
  return { data: true, error: null };
};
mock.module("@/integrations/supabase/client", {
  namedExports: { supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } }, error: null }) },
    storage: {
      from: (bucket) => ({
        upload: async (path, file, opts) => { calls.push({ op: "upload", bucket, path, opts, size: file.size }); objects.add(path); return { data: { path }, error: null }; },
        remove: async (paths) => { calls.push({ op: "remove", bucket, paths }); for (const p of paths) objects.delete(p); return { data: [], error: null }; },
        createSignedUrl: async (path, ttl) => ({ data: { signedUrl: `https://signed.example/${path}?ttl=${ttl}` }, error: null }),
        createSignedUrls: async () => ({ data: [], error: null }),
      }),
    },
    rpc: (fn, params) => {
      const result = rpcResult(fn, params);
      const b = { abortSignal: () => b, then: (resolve, reject) => Promise.resolve(result).then(resolve, reject) };
      return b;
    },
  } },
});
mock.module("@/lib/authed-fetch", {
  namedExports: {
    authedFetch: async (url, init) => {
      calls.push({ op: "fetch", url, body: JSON.parse(init.body) });
      if (completeStatus === 200) {
        const body = JSON.parse(init.body);
        objects.delete(body.stagingKey);
        objects.add(body.storageKey);
      }
      return new Response(JSON.stringify(completeStatus === 200 ? { ok: true } : { error: "Failed to move attachment into place." }), { status: completeStatus });
    },
  },
});

const { uploadThingAttachment } = await import("../../src/features/things/attachments.ts");

beforeEach(() => { objects.clear(); calls.length = 0; reserveError = null; completeStatus = 200; });
const fakeFile = (name, size, type = "application/pdf") => ({ name, size, type });
const ops = () => calls.map((c) => c.op === "rpc" ? `rpc:${c.fn}` : c.op);

test("UPL-THING-001: the saga uploads to staging/<uid>/<clientId>/<name>, reserves, completes, then signs for 1 hour", async () => {
  const file = await uploadThingAttachment("T1", fakeFile("report.pdf", 1000));
  assert.deepEqual(ops(), ["upload", "rpc:reserve_thing_attachment", "fetch"]);
  const up = calls[0];
  assert.equal(up.bucket, "thing-attachments");
  assert.match(up.path, /^staging\/u1\/[0-9a-f-]{36}\/report\.pdf$/);
  assert.equal(up.opts.contentType, "application/pdf");
  const reserve = calls[1].params;
  assert.equal(reserve.p_thing_id, "T1");
  assert.equal(reserve.p_staging_key, up.path);
  assert.equal(up.path.split("/")[2], reserve.p_client_id);
  assert.deepEqual(calls[2].body, { attachmentId: "att-1", stagingKey: up.path, storageKey: "things/T1/att-1/report.pdf" });
  assert.equal(file.url, "https://signed.example/things/T1/att-1/report.pdf?ttl=3600");
  assert.equal(file.storageKey, "things/T1/att-1/report.pdf");
});

test("UPL-THING-002: exactly 20 MiB (the server limit) is uploaded", async () => {
  await uploadThingAttachment("T1", fakeFile("twenty.pdf", 20 * MiB));
  assert.equal(calls.filter((c) => c.op === "upload").length, 1);
});

test("UPL-THING-002: 20 MiB + 1 byte is refused before any upload, because the server refuses it after a full upload", async () => {
  await assert.rejects(uploadThingAttachment("T1", fakeFile("thirty.pdf", 20 * MiB + 1)), /20 MB/);
  assert.equal(calls.length, 0, "the web cap is 50 MB, so a 20–50 MB file is uploaded and then refused by reserve");
});

test("UPL-THING-002: a file over 50 MB is refused before any upload with '<name> is larger than …'", async () => {
  await assert.rejects(uploadThingAttachment("T1", fakeFile("huge.mov", 50 * MiB + 1)), /huge\.mov is larger than/);
  assert.equal(calls.length, 0);
});

test("UPL-THING-004: an empty (0-byte) file is refused before upload", async () => {
  await assert.rejects(uploadThingAttachment("T1", fakeFile("empty.txt", 0, "text/plain")), /empty/i);
  assert.equal(calls.length, 0);
});

test("UPL-THING-006: unicode, ../ and very long names give a safe staging segment of at most 80 characters", async () => {
  for (const name of ["../../staging/u2/x/evil.pdf", "बिल 2026.pdf", `${"q".repeat(200)}.pdf`]) {
    calls.length = 0;
    await uploadThingAttachment("T1", fakeFile(name, 10));
    const parts = calls[0].path.split("/");
    assert.equal(parts.length, 4, name);
    assert.match(parts[3], /^[A-Za-z0-9_.-]+$/);
    assert.ok(parts[3].length <= 80);
    assert.equal(calls[1].params.p_file_name, name, "the original name is reserved as the display name");
  }
});

test("UPL-THING-016: the same file name twice uses two client ids and two staging keys", async () => {
  await uploadThingAttachment("T1", fakeFile("same.pdf", 10));
  await uploadThingAttachment("T1", fakeFile("same.pdf", 10));
  const keys = calls.filter((c) => c.op === "upload").map((c) => c.path);
  assert.notEqual(keys[0], keys[1]);
});

test("UPL-THING-008: when reserve fails, the staging object is deleted", async () => {
  reserveError = Object.assign(new Error("attachment limit"), { code: "P0001" });
  await assert.rejects(uploadThingAttachment("T1", fakeFile("sixth.pdf", 10)), /attachment limit/);
  assert.deepEqual([...objects], [], "the staging object is left behind (no sweep exists)");
});

test("UPL-THING-008: when completion fails, the reservation is abandoned and the staging object deleted", async () => {
  completeStatus = 500;
  await assert.rejects(uploadThingAttachment("T1", fakeFile("a.pdf", 10)), /Failed to move attachment into place\./);
  assert.ok(ops().includes("rpc:abandon_pending_attachment"), "web never calls abandon_pending_attachment");
  assert.deepEqual([...objects], [], "the staging object is left behind");
});
