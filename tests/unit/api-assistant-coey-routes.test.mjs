import assert from "node:assert/strict";
import { test, beforeEach, after } from "node:test";
import { BASE_ENV, GOOD_TOKEN, bearer, call, createWorld, installRouteMocks, req, restoreEnv, setEnv } from "../support/api-route-fakes.mjs";

/**
 * Catalogue 05, section B4: assistant, Coey and action routes (authentication and validation only).
 * The real requireAssistantUser runs against a scripted Supabase client. `fetch` is replaced for every test,
 * so no model or provider is ever called.
 */
const world = createWorld();
installRouteMocks(world);
setEnv({
  ...BASE_ENV,
  SARVAM_API_KEY: undefined,
  CODE_ACTIVITY_SARVAM_API_KEY: undefined,
  KATALIST_ASK_AGENT: "off",
  KATALIST_COEY_CONVERSATION_ENABLED: undefined,
  KATALIST_COEY_RETENTION_READY: undefined,
});
after(restoreEnv);
const realFetch = globalThis.fetch;
let fetchCalls = [];
beforeEach(() => {
  world.reset();
  fetchCalls = [];
  globalThis.fetch = async (url) => {
    fetchCalls.push(String(url));
    throw new Error("network disabled in tests");
  };
});
after(() => {
  globalThis.fetch = realFetch;
});

const route = async (p) => (await import(`../../src/routes/api/${p}.ts`)).Route;
let userSeq = 0;
/** A fresh user per test keeps the per-instance rate limiter from leaking between tests. */
const freshUser = () => {
  const token = `user-token-${++userSeq}`;
  world.users[token] = `10000000-0000-4000-8000-${String(userSeq).padStart(12, "0")}`;
  return bearer(token);
};
const SENTINEL = "SECRET_SENTINEL";

// ── API-062 / API-063 ──────────────────────────────────────────────────────────────────────────────────────

const actions = await import("../../server/lib/assistant-actions.ts");
const A = "11111111-1111-4111-8111-111111111111";
const ACTOR = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab";
function actionClient(rows) {
  const calls = [];
  return {
    calls,
    from() {
      const q = {};
      for (const m of ["select", "in", "eq", "is"]) q[m] = () => q;
      q.limit = async () => ({ data: rows });
      q.maybeSingle = async () => ({ data: null });
      return q;
    },
    rpc: async (name) => {
      if (name === "list_nudgeable_things") return { data: [{ thing_id: A, to_actor_id: ACTOR }] };
      if (name === "list_assignable_people") return { data: [{ actor_id: ACTOR }] };
      calls.push(name);
      return { data: { id: "nudge-1" } };
    },
  };
}
const nudgeRow = { id: A, title: "T", context: "work", work_status: "not_started", acknowledgement: "none", due_at: null, current_assignee_actor_id: ACTOR };

test("API-062: confirm replayed with the same idempotency key returns the cached result and runs no RPC again", async () => {
  setEnv({ ASSISTANT_ACTION_SECRET: "assistant-action-secret-for-tests" });
  const client = actionClient([nudgeRow]);
  const request = actions.parseActionRequest({ type: "prepare_nudge", targetIds: [A], params: { actorId: ACTOR } });
  const preview = await actions.previewAssistantAction(client, "u-replay", request);
  const first = await actions.confirmAssistantAction(client, "u-replay", { token: preview.token, idempotencyKey: "replay-key-1" });
  const rpcsAfterFirst = client.calls.length;
  assert.ok(rpcsAfterFirst >= 1, "the first confirm runs the action");
  const second = await actions.confirmAssistantAction(client, "u-replay", { token: preview.token, idempotencyKey: "replay-key-1" });
  assert.deepEqual(second, first);
  assert.equal(client.calls.length, rpcsAfterFirst, "no RPC runs for the replay");
  const realNow = Date.now;
  Date.now = () => realNow() + 4 * 60 * 1000; // still inside the 10-minute cache and the 5-minute token life
  try {
    await actions.confirmAssistantAction(client, "u-replay", { token: preview.token, idempotencyKey: "replay-key-1" });
  } finally {
    Date.now = realNow;
  }
  assert.equal(client.calls.length, rpcsAfterFirst, "a replay a few minutes later is still served from the cache");
});

