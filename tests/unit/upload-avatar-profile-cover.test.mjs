import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h } from "react";
import { renderHook, cleanup, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 06, `avatars` (useUploadAvatar) and `profile-covers` (useUploadCover, useRemoveCover).
 * Supabase Storage is an in-memory fake that keeps the set of stored object paths per bucket, so a
 * test can check what is left in storage afterwards (orphans), not only which calls were made.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const objects = new Map(); // bucket -> Set(path)
const calls = [];
let uploadError = null;
let updateError = null;
let sessionUser = { id: "u1", app_metadata: {} };
const stored = (bucket) => [...(objects.get(bucket) ?? [])].sort();

mock.module("@/integrations/supabase/client", {
  namedExports: { supabase: {
    storage: {
      from: (bucket) => ({
        upload: async (path, file, opts) => {
          calls.push({ op: "upload", bucket, path, file, opts });
          if (uploadError) return { error: uploadError };
          if (!objects.has(bucket)) objects.set(bucket, new Set());
          objects.get(bucket).add(path);
          return { data: { path }, error: null };
        },
        remove: async (paths) => {
          calls.push({ op: "remove", bucket, paths });
          for (const p of paths) objects.get(bucket)?.delete(p);
          return { data: paths.map((name) => ({ name })), error: null };
        },
        list: async (prefix) => {
          calls.push({ op: "list", bucket, prefix });
          const names = stored(bucket).filter((p) => p.startsWith(`${prefix}/`)).map((p) => ({ name: p.slice(prefix.length + 1) }));
          return { data: names, error: null };
        },
        getPublicUrl: (path) => ({ data: { publicUrl: `https://cdn.example/${bucket}/${path}` } }),
      }),
    },
    from: (table) => {
      const call = { op: "table", table };
      const b = {
        select: () => b,
        update: (values) => { call.values = values; return b; },
        eq: (k, v) => { call.eq = [k, v]; if (call.values) calls.push(call); return b; },
        maybeSingle: () => b,
        then: (resolve) => resolve({ data: null, error: call.values ? updateError : null }),
      };
      return b;
    },
  } },
});
mock.module("@/hooks/useSession", {
  namedExports: { useSession: () => ({ user: sessionUser }), DEMO_PERSONAS: [], getStoredDemoSession: () => null },
});

const { useUploadAvatar } = await import("@/features/me/use-profile");
const { useUploadCover, useRemoveCover, coverFileProblem } = await import("@/features/me/use-profile-cover");

let qc;
const wrapper = ({ children }) => h(QueryClientProvider, { client: qc }, children);
const uploads = () => calls.filter((c) => c.op === "upload");
const updates = () => calls.filter((c) => c.op === "table");
const png = (name = "me.png", body = "\x89PNG\r\n\x1a\nxxxx") => new File([body], name, { type: "image/png" });
const jpg = (name = "me.jpg") => new File(["\xff\xd8\xffxxxx"], name, { type: "image/jpeg" });

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: 0 } } });
  objects.clear(); calls.length = 0; uploadError = null; updateError = null;
  sessionUser = { id: "u1", app_metadata: {} };
});
afterEach(() => cleanup());

async function run(hook, arg) {
  const { result } = renderHook(() => hook(), { wrapper });
  let out;
  await act(async () => { out = await result.current.mutateAsync(arg); });
  return out;
}
async function refused(hook, arg, pattern) {
  const { result } = renderHook(() => hook(), { wrapper });
  await act(async () => { await assert.rejects(result.current.mutateAsync(arg), pattern); });
}

// ---------------------------------------------------------------- avatars

test("UPL-AVA-001: a PNG goes to avatars/<uid>/avatar.png with upsert and its type; avatar_url is the public URL with ?v=", async () => {
  const url = await run(useUploadAvatar, png());
  assert.deepEqual(uploads().map((u) => [u.bucket, u.path, u.opts.upsert, u.opts.contentType]), [["avatars", "u1/avatar.png", true, "image/png"]]);
  assert.match(url, /^https:\/\/cdn\.example\/avatars\/u1\/avatar\.png\?v=\d+$/);
  assert.deepEqual(updates().map((u) => [u.table, u.values, u.eq]), [["profiles", { avatar_url: url }, ["id", "u1"]]]);
});

