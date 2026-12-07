import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h } from "react";
import { renderHook, cleanup, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Profile cover photo upload (migration 20261206120000): the file goes to
 * profile-covers/<uid>/cover.<ext> and a cache-busted public URL is saved
 * on profiles.cover_url, as the mobile app does. A database without the
 * column or bucket gives a plain "not available yet" message.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const uploads = [];
const updates = [];
let uploadError = null;
let updateError = null;
mock.module("@/integrations/supabase/client", {
  namedExports: { supabase: {
    storage: {
      from: (bucket) => ({
        upload: async (path, file, opts) => { uploads.push({ bucket, path, file, opts }); return { error: uploadError }; },
        getPublicUrl: (path) => ({ data: { publicUrl: `https://cdn.example/${bucket}/${path}` } }),
      }),
    },
    from: (table) => {
      const call = { table };
      const b = {
        select: () => b,
        update: (values) => { call.values = values; return b; },
        eq: (k, v) => { call.eq = [k, v]; if (call.values) updates.push(call); return b; },
        maybeSingle: () => b,
        then: (resolve) => resolve({ data: null, error: call.values ? updateError : null }),
      };
      return b;
    },
  } },
});
mock.module("@/hooks/useSession", {
  namedExports: { useSession: () => ({ user: { id: "u1", app_metadata: {} } }), DEMO_PERSONAS: [], getStoredDemoSession: () => null },
});

const { useUploadCover, useRemoveCover, coverFileProblem, COVER_MAX_BYTES } = await import("@/features/me/use-profile-cover");

let qc;
function wrapper({ children }) { return h(QueryClientProvider, { client: qc }, children); }

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: 0 } } });
  uploads.length = 0; updates.length = 0; uploadError = null; updateError = null;
});
afterEach(() => cleanup());

test("only JPEG, PNG or WebP images up to 2 MB can be a cover", () => {
  assert.equal(coverFileProblem({ type: "image/png", size: 10 }), null);
  assert.equal(coverFileProblem({ type: "image/webp", size: COVER_MAX_BYTES }), null);
  assert.equal(coverFileProblem({ type: "image/gif", size: 10 }), "Choose a JPEG, PNG or WebP image.");
  assert.equal(coverFileProblem({ type: "image/jpeg", size: COVER_MAX_BYTES + 1 }), "Choose an image under 2 MB.");
});

test("upload stores the file in the person's folder and saves a cache-busted URL", async () => {
  const { result } = renderHook(() => useUploadCover(), { wrapper });
  const file = new File(["x"], "beach.png", { type: "image/png" });
  let url;
  await act(async () => { url = await result.current.mutateAsync(file); });
  assert.deepEqual(uploads.map((u) => [u.bucket, u.path, u.opts.upsert, u.opts.contentType]), [["profile-covers", "u1/cover.png", true, "image/png"]]);
  assert.match(url, /^https:\/\/cdn\.example\/profile-covers\/u1\/cover\.png\?v=\d+$/);
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0].values, { cover_url: url });
  assert.deepEqual(updates[0].eq, ["id", "u1"]);
  assert.equal(qc.getQueryData(["profile-cover", "u1"]), url, "the banner shows the new photo straight away");
});

test("a file that cannot be a cover never uploads", async () => {
  const { result } = renderHook(() => useUploadCover(), { wrapper });
  await act(async () => {
    await assert.rejects(result.current.mutateAsync(new File(["x"], "a.gif", { type: "image/gif" })), /JPEG, PNG or WebP/);
  });
  assert.equal(uploads.length, 0);
});

test("without the cover column or bucket the message says covers are not available yet", async () => {
  const { result } = renderHook(() => useUploadCover(), { wrapper });
  updateError = { code: "PGRST204", message: "Could not find the 'cover_url' column of 'profiles'" };
  await act(async () => {
    await assert.rejects(result.current.mutateAsync(new File(["x"], "a.jpg", { type: "image/jpeg" })), /Cover photos aren’t available yet/);
  });
  updateError = null;
  uploadError = { message: "Bucket not found" };
  await act(async () => {
    await assert.rejects(result.current.mutateAsync(new File(["x"], "a.jpg", { type: "image/jpeg" })), /Cover photos aren’t available yet/);
  });
});

test("remove clears the photo so the theme shows again", async () => {
  qc.setQueryData(["profile-cover", "u1"], "https://cdn.example/old");
  const { result } = renderHook(() => useRemoveCover(), { wrapper });
  await act(async () => { await result.current.mutateAsync(); });
  assert.deepEqual(updates[0].values, { cover_url: null });
  assert.equal(qc.getQueryData(["profile-cover", "u1"]), null);
});