test("API-063: with ASSISTANT_ACTION_SECRET unset in production, preview and confirm return 503 and never fall back to CRON_SECRET", async () => {
  setEnv({ ASSISTANT_ACTION_SECRET: undefined, CRON_SECRET: "cron-secret-for-tests", NODE_ENV: "production" });
  try {
    const client = actionClient([nudgeRow]);
    const request = actions.parseActionRequest({ type: "prepare_nudge", targetIds: [A], params: { actorId: ACTOR } });
    await assert.rejects(actions.previewAssistantAction(client, "u-prod", request), (e) => e instanceof actions.ActionError && e.status === 503, "preview must refuse (B-18)");
    await assert.rejects(actions.confirmAssistantAction(client, "u-prod", { token: "abc.def", idempotencyKey: "prod-key-1" }), (e) => e instanceof actions.ActionError && e.status === 503, "confirm must refuse (B-18)");
  } finally {
    setEnv({ NODE_ENV: "test", CRON_SECRET: undefined, ASSISTANT_ACTION_SECRET: undefined });
  }
});

// ── API-066 ────────────────────────────────────────────────────────────────────────────────────────────────

test("API-066: /api/assistant/stream with a listId the caller cannot view reads only through the caller's RLS client and shows no facts from that List", async () => {
  const HIDDEN = "11111111-2222-4333-8444-555555555555";
  // RLS: the caller's client sees nothing in the hidden List. A service-role read would see the private Thing.
  world.query = (ctx) => {
    if (ctx.role === "admin") return { data: [{ id: "x", title: "PRIVATE_THING_IN_HIDDEN_LIST", list_id: HIDDEN }], error: null };
    return { data: ctx.single ? null : [], error: null };
  };
  world.rpc = ({ role }) => (role === "admin" ? { data: [{ title: "PRIVATE_THING_IN_HIDDEN_LIST" }], error: null } : { data: [], error: null });
  const res = await call(await route("assistant/stream"), "POST", req("/api/assistant/stream", { body: { question: "What is overdue here?", listId: HIDDEN }, headers: bearer(GOOD_TOKEN) }));
  const text = await Promise.race([res.text(), new Promise((_, reject) => setTimeout(() => reject(new Error("stream did not finish")), 5000))]);
  const reads = world.dataCalls();
  assert.ok(reads.length > 0, "the turn reads facts");
  for (const e of reads) {
    assert.equal(e.role, "user", `${e.kind} ${e.table ?? e.name} used the service role`);
    assert.equal(e.token, GOOD_TOKEN);
  }
  assert.ok(!text.includes("PRIVATE_THING_IN_HIDDEN_LIST"));
});

// ── API-067 ────────────────────────────────────────────────────────────────────────────────────────────────

function walkValues(value, visit, key = "") {
  if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) walkValues(v, visit, k);
  else visit(value, key);
}

test("API-067: /api/assistant/voice-config and /api/coey/capabilities return only booleans and fixed reason strings: no key, model id, URL or SARVAM_API_KEY value", async () => {
  setEnv({
    SARVAM_API_KEY: `${SENTINEL}_SARVAM_KEY`,
    SARVAM_MODEL: `${SENTINEL}-model-id`,
    CODE_ACTIVITY_SARVAM_API_KEY: `${SENTINEL}_CA_KEY`,
    COEY_VOICE_ENABLED: "true",
  });
  try {
    for (const p of ["assistant/voice-config", "coey/capabilities"]) {
      const res = await call(await route(p), "GET", req(`/api/${p}`, { method: "GET", headers: freshUser() }));
      assert.equal(res.status, 200, p);
      const text = await res.text();
      assert.ok(!text.includes(SENTINEL), `${p} leaks configuration: ${text.slice(0, 200)}`);
      assert.doesNotMatch(text, /https?:\/\/|sarvam-\d|api\.sarvam/i, `${p} exposes a URL or model id`);
      walkValues(JSON.parse(text), (v, k) => {
        assert.ok(typeof v === "boolean" || (k === "reason" && typeof v === "string"), `${p}: unexpected ${k}=${JSON.stringify(v)}`);
      });
    }
  } finally {
    setEnv({ SARVAM_API_KEY: undefined, SARVAM_MODEL: undefined, CODE_ACTIVITY_SARVAM_API_KEY: undefined, COEY_VOICE_ENABLED: undefined });
  }
});