test("UPL-AVA-001: JPEG and WebP use avatar.jpg and avatar.webp", async () => {
  await run(useUploadAvatar, jpg());
  await run(useUploadAvatar, new File(["RIFF0000WEBPxxxx"], "me.webp", { type: "image/webp" }));
  assert.deepEqual(uploads().map((u) => u.path), ["u1/avatar.jpg", "u1/avatar.webp"]);
});

test("UPL-AVA-007: the file name never reaches the key (unicode, very long, ../)", async () => {
  for (const name of ["../../etc/passwd.png", `फ़ोटो ${"x".repeat(300)}.png`, "a/b\\c.png"]) await run(useUploadAvatar, png(name));
  assert.deepEqual([...new Set(uploads().map((u) => u.path))], ["u1/avatar.png"]);
});

test("UPL-AVA-009: uploading the same type twice overwrites one object and changes the cache-busting value", async () => {
  const first = await run(useUploadAvatar, png());
  await new Promise((r) => setTimeout(r, 3));
  const second = await run(useUploadAvatar, png());
  assert.deepEqual(stored("avatars"), ["u1/avatar.png"]);
  assert.notEqual(first, second);
});

test("UPL-AVA-008: replacing a PNG avatar with a JPEG leaves only the new photo in storage", async () => {
  await run(useUploadAvatar, png());
  await run(useUploadAvatar, jpg());
  assert.deepEqual(stored("avatars"), ["u1/avatar.jpg"], "the old avatar.png stays public forever (orphan)");
});

test("UPL-AVA-004: a file that is not JPEG, PNG or WebP is refused before upload", async () => {
  for (const file of [
    new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" }),
    new File(["<svg xmlns='http://www.w3.org/2000/svg'/>"], "me.svg", { type: "image/svg+xml" }),
    new File(["GIF89a"], "me.gif", { type: "image/gif" }),
  ]) {
    await refused(useUploadAvatar, file, /./);
  }
  assert.equal(uploads().length, 0, "useUploadAvatar uploads any type as avatar.jpg");
});

test("UPL-AVA-005: a file named and typed as PNG whose bytes are a PDF is refused", async () => {
  await refused(useUploadAvatar, png("me.png", "%PDF-1.4 not an image"), /./);
  assert.equal(uploads().length, 0);
});

test("UPL-AVA-006: an empty (0-byte) photo is refused before upload", async () => {
  await refused(useUploadAvatar, new File([], "me.png", { type: "image/png" }), /./);
  assert.equal(uploads().length, 0);
});

test("UPL-AVA-010: a failed upload does not change avatar_url and the error reaches the caller", async () => {
  uploadError = Object.assign(new Error("new row violates row-level security policy"), { statusCode: "403" });
  await refused(useUploadAvatar, png(), /row-level security/);
  assert.equal(updates().length, 0);
});

test("UPL-AVA-011: a failed profile update after a good upload is reported", async () => {
  updateError = Object.assign(new Error("permission denied for table profiles"), { code: "42501" });
  await refused(useUploadAvatar, png(), /permission denied/);
  assert.deepEqual(stored("avatars"), ["u1/avatar.png"], "same key, so a retry overwrites it (no orphan)");
});

test("UPL-AVA-012: a Demo Persona is told photos are demo-only and nothing is uploaded", async () => {
  sessionUser = { id: "demo-priya", app_metadata: { provider: "demo" } };
  await refused(useUploadAvatar, png(), /Photos are demo-only and aren’t saved to a live profile\./);
  assert.equal(calls.length, 0);
});

// ---------------------------------------------------------------- profile covers

test("UPL-PCOV-004: an empty (0-byte) cover is refused", async () => {
  assert.notEqual(coverFileProblem({ type: "image/png", size: 0 }), null, "coverFileProblem accepts a 0-byte file");
});

test("UPL-PCOV-005: replacing a PNG cover with a JPEG leaves only the new cover in storage", async () => {
  await run(useUploadCover, png("beach.png"));
  await run(useUploadCover, jpg("hills.jpg"));
  assert.deepEqual(stored("profile-covers"), ["u1/cover.jpg"], "the old cover.png stays public (orphan)");
});

test("UPL-PCOV-006: Remove photo clears cover_url and deletes the stored photo", async () => {
  await run(useUploadCover, png("beach.png"));
  calls.length = 0;
  await run(useRemoveCover);
  assert.deepEqual(updates().map((u) => u.values), [{ cover_url: null }]);
  assert.deepEqual(stored("profile-covers"), [], "the removed photo stays publicly readable at its old URL");
});
