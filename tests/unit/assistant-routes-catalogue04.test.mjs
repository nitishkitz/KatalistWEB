// Catalogue 04 · route-level rows for the Ask, action, voice and /api/coey/*
// routes. The Supabase JS client is replaced with a fake, every model key is
// removed and fetch is stubbed, so no request leaves the process.
import assert from "node:assert/strict";
import { test, mock, beforeEach, after } from "node:test";
import { fakeSupabase, inValue } from "../support/fake-supabase-client.mjs";

for (const k of ["SARVAM_API_KEY", "CODE_ACTIVITY_SARVAM_API_KEY", "COEY_VOICE_ENABLED", "KATALIST_ASK_AGENT"]) delete process.env[k];
process.env.SUPABASE_URL = "https://fake.supabase.test";
process.env.SUPABASE_PUBLISHABLE_KEY = "fake-publishable-key";
process.env.ASSISTANT_ACTION_SECRET = "catalogue-04-route-secret";
const realFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("network disabled in tests"); };
after(() => { globalThis.fetch = realFetch; });

const ACTOR = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const THING = "11111111-1111-4111-8111-111111111111";
let tableData = {};
let saveResult = () => ({ data: { revision: 1 }, error: null });
const created = [];
mock.module("@supabase/supabase-js", {
  namedExports: {
    createClient: () => {
      const client = fakeSupabase({
        auth: { getUser: (token) => (token.startsWith("user-") ? { data: { user: { id: token } }, error: null } : { data: { user: null }, error: { message: "bad jwt" } }) },
        tables: new Proxy({}, { get: (_, table) => (q) => (typeof tableData[table] === "function" ? tableData[table](q) : { data: tableData[table] ?? [] }) }),
        rpc: { list_assignable_people: () => ({ data: [{ actor_id: ACTOR }] }), set_work_status: () => ({ data: {}, error: null }), coey_save_conversation: () => saveResult() },
      });
      created.push(client);
      return client;
    },
  },
});
mock.module("@tanstack/react-router", { namedExports: { createFileRoute: () => (config) => config } });
mock.module("nitro", { namedExports: { defineWebSocketHandler: (handler) => handler } });

const limits = await import("../../server/lib/assistant-limits.ts");
const { Route: stream } = await import("../../src/routes/api/assistant/stream.ts");
const { Route: query } = await import("../../src/routes/api/assistant/query.ts");
const { Route: preview } = await import("../../src/routes/api/assistant/action/preview.ts");
const { Route: confirm } = await import("../../src/routes/api/assistant/action/confirm.ts");
const { Route: voiceConfig } = await import("../../src/routes/api/assistant/voice-config.ts");
const { Route: thought } = await import("../../src/routes/api/coey/prepare-thought.ts");
const { Route: interpret } = await import("../../src/routes/api/coey/interpret.ts");
const { Route: conversation } = await import("../../src/routes/api/coey/conversation.ts");
const { Route: images } = await import("../../src/routes/api/coey/reference-images.ts");
const voiceSocket = (await import("../../server/routes/api/assistant/voice.ts")).default;

beforeEach(() => {
  limits.resetRateLimits();
  tableData = {};
  created.length = 0;
});

function req(url, { method = "POST", token = "user-a", body, raw, headers = {} } = {}) {
  const h = { "content-type": "application/json", ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  return new Request(`https://example.test${url}`, { method, headers: h, body: method === "GET" || method === "DELETE" ? undefined : raw ?? JSON.stringify(body ?? {}) });
}
const call = (route, method, init) => route.server.handlers[method]({ request: req(init.url ?? "/api", { method, ...init }) });
async function drain(response) { try { await response.body?.cancel(); } catch { /* ignore */ } }

// ------------------------------------------------------------- Ask -------

test("COEY-003: an expired or forged bearer gets 401 'Invalid or expired session.' and no data is read", async () => {
  for (const route of [stream, query]) {
    const response = await call(route, "POST", { token: "forged-token", body: { question: "what is due" } });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { message: "Invalid or expired session." });
  }
  assert.ok(created.every((c) => c.calls.length === 0 && c.rpcCalls.length === 0));
});