// ── API-068 ────────────────────────────────────────────────────────────────────────────────────────────────

test("API-068: /api/coey/interpret answers 409 for a mismatched schema_version, 413 over 16 KiB, and 429 on the 91st call in a minute", async () => {
  const interpret = await route("coey/interpret");
  const headers = freshUser();
  const send = (body) => call(interpret, "POST", req("/api/coey/interpret", { body, headers }));
  assert.equal((await send({ schema_version: -1, text: "x", request_id: "r", draft_revision: 0 })).status, 409);
  assert.equal((await send({ schema_version: -1, text: "x".repeat(17 * 1024) })).status, 413);
  for (let i = 3; i <= 90; i++) assert.equal((await send({ schema_version: -1 })).status, 409, `call ${i}`);
  assert.equal((await send({ schema_version: -1 })).status, 429);
  assert.deepEqual(fetchCalls, []);
});

// ── API-069 ────────────────────────────────────────────────────────────────────────────────────────────────

test("API-069: /api/coey/prepare-thought turns a fetch error or a model JSON parse error into a generic 502 without e.message", async () => {
  setEnv({ SARVAM_API_KEY: "sarvam-key-for-tests" });
  world.query = (ctx) => ({ data: ctx.single ? null : [], error: null });
  world.rpc = () => ({ data: [], error: null });
  const thought = await route("coey/prepare-thought");
  const body = { history: [{ role: "user", content: "Plan the launch review" }] };
  try {
    globalThis.fetch = async () => {
      throw new Error(`${SENTINEL} getaddrinfo ENOTFOUND api.sarvam.ai`);
    };
    const fetchFailure = await call(thought, "POST", req("/api/coey/prepare-thought", { body, headers: freshUser() }));
    globalThis.fetch = async () => Response.json({ choices: [{ finish_reason: "stop", message: { content: `${SENTINEL} this is not JSON` } }] });
    const parseFailure = await call(thought, "POST", req("/api/coey/prepare-thought", { body, headers: freshUser() }));
    for (const [label, res] of [["fetch error", fetchFailure], ["parse error", parseFailure]]) {
      assert.equal(res.status, 502, label);
      assert.ok(!(await res.text()).includes(SENTINEL), `${label}: the internal error message reaches the client (B-13)`);
    }
  } finally {
    setEnv({ SARVAM_API_KEY: undefined });
  }
});

test("API-069: /api/coey/prepare-thought turns a PostgREST error into a generic 502 without its message", async () => {
  world.query = () => ({ data: null, error: { message: `${SENTINEL} permission denied for table things`, code: "42501" } });
  world.rpc = () => ({ data: null, error: { message: `${SENTINEL} rpc failed` } });
  const res = await call(await route("coey/prepare-thought"), "POST", req("/api/coey/prepare-thought", { body: { history: [{ role: "user", content: "x" }] }, headers: freshUser() }));
  assert.equal(res.status, 502);
  assert.ok(!(await res.text()).includes(SENTINEL));
});

// ── API-070 ────────────────────────────────────────────────────────────────────────────────────────────────

