import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h } from "react";
import { act } from "react";
import { renderHook, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 03 §7 (useBucketNotes, src/features/buckets/use-bucket-notes.ts):
 * the read order, the revision-guarded rich save, the conflict message, the
 * legacy-column fallback, soft delete and pin. Supabase is a recording
 * builder; every request is answered by `respond`.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const requests = [];
let respond;

function builder(table) {
  const req = { table, op: "select", payload: null, select: null, eq: [], is: [], order: [] };
  requests.push(req);
  const node = {
    select: (cols) => { req.select = cols; return node; },
    insert: (p) => { req.op = "insert"; req.payload = p; return node; },
    update: (p) => { req.op = "update"; req.payload = p; return node; },
    eq: (c, v) => { req.eq.push([c, v]); return node; },
    is: (c, v) => { req.is.push([c, v]); return node; },
    order: (c, o) => { req.order.push([c, o]); return node; },
    abortSignal: () => node,
    single: () => Promise.resolve(respond(req)),
    maybeSingle: () => Promise.resolve(respond(req)),
    then: (res, rej) => Promise.resolve(respond(req)).then(res, rej),
  };
  return node;
}

mock.module("@/integrations/supabase/client", { namedExports: { supabase: { from: (t) => builder(t) } } });
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ user: { id: "me" }, session: null }) } });
mock.module("@/lib/telemetry", { namedExports: { logTelemetryEvent: () => {} } });

const { useBucketNotes } = await import("@/features/buckets/use-bucket-notes");

const row = (id, extra = {}) => ({
  id, title: `Note ${id}`, body: "", content_json: null, plain_text: "", pinned_at: null, revision: 1,
  created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-05T10:00:00Z", ...extra,
});

beforeEach(() => {
  requests.length = 0;
  respond = (req) => (req.op === "select" ? { data: [], error: null } : { data: null, error: null });
});
afterEach(() => cleanup());

function mountHook() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  return renderHook(() => useBucketNotes("b1"), { wrapper: ({ children }) => h(QueryClientProvider, { client: qc }, children) });
}

test("NOTE-001: notes are read for this Bucket only, without deleted ones, newest first", async () => {
  respond = (req) => (req.op === "select" ? { data: [row("n1"), row("n2", { pinned_at: "2026-12-06T10:00:00Z" })], error: null } : { data: null, error: null });
  const { result } = mountHook();
  await waitFor(() => assert.equal(result.current.notes.length, 2));
  const read = requests.find((r) => r.table === "bucket_notes" && r.op === "select");
  assert.deepEqual(read.eq, [["bucket_id", "b1"]]);
  assert.deepEqual(read.is, [["deleted_at", null]]);
  assert.deepEqual(read.order, [["updated_at", { ascending: false }]]);
  assert.equal(result.current.notes[1].pinnedAt, "2026-12-06T10:00:00Z");
});

test("NOTE-018: a failed notes read is exposed as an error, not as zero notes", async () => {
  respond = (req) => (req.op === "select" ? { data: null, error: Object.assign(new Error("boom"), { status: 500 }) } : { data: null, error: null });
  const { result } = mountHook();
  await waitFor(() => assert.ok(result.current.error));
  assert.equal(typeof result.current.refetch, "function");
});

test("NOTE-002: creating a note inserts a bucket_notes row for me in this Bucket and returns its id", async () => {
  respond = (req) => (req.op === "insert" ? { data: { id: "new-note" }, error: null } : { data: [], error: null });
  const { result } = mountHook();
  let id;
  await act(async () => { id = await result.current.create.mutateAsync({ title: "", body: "" }); });
  assert.equal(id, "new-note");
  const insert = requests.find((r) => r.op === "insert");
  assert.deepEqual(insert.payload, { bucket_id: "b1", author_profile_id: "me", title: "", body: "" });
});

test("NOTE-003: a rich save writes revision+1 filtered on the current revision and returns the new revision", async () => {
  respond = (req) => (req.op === "update" ? { data: { revision: 4 }, error: null } : { data: [], error: null });
  const { result } = mountHook();
  let next;
  await act(async () => { next = await result.current.saveRich({ id: "n1", title: "T", plainText: "Body", contentJson: { type: "doc" }, revision: 3 }); });
  assert.equal(next, 4);
  const upd = requests.find((r) => r.op === "update");
  assert.deepEqual(upd.eq, [["id", "n1"], ["revision", 3]]);
  assert.equal(upd.payload.revision, 4);
  assert.equal(upd.payload.plain_text, "Body");
  assert.equal(upd.payload.body, "Body");
  assert.deepEqual(upd.payload.content_json, { type: "doc" });
});

test("NOTE-004: a save that matches no row (another device saved first) reports the conflict message", async () => {
  respond = (req) => (req.op === "update" ? { data: null, error: null } : { data: [], error: null });
  const { result } = mountHook();
  await assert.rejects(
    result.current.saveRich({ id: "n1", title: "T", plainText: "B", contentJson: {}, revision: 3 }),
    /This note changed on another device\. Copy your edits before reloading\./,
  );
});

test("NOTE-005: without the rich columns, notes still load through the legacy columns", async () => {
  respond = (req) => {
    if (req.op !== "select") return { data: null, error: null };
    if (req.select.includes("content_json")) return { data: null, error: { code: "42703", message: 'column bucket_notes.content_json does not exist' } };
    return { data: [{ id: "n1", title: "Old", body: "Legacy body", created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-02T10:00:00Z" }], error: null };
  };
  const { result } = mountHook();
  await waitFor(() => assert.equal(result.current.notes.length, 1));
  assert.equal(result.current.notes[0].plainText, "Legacy body");
  assert.equal(result.current.notes[0].pinnedAt, null);
  assert.equal(result.current.notes[0].revision, 0);
});

test("NOTE-005: without the rich columns, a save falls back to title and body", async () => {
  respond = (req) => {
    if (req.op === "update" && "content_json" in req.payload) return { data: null, error: { code: "PGRST204", message: "Could not find the 'content_json' column" } };
    return req.op === "select" ? { data: [], error: null } : { data: null, error: null };
  };
  const { result } = mountHook();
  let next;
  await act(async () => { next = await result.current.saveRich({ id: "n1", title: "T", plainText: "B", contentJson: {}, revision: 0 }); });
  assert.equal(next, 1);
  const legacy = requests.filter((r) => r.op === "update").at(-1);
  assert.deepEqual(Object.keys(legacy.payload).sort(), ["body", "title", "updated_at"]);
  assert.deepEqual(legacy.eq, [["id", "n1"]]);
});

test("NOTE-007: pin sets pinned_at and unpin clears it", async () => {
  const { result } = mountHook();
  await act(async () => { await result.current.pin.mutateAsync({ id: "n1", pinned: true }); });
  await act(async () => { await result.current.pin.mutateAsync({ id: "n1", pinned: false }); });
  const [pin, unpin] = requests.filter((r) => r.op === "update");
  assert.match(pin.payload.pinned_at, /^\d{4}-\d\d-\d\dT/);
  assert.equal(unpin.payload.pinned_at, null);
});

test("NOTE-008: delete is a soft delete that sets deleted_at on that note only", async () => {
  const { result } = mountHook();
  await act(async () => { await result.current.remove.mutateAsync("n1"); });
  const del = requests.find((r) => r.op === "update");
  assert.deepEqual(Object.keys(del.payload), ["deleted_at"]);
  assert.deepEqual(del.eq, [["id", "n1"]]);
});
