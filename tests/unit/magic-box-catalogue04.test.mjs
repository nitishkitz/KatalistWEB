// Catalogue 04 · web client rows for the Magic Box assistant turn
// (use-coey-turn.ts through MagicBoxAssistant). Every request is answered by a
// controllable fake authedFetch; AbortSignal.timeout is replaced with a
// signal the test fires, so no real 30 s wait happens.
import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, after } from "node:test";
import { createElement as h, act } from "react";
import { render, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const enc = new TextEncoder();
let requests = [];
let respond = null;
const timeouts = [];
const realTimeout = AbortSignal.timeout;
AbortSignal.timeout = (ms) => {
  const controller = new AbortController();
  timeouts.push({ ms, fire: () => controller.abort(new DOMException("The operation timed out.", "TimeoutError")) });
  return controller.signal;
};
after(() => { AbortSignal.timeout = realTimeout; });

function sse(signal) {
  let controller;
  const body = new ReadableStream({ start: (c) => (controller = c), cancel: () => { entry.cancelled = true; } });
  const entry = { seq: 0, turnId: `turn-${requests.length + 1}`, cancelled: false };
  entry.send = (event) => controller.enqueue(enc.encode(`event: ${event.type}\ndata: ${JSON.stringify({ turnId: entry.turnId, seq: ++entry.seq, ...event })}\n\n`));
  entry.close = () => controller.close();
  entry.error = (e) => controller.error(e);
  signal?.addEventListener("abort", () => { try { controller.error(signal.reason); } catch { /* closed */ } });
  entry.response = new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
  return entry;
}
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const answerOf = (text) => ({ intent: "scope_summary", answer_markdown: text, citations: [], actions: [], freshness: { timezone: "UTC", is_partial: false } });

mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ user: { id: "viewer" } }), getStoredDemoSession: () => null } });
mock.module("@/features/lists/use-lists", { namedExports: { useLists: () => ({ lists: [] }) } });
mock.module("@/features/people/directory", { namedExports: { useAvatarUrl: () => null, matchAvatarByName: () => null } });
mock.module("@/integrations/supabase/proxy", { namedExports: { toProxiedUrl: (url) => url, withSupabaseProxy: (f) => f, patchStorageUrls: () => {}, supabaseProxyBase: () => null } });
mock.module("sonner", { namedExports: { toast: { success() {}, warning() {}, error() {} } } });
mock.module("@/lib/authed-fetch", {
  namedExports: {
    authedFetch: async (url, init) => {
      const entry = { url, body: JSON.parse(init.body), signal: init.signal };
      requests.push(entry);
      const out = respond ? respond(entry) : sse(init.signal);
      entry.stream = out.send ? out : undefined;
      return out.response ?? out;
    },
  },
});
const { MagicBoxAssistant } = await import("@/features/court/MagicBoxAssistant");

function setup(props = {}, reply = null) {
  requests = [];
  timeouts.length = 0;
  respond = reply;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const base = { question: "whats up today", requestKey: 1, context: "work", onOpenThing() {}, onAsk() {}, onClose() {}, ...props };
  const ui = render(h(QueryClientProvider, { client: qc }, h(MagicBoxAssistant, base)));
  return { ui, qc, done: () => { cleanup(); qc.clear(); } };
}

test("COEY-013: a 429 from Ask shows the server message in the alert with Try again", async () => {
  const { ui, done } = setup({}, () => json(429, { message: "You are asking quickly. Please wait a moment and try again." }));
  try {
    const alert = await ui.findByRole("alert");
    assert.match(alert.textContent, /You are asking quickly/);
    assert.ok(ui.getByRole("button", { name: "Try again" }));
  } finally { done(); }
});

test("COEY-018: a 401 from the stream shows 'Your session expired. Sign in again to keep using Ask.'", async () => {
  const { ui, done } = setup({}, () => json(401, { message: "Invalid or expired session." }));
  try {
    assert.match((await ui.findByRole("alert")).textContent, /Your session expired\. Sign in again to keep using Ask\./);
  } finally { done(); }
});