const CONV = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const conversation = await route("coey/conversation");
const durable = () => setEnv({ KATALIST_COEY_CONVERSATION_ENABLED: "true", KATALIST_COEY_RETENTION_READY: "true" });
const notDurable = () => setEnv({ KATALIST_COEY_CONVERSATION_ENABLED: undefined, KATALIST_COEY_RETENTION_READY: undefined });
const convPost = (body, headers = freshUser()) => call(conversation, "POST", req("/api/coey/conversation", { body, headers }));
const convGet = (id, headers = freshUser()) => call(conversation, "GET", req(`/api/coey/conversation?id=${id}&context=work`, { method: "GET", headers }));

test("API-070: /api/coey/conversation returns 503 for GET, POST and DELETE when durable storage is disabled", async () => {
  notDurable();
  assert.equal((await convGet(CONV)).status, 503);
  assert.equal((await convPost({ id: CONV, context: "work", revision: 0, state: {} })).status, 503);
  assert.equal((await call(conversation, "DELETE", req(`/api/coey/conversation?id=${CONV}`, { method: "DELETE", headers: freshUser() }))).status, 503);
  assert.deepEqual(world.dataCalls(), []);
});

test("API-070: /api/coey/conversation returns 400 for an invalid id and 404 for another user's conversation", async () => {
  durable();
  try {
    assert.equal((await convGet("not-a-uuid")).status, 400);
    assert.equal((await convPost({ id: "not-a-uuid", context: "work", revision: 0, state: {} })).status, 400);
    world.query = (ctx) => {
      // RLS + the owner filter: the row belongs to someone else, so nothing comes back.
      assert.ok(ctx.filters.some(([op, col]) => op === "eq" && col === "owner_profile_id"));
      return { data: null, error: null };
    };
    assert.equal((await convGet(CONV)).status, 404);
  } finally {
    notDurable();
  }
});

test("API-070: /api/coey/conversation returns 409 on a revision conflict", async () => {
  durable();
  try {
    world.rpc = () => ({ data: null, error: { code: "40001", message: "stale revision" } });
    assert.equal((await convPost({ id: CONV, context: "work", revision: 3, state: { a: 1 } })).status, 409);
  } finally {
    notDurable();
  }
});

test("API-070: /api/coey/conversation returns 413 for a state over 64,000 characters", async () => {
  durable();
  try {
    world.rpc = () => ({ data: { revision: 1 }, error: null });
    const res = await convPost({ id: CONV, context: "work", revision: 0, state: { text: "x".repeat(64_100) } });
    assert.equal(res.status, 413, "an oversize state is a client error, not a 502 (B-25)");
  } finally {
    notDurable();
  }
});

test("API-070: the 21st /api/coey/conversation POST in a minute returns 429", async () => {
  durable();
  try {
    world.rpc = () => ({ data: { revision: 1 }, error: null });
    const headers = freshUser();
    for (let i = 1; i <= 20; i++) assert.equal((await convPost({ id: CONV, context: "work", revision: i, state: {} }, headers)).status, 200, `save ${i}`);
    assert.equal((await convPost({ id: CONV, context: "work", revision: 21, state: {} }, headers)).status, 429);
  } finally {
    notDurable();
  }
});

// ── API-071 ────────────────────────────────────────────────────────────────────────────────────────────────

test("API-071: /api/coey/reference-images with a query of 0 or more than 160 characters (or none) returns 400, not 502, and searches nothing", async () => {
  const images = await route("coey/reference-images");
  for (const body of [{ query: "" }, { query: "   " }, { query: "x".repeat(161) }, {}, { query: 42 }]) {
    const res = await call(images, "POST", req("/api/coey/reference-images", { body, headers: freshUser() }));
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 40));
  }
  assert.deepEqual(fetchCalls, []);
});

test("API-071: /api/coey/reference-images with a null JSON body returns 400, not 502", async () => {
  const res = await call(await route("coey/reference-images"), "POST", req("/api/coey/reference-images", { body: "null", headers: freshUser() }));
  assert.equal(res.status, 400);
});
