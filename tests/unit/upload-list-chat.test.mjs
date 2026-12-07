import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h } from "react";
import { renderHook, cleanup, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 06, `list-chat`: the real `useListMessages(listId).uploadAttachment` against a fake
 * Supabase Storage. The panel-level checks (staging, the 50 MB toast, Remove) are in
 * tests/unit/list-chat-panel-catalogue.test.mjs (catalogue 03 CHAT-012/013); this file checks the
 * upload function itself, which the call whiteboard paste path also uses without the panel check.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const MiB = 1024 * 1024;

const uploads = [];
let uploadError = null;
let preview = false;
let user = { id: "me", app_metadata: {}, user_metadata: { display_name: "Me" } };

const emptyBuilder = () => {
  const b = new Proxy({}, {
    get: (_t, prop) => prop === "then"
      ? (resolve) => resolve({ data: [], error: null, count: 0 })
      : () => b,
  });
  return b;
};
mock.module("@/integrations/supabase/client", {
  namedExports: { supabase: {
    storage: {
      from: (bucket) => ({
        upload: async (path, file, opts) => {
          uploads.push({ bucket, path, file, opts });
          return uploadError ? { data: null, error: uploadError } : { data: { path }, error: null };
        },
        createSignedUrl: async (path) => ({ data: { signedUrl: `https://signed.example/${bucket}/${path}` }, error: null }),
        remove: async () => ({ data: [], error: null }),
      }),
    },
    from: () => emptyBuilder(),
    rpc: async () => ({ data: null, error: null }),
    channel: () => ({ on() { return this; }, subscribe() { return this; }, send: async () => "ok" }),
    removeChannel: () => {},
  } },
});
mock.module("@/hooks/useSession", {
  namedExports: { useSession: () => ({ session: { user }, user }), DEMO_PERSONAS: [], getStoredDemoSession: () => (preview ? { user } : null) },
});
mock.module("@/lib/session-mode", {
  namedExports: { isPreviewSession: () => preview, isPreviewMode: () => preview, demoEnabled: () => preview },
});
mock.module("@/features/lists/list-chat-channel-registry", {
  namedExports: { acquireListChatChannel: () => () => {}, acquireListReactionsChannel: () => () => {}, broadcastListChatChange: () => {}, debugRegistryState: () => ({ refCount: 0, channelOpen: false }) },
});
const emptyPage = async () => ({ rows: [], nextCursor: null });
mock.module("@/features/lists/fetch-list-message-pages", {
  namedExports: {
    fetchListMessagesPage: emptyPage, searchListMessagesPage: emptyPage, fetchListAttachmentPage: emptyPage,
    fetchListSystemPage: emptyPage, fetchPinnedListMessagesPage: emptyPage,
  },
});
mock.module("@/features/things/personal-shred", {
  namedExports: { usePersonalShred: () => ({ lists: [], things: [] }), isPersonallyShreddedList: () => false, isPersonallyShreddedThing: () => false },
});

const { useListMessages } = await import("@/features/lists/use-list-messages");

let qc;
const wrapper = ({ children }) => h(QueryClientProvider, { client: qc }, children);
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: 0 } } });
  uploads.length = 0; uploadError = null; preview = false;
  user = { id: "me", app_metadata: {}, user_metadata: { display_name: "Me" } };
});
afterEach(() => cleanup());

/** A File-like object of any size without allocating it (the hook reads only name, size and type). */
const fakeFile = (name, size, type = "application/pdf") => ({ name, size, type });

async function upload(file, listId = "L1") {
  const { result } = renderHook(() => useListMessages(listId), { wrapper });
  let out;
  await act(async () => { out = await result.current.uploadAttachment(file); });
  return out;
}
async function uploadRejects(file, pattern, listId = "L1") {
  const { result } = renderHook(() => useListMessages(listId), { wrapper });
  await act(async () => { await assert.rejects(result.current.uploadAttachment(file), pattern); });
}