test("COEY-004: with SUPABASE_URL or the publishable key missing, the Ask routes answer 500 'Supabase is not configured.'", async () => {
  const saved = process.env.SUPABASE_URL;
  delete process.env.SUPABASE_URL;
  try {
    for (const route of [stream, query]) {
      const response = await call(route, "POST", { body: { question: "hi" } });
      assert.equal(response.status, 500);
      assert.deepEqual(await response.json(), { message: "Supabase is not configured." });
    }
  } finally { process.env.SUPABASE_URL = saved; }
});

test("COEY-010: the 21st Ask in a minute gets 429 with a retry-after header of at least one second", async () => {
  for (let i = 0; i < 20; i += 1) await drain(await call(stream, "POST", { body: { question: "hi coey" } }));
  const limited = await call(query, "POST", { body: { question: "hi coey" } });
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).message, "You are asking quickly. Please wait a moment and try again.");
  assert.ok(Number(limited.headers.get("retry-after")) >= 1);
});

test("COEY-011: the Ask rate limit is per user, so user B is served while user A is limited", async () => {
  for (let i = 0; i < 20; i += 1) await drain(await call(stream, "POST", { token: "user-a", body: { question: "hi coey" } }));
  const a = await call(stream, "POST", { token: "user-a", body: { question: "hi coey" } });
  assert.equal(a.status, 429);
  const b = await call(stream, "POST", { token: "user-b", body: { question: "hi coey" } });
  assert.equal(b.status, 200);
  await drain(b);
});

test("STRM-005: a stream response carries the SSE content type, no-store/no-transform caching and no proxy buffering", async () => {
  const response = await call(stream, "POST", { body: { question: "hi coey" } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "text/event-stream; charset=utf-8");
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.match(response.headers.get("cache-control"), /no-transform/);
  assert.equal(response.headers.get("x-accel-buffering"), "no");
  await drain(response);
});

test("STRM-006: auth, rate limit and body failures return real HTTP statuses before the stream opens", async () => {
  assert.equal((await call(stream, "POST", { token: null, body: { question: "x" } })).status, 401);
  assert.equal((await call(stream, "POST", { raw: "{oops" })).status, 400);
  assert.equal((await call(stream, "POST", { body: { question: "" } })).status, 400);
  assert.equal((await call(stream, "POST", { raw: JSON.stringify({ question: "x", pad: "y".repeat(70 * 1024) }) })).status, 413);
  for (const r of [await call(stream, "POST", { body: { question: "" } })]) assert.notEqual(r.headers.get("content-type"), "text/event-stream; charset=utf-8");
});

// ---------------------------------------------------------- actions ------

test("ACT-025: a user's 31st preview or confirm in a minute gets 429 'Too many actions…' with retry-after", async () => {
  for (let i = 0; i < 30; i += 1) await call(i % 2 ? preview : confirm, "POST", { body: {} });
  const limited = await call(preview, "POST", { body: {} });
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).message, "Too many actions in a short time. Please wait and try again.");
  assert.ok(Number(limited.headers.get("retry-after")) >= 1);
  assert.notEqual((await call(confirm, "POST", { token: "user-other", body: {} })).status, 429);
});

test("ACT-026: a successful confirm clears the user's cached Ask facts so the next answer reads fresh data", async () => {
  tableData = {
    things: [{ id: THING, title: "Deck", context: "work", work_status: "not_started", acknowledgement: "caught", due_at: null, current_assignee_actor_id: ACTOR }],
    actors: [{ id: ACTOR }],
  };
  const prepared = await (await call(preview, "POST", { body: { type: "set_status", targetIds: [THING], params: { status: "under_progress" } } })).json();
  assert.ok(prepared.token);
  const cacheKey = limits.factsCacheKey(["user-a", "work", "-"]);
  limits.setCachedFacts(cacheKey, "user-a", { cached: true });
  assert.ok(limits.getCachedFacts(cacheKey));
  const done = await call(confirm, "POST", { body: { token: prepared.token, idempotencyKey: "catalogue-26-key" } });
  assert.equal(done.status, 200);
  assert.equal(limits.getCachedFacts(cacheKey), undefined);
});