test("COEY-019: when the stream route answers 404, the panel falls back to /api/assistant/query and renders that answer", async () => {
  const { ui, done } = setup({}, (req) => (req.url === "/api/assistant/stream" ? json(404, {}) : json(200, { answer: answerOf("Two Things need you today.") })));
  try {
    await ui.findByText(/Two Things need you today\./);
    assert.deepEqual(requests.map((r) => r.url), ["/api/assistant/stream", "/api/assistant/query"]);
    assert.equal(requests[1].body.question, "whats up today");
  } finally { done(); }
});

test("COEY-020: the legacy fallback with files attached refuses and sends no query request", async () => {
  const sources = [{ id: "f1", name: "notes.txt", kind: "text", text: "hello", partial: false }];
  const { ui, done } = setup({ sources }, (req) => (req.url === "/api/assistant/stream" ? json(405, {}) : json(200, { answer: answerOf("should not render") })));
  try {
    assert.match((await ui.findByRole("alert")).textContent, /This server cannot read attachment excerpts yet\./);
    assert.deepEqual(requests.map((r) => r.url), ["/api/assistant/stream"]);
  } finally { done(); }
});

test("COEY-021: a non-OK JSON error shows body.message, or the default when there is none", async () => {
  let s = setup({}, () => json(413, { message: "The request is too large." }));
  try { assert.match((await s.ui.findByRole("alert")).textContent, /The request is too large\./); } finally { s.done(); }
  s = setup({}, () => json(502, {}));
  try { assert.match((await s.ui.findByRole("alert")).textContent, /The assistant could not answer right now\./); } finally { s.done(); }
});

test("STRM-011: a silent turn that reaches the timeout shows 'The assistant took too long. Please try again.'", async () => {
  const { ui, done } = setup();
  try {
    await waitFor(() => assert.equal(requests.length, 1));
    assert.equal(timeouts[0].ms, 30_000);
    await act(async () => { timeouts[0].fire(); });
    assert.match((await ui.findByRole("alert")).textContent, /The assistant took too long\. Please try again\./);
  } finally { done(); }
});

test("STRM-011: a long agent turn that keeps sending events is not cut off by the timeout (idle, not absolute)", async () => {
  const { ui, done } = setup();
  try {
    await waitFor(() => assert.equal(requests.length, 1));
    const s = requests[0].stream;
    await act(async () => { s.send({ type: "accepted" }); s.send({ type: "status", stage: "calling_model", text: "Looking for people" }); });
    // 30 s after the request started, but the last event arrived just now.
    await act(async () => { timeouts[0].fire(); });
    await act(async () => { try { s.send({ type: "answer", answer: answerOf("Ravi holds two Things."), facts: { scope: null, things: [], nudge_recommendations: [] } }); s.send({ type: "completed" }); s.close(); } catch { /* stream already aborted */ } });
    await waitFor(() => assert.ok(Boolean(ui.queryByText(/Ravi holds two Things\./) || ui.queryByRole("alert"))));
    assert.equal(ui.queryByRole("alert")?.textContent ?? null, null, "the turn was aborted although events were still arriving");
  } finally { done(); }
});

test("STRM-012: a network drop mid-stream shows 'The network connection was interrupted. Check your connection and try again.'", async () => {
  const { ui, done } = setup();
  try {
    await waitFor(() => assert.equal(requests.length, 1));
    await act(async () => { requests[0].stream.send({ type: "accepted" }); requests[0].stream.error(new TypeError("network error")); });
    assert.match((await ui.findByRole("alert")).textContent, /The network connection was interrupted\. Check your connection and try again\./);
  } finally { done(); }
});

test("STRM-017: Stop before any answer shows 'Stopped. Your discussion and draft are still available.' with the streamed draft", async () => {
  const { ui, done } = setup();
  try {
    await waitFor(() => assert.equal(requests.length, 1));
    await act(async () => { const s = requests[0].stream; s.send({ type: "accepted" }); s.send({ type: "text_delta", text: "So far: two Things" }); });
    fireEvent.click(await ui.findByRole("button", { name: "Stop" }));
    const status = await ui.findByText(/Stopped\. Your discussion and draft are still available\./);
    assert.match(status.textContent, /So far: two Things/);
    assert.equal(requests[0].signal.aborted, true);
  } finally { done(); }
});

test("STRM-026: unmounting the web panel cancels the open stream", async () => {
  const { done } = setup();
  await waitFor(() => assert.equal(requests.length, 1));
  done();
  assert.equal(requests[0].signal.aborted, true);
});