test("UPL-CHAT-001: a file goes to list-chat/<listId>/<authorId>/<uuid>-<name> with its type and upsert false", async () => {
  const att = await upload(new File(["hello"], "notes.pdf", { type: "application/pdf" }));
  assert.equal(uploads.length, 1);
  const [u] = uploads;
  assert.equal(u.bucket, "list-chat");
  assert.match(u.path, /^L1\/me\/[0-9a-f-]{36}-notes\.pdf$/);
  assert.deepEqual(u.opts, { contentType: "application/pdf", upsert: false });
  assert.deepEqual(att, { key: u.path, name: "notes.pdf", mime: "application/pdf", size: 5 });
});

test("UPL-CHAT-005: unicode, spaces, ../ and very long names become a safe key segment of at most 80 characters; the original name is kept", async () => {
  const names = ["../../L2/other/evil.pdf", "रिपोर्ट मार्च 2026.pdf", `${"long name ".repeat(40)}.pdf`, "a/b\\c:d*e?.txt", "😀😀"];
  for (const name of names) {
    const att = await upload(fakeFile(name, 10));
    const segment = att.key.split("/").slice(2).join("/").slice(37);
    assert.equal(att.key.split("/").length, 3, `${name}: no slash from the name reaches the key`);
    assert.match(segment, /^[A-Za-z0-9_.-]+$/, name);
    assert.ok(segment.length <= 80, `${name}: ${segment.length}`);
    assert.ok(att.key.split("/").every((seg) => seg !== ".." && seg !== "."), `${name}: no . or .. path segment`);
    assert.equal(att.name, name);
  }
});

test("UPL-CHAT-005: a name with nothing safe left falls back to 'file'", async () => {
  const att = await upload(fakeFile("", 10));
  assert.match(att.key, /-file$/);
});

test("UPL-CHAT-006: two files with the same name get different keys", async () => {
  const a = await upload(fakeFile("same.pdf", 10));
  const b = await upload(fakeFile("same.pdf", 10));
  assert.notEqual(a.key, b.key);
});

test("UPL-CHAT-002: exactly 50 MiB is accepted by the upload function", async () => {
  await upload(fakeFile("big.mp4", 50 * MiB, "video/mp4"));
  assert.equal(uploads.length, 1);
});

test("UPL-CHAT-002 / UPL-CHAT-021: 50 MiB + 1 byte is refused by the upload function itself (the whiteboard paste path has no other check)", async () => {
  await uploadRejects(fakeFile("big.mp4", 50 * MiB + 1, "video/mp4"), /50 MB/);
  assert.equal(uploads.length, 0, "uploadAttachment has no size limit");
});

test("UPL-CHAT-002: a multi-gigabyte file never reaches storage from the upload function", async () => {
  await uploadRejects(fakeFile("huge.mov", 5 * 1024 * MiB, "video/quicktime"), /./);
  assert.equal(uploads.length, 0);
});

test("UPL-CHAT-004: an empty (0-byte) file is refused before upload", async () => {
  await uploadRejects(new File([], "empty.txt", { type: "text/plain" }), /empty/i);
  assert.equal(uploads.length, 0);
});

test("UPL-CHAT-001: a file with no type uploads without a content type and records mime null", async () => {
  const att = await upload(fakeFile("blob.bin", 3, ""));
  assert.equal(uploads[0].opts.contentType, undefined);
  assert.equal(att.mime, null);
});

test("UPL-CHAT-010: a storage failure reaches the caller and nothing is returned", async () => {
  uploadError = Object.assign(new Error("Failed to fetch"), { name: "StorageUnknownError" });
  await uploadRejects(fakeFile("a.pdf", 10), /Failed to fetch/);
});

test("UPL-CHAT-013: signed out, the upload says Sign in to attach files. and nothing uploads", async () => {
  user = null;
  await uploadRejects(fakeFile("a.pdf", 10), /Sign in to attach files\./);
  assert.equal(uploads.length, 0);
});

test("UPL-CHAT-014: a Demo Persona's attachment never reaches live storage", async () => {
  preview = true;
  user = { id: "demo-priya", app_metadata: { provider: "demo" }, user_metadata: { display_name: "Priya" } };
  const { result } = renderHook(() => useListMessages("L1"), { wrapper });
  await act(async () => { await result.current.uploadAttachment(fakeFile("a.pdf", 10)).catch(() => {}); });
  assert.equal(uploads.length, 0, "uploadAttachment does not check preview mode");
});