// ------------------------------------------------------------ voice ------

test("VOICE-002: voice-config needs auth and reports {enabled} only when COEY_VOICE_ENABLED=true and a Sarvam key exist, never the key", async () => {
  assert.equal((await call(voiceConfig, "GET", { token: null })).status, 401);
  assert.deepEqual(await (await call(voiceConfig, "GET", {})).json(), { enabled: false });
  process.env.SARVAM_API_KEY = "sk-test-not-real";
  try {
    assert.deepEqual(await (await call(voiceConfig, "GET", {})).json(), { enabled: false });
    process.env.COEY_VOICE_ENABLED = "true";
    const on = await call(voiceConfig, "GET", {});
    const text = await on.text();
    assert.deepEqual(JSON.parse(text), { enabled: true });
    assert.doesNotMatch(text, /sk-test/);
  } finally { delete process.env.SARVAM_API_KEY; delete process.env.COEY_VOICE_ENABLED; }
});

test("VOICE-003: with voice disabled, a WebSocket to /api/assistant/voice gets provider_unavailable and is closed with 1008", () => {
  const sent = [];
  let closed;
  voiceSocket.open({ id: "peer-1", send: (m) => sent.push(m), close: (code, reason) => { closed = { code, reason }; } });
  assert.deepEqual(JSON.parse(sent[0]), { type: "error", sessionId: null, code: "provider_unavailable", message: "Voice is not enabled on this deployment." });
  assert.equal(closed.code, 1008);
});

// --------------------------------------------------- prepare-thought -----

test("THOUGHT-002: prepare-thought with an empty history answers 400 'Add a message before preparing a thought.'", async () => {
  for (const body of [{}, { history: [] }, { history: [{ role: "user", content: "   " }] }]) {
    const response = await call(thought, "POST", { body });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).message, "Add a message before preparing a thought.");
  }
});

test("THOUGHT-003: the 21st prepare-thought in a minute answers 429 'Please wait a moment before preparing another thought.'", async () => {
  for (let i = 0; i < 20; i += 1) await call(thought, "POST", { body: {} });
  const limited = await call(thought, "POST", { body: {} });
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).message, "Please wait a moment before preparing another thought.");
});

test("THOUGHT-007: invalid JSON gets 400 and an oversized body gets 413 from prepare-thought and reference-images, without raw error text", async () => {
  for (const route of [thought, images]) {
    const bad = await call(route, "POST", { raw: "{not json" });
    assert.equal(bad.status, 400, "invalid JSON");
    const big = await call(route, "POST", { raw: JSON.stringify({ history: [], query: "x", pad: "y".repeat(70 * 1024) }) });
    assert.equal(big.status, 413, "oversized body");
    assert.doesNotMatch(JSON.stringify(await big.json()), /Unexpected token|too large\b(?!\.)/);
  }
});

// --------------------------------------------------------- interpret -----

const INTERPRET = { text: "call Ravi tomorrow", request_id: "r1", draft_revision: 0, schema_version: "coey.interpretation.v1" };

test("THOUGHT-013: interpret with another schema_version answers 409 'Please refresh Katalist to continue.'", async () => {
  const response = await call(interpret, "POST", { body: { ...INTERPRET, schema_version: "coey.interpretation.v0" } });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).message, "Please refresh Katalist to continue.");
});

test("THOUGHT-014: interpret refuses empty or 1,201-character text, a missing request_id or a negative draft_revision (400) and a body over 16 KiB (413)", async () => {
  for (const patch of [{ text: "  " }, { text: "x".repeat(1201) }, { request_id: undefined }, { draft_revision: -1 }, { draft_revision: 1.5 }]) {
    const response = await call(interpret, "POST", { body: { ...INTERPRET, ...patch } });
    assert.equal(response.status, 400, JSON.stringify(patch).slice(0, 60));
    assert.equal((await response.json()).message, "Type something between 1 and 1,200 characters.");
  }
  const big = await call(interpret, "POST", { raw: JSON.stringify({ ...INTERPRET, pad: "y".repeat(17 * 1024) }) });
  assert.equal(big.status, 413);
  assert.equal((await big.json()).message, "That is too long.");
});

test("THOUGHT-015: the 91st interpret in a minute answers 429 'Slow down a moment and try again.' with a retry-after header", async () => {
  for (let i = 0; i < 90; i += 1) await call(interpret, "POST", { body: { ...INTERPRET, schema_version: "old" } });
  const limited = await call(interpret, "POST", { body: INTERPRET });
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).message, "Slow down a moment and try again.");
  assert.ok(limited.headers.get("retry-after"), "429 without retry-after");
});

test("THOUGHT-017: interpret logs ok, reason and ms only, never the typed text", async () => {
  tableData = { profiles: [{ timezone: "Asia/Kolkata" }] };
  const logged = [];
  const info = mock.method(console, "info", (line) => logged.push(String(line)));
  const response = await call(interpret, "POST", { body: { ...INTERPRET, text: "remind Priya about the secret merger" } });
  info.mock.restore();
  assert.equal(response.status, 200);
  const line = logged.find((l) => l.includes("coey_interpret"));
  assert.ok(line, "an interpret log line was written");
  assert.doesNotMatch(line, /Priya|merger|secret/);
  assert.deepEqual(Object.keys(JSON.parse(line)).filter((k) => !["evt", "ok", "reason", "ms"].includes(k)), []);
});

// ------------------------------------------------------- conversation ----

const CONV = "0f8fad5b-d9cb-469f-a165-70867728950e";

test("THOUGHT-020: with durable storage off, GET, POST and DELETE /api/coey/conversation answer 503", async () => {
  delete process.env.KATALIST_COEY_CONVERSATION_ENABLED;
  process.env.KATALIST_COEY_RETENTION_READY = "true";
  try {
    const get = await call(conversation, "GET", { url: `/api/coey/conversation?id=${CONV}` });
    assert.equal(get.status, 503);
    assert.deepEqual(await get.json(), { message: "Discussion is kept for this signed-in session only.", durable: false });
    assert.equal((await call(conversation, "POST", { body: { id: CONV } })).status, 503);
    assert.equal((await call(conversation, "DELETE", { url: `/api/coey/conversation?id=${CONV}` })).status, 503);
  } finally { delete process.env.KATALIST_COEY_RETENTION_READY; }
});

test("THOUGHT-021: with durable storage on, a bad id is 400, a missing row is 404 and a revision conflict is 409", async () => {
  process.env.KATALIST_COEY_CONVERSATION_ENABLED = "true";
  process.env.KATALIST_COEY_RETENTION_READY = "true";
  try {
    const bad = await call(conversation, "GET", { url: "/api/coey/conversation?id=not-a-uuid" });
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).message, "Invalid conversation.");
    tableData = { coey_conversations: [] };
    assert.equal((await call(conversation, "GET", { url: `/api/coey/conversation?id=${CONV}` })).status, 404);
    const read = created.at(-1).calls.find((c) => c.table === "coey_conversations");
    assert.ok(read.filters.some(([n, c, v]) => n === "eq" && c === "owner_profile_id" && v === "user-a"));
    saveResult = () => ({ data: null, error: { code: "40001", message: "revision mismatch" } });
    const conflict = await call(conversation, "POST", { body: { id: CONV, context: "work", revision: 3, state: { a: 1 } } });
    assert.equal(conflict.status, 409);
    assert.equal((await conflict.json()).message, "This discussion changed in another session. Reload before saving.");
    saveResult = () => ({ data: { revision: 1 }, error: null });
  } finally { delete process.env.KATALIST_COEY_CONVERSATION_ENABLED; delete process.env.KATALIST_COEY_RETENTION_READY; }
});

test("THOUGHT-022: saving a state over 64,000 characters or a negative revision answers 400, not 502", async () => {
  process.env.KATALIST_COEY_CONVERSATION_ENABLED = "true";
  process.env.KATALIST_COEY_RETENTION_READY = "true";
  try {
    const negative = await call(conversation, "POST", { body: { id: CONV, context: "work", revision: -1, state: { a: 1 } } });
    assert.equal(negative.status, 400, "negative revision");
    const huge = await call(conversation, "POST", { body: { id: CONV, context: "work", revision: 0, state: { a: "x".repeat(64_001) } } });
    assert.ok(huge.status === 400 || huge.status === 413, `state over 64,000 characters returned ${huge.status}`);
  } finally { delete process.env.KATALIST_COEY_CONVERSATION_ENABLED; delete process.env.KATALIST_COEY_RETENTION_READY; }
});

test("PRIV-012: DELETE /api/coey/conversation filters on the caller as owner", async () => {
  process.env.KATALIST_COEY_CONVERSATION_ENABLED = "true";
  process.env.KATALIST_COEY_RETENTION_READY = "true";
  try {
    const response = await call(conversation, "DELETE", { url: `/api/coey/conversation?id=${CONV}` });
    assert.equal(response.status, 200);
    const del = created.at(-1).calls.find((c) => c.table === "coey_conversations" && c.op === "delete");
    assert.ok(del.filters.some(([n, c, v]) => n === "eq" && c === "owner_profile_id" && v === "user-a"));
  } finally { delete process.env.KATALIST_COEY_CONVERSATION_ENABLED; delete process.env.KATALIST_COEY_RETENTION_READY; }
});

void inValue;

// ------------------------------------------------- permission rows -------

const PRIVATE_LIST = "22222222-2222-4222-8222-222222222222";
const PRIVATE_BUCKET = "33333333-3333-4333-8333-333333333333";

test("PRIV-002: B passing A's private listId or bucketId gets 404 'That List or Bucket is no longer available.' from /query and no Things are read", async () => {
  tableData = { lists: [], buckets: [] };
  for (const body of [{ question: "what is due", listId: PRIVATE_LIST }, { question: "what is due", bucketId: PRIVATE_BUCKET }]) {
    created.length = 0;
    const response = await call(query, "POST", { token: "user-b", body });
    assert.equal(response.status, 404, JSON.stringify(body));
    assert.deepEqual(await response.json(), { message: "That List or Bucket is no longer available." });
    assert.equal(created.flatMap((c) => c.calls).some((c) => c.table === "things"), false, "Things were read for a scope the caller cannot see");
  }
});

test("PRIV-002: /stream emits an error event with code scope_not_found for another user's private List", async () => {
  tableData = { lists: [], buckets: [] };
  const response = await call(stream, "POST", { token: "user-b", body: { question: "what is due", listId: PRIVATE_LIST } });
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.match(text, /event: error/);
  assert.match(text, /"code":"scope_not_found"/);
  assert.match(text, /That List or Bucket is no longer available\./);
});

test("PRIV-003: two users asking the same question within 20 s never share cached facts", async () => {
  const secret = "Asha's private salary review";
  tableData.things = () => ({ data: [{ id: THING, title: secret, list_id: null, context: "work", work_status: "not_started", acknowledgement: "caught", due_at: null, due_has_time: false, current_assignee_actor_id: ACTOR, owner_actor_id: ACTOR, updated_at: "2026-12-07T08:00:00Z", created_at: "2026-12-07T08:00:00Z" }] });
  const a = await (await call(query, "POST", { token: "user-a", body: { question: "what needs my attention" } })).json();
  assert.match(JSON.stringify(a), new RegExp(secret), "the fixture did not reach user A, so the check below would prove nothing");
  tableData.things = () => ({ data: [] });
  const followUp = { question: "what needs my attention", reuse: true, history: [{ role: "user", content: "what needs my attention" }, { role: "assistant", content: "Here is what needs you." }] };
  const again = await (await call(query, "POST", { token: "user-a", body: followUp })).json();
  assert.match(JSON.stringify(again), new RegExp(secret), "user A's follow-up did not reuse cached facts, so the cache was not exercised");
  const b = await (await call(query, "POST", { token: "user-b", body: followUp })).json();
  assert.doesNotMatch(JSON.stringify(b), new RegExp(secret), "user B received user A's cached facts");
  assert.ok(limits.factsCacheKey(["user-a", "work"]).startsWith("user-a"), "the cache key starts with the user id");
});
