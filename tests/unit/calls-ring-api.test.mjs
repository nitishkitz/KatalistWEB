import assert from "node:assert/strict";
import { mock, test, beforeEach } from "node:test";

/**
 * CALL-008 / CALL-009 (client side of the route): POST /api/calls/ring with
 * a scripted admin client, user client and FCM sender. The database
 * (ring_call) decides who is rung; the route only authenticates, looks up
 * the List, forwards the request and pushes to the returned recipients.
 */
let world;
const LIST = "11111111-1111-4111-8111-111111111111";
const reset = () => {
  process.env.SUPABASE_URL = "https://db.example.test";
  process.env.SUPABASE_PUBLISHABLE_KEY = "anon";
  world = {
    users: { good: "caller-1" },
    list: { id: LIST, name: "Clinic rollout", owner_profile_id: "caller-1", kind: "list" },
    caller: { display_name: "Riya", avatar_url: "https://x/riya.png" },
    tokens: [{ token: "tok-a" }, { token: "tok-b" }],
    ring: { data: ["p2", "p3"], error: null },
    rpcs: [],
    pushes: [],
    tokenQueryIds: null,
  };
};
reset();

mock.module("@tanstack/react-router", { namedExports: { createFileRoute: () => (opts) => opts } });
mock.module("@/integrations/supabase/client.server", {
  namedExports: {
    supabaseAdmin: {
      auth: { getUser: async (t) => ({ data: { user: world.users[t] ? { id: world.users[t] } : null } }) },
      from: (table) => {
        const q = {};
        q.select = () => q;
        q.eq = () => q;
        q.maybeSingle = async () => ({ data: table === "lists" ? world.list : table === "profiles" ? world.caller : null });
        q.in = async (_c, ids) => ((world.tokenQueryIds = ids), { data: world.tokens });
        return q;
      },
    },
  },
});
mock.module("@supabase/supabase-js", {
  namedExports: {
    createClient: (_u, _k, opts) => ({
      rpc: async (name, args) => (world.rpcs.push([name, args, opts.global.headers.Authorization]), world.ring),
    }),
  },
});
mock.module("@/lib/fcm.server", {
  namedExports: { sendPush: async (tokens, notification, data) => (world.pushes.push({ tokens, notification, data }), tokens.length) },
});

const { Route } = await import("@/routes/api/calls/ring");
const POST = Route.server.handlers.POST;

async function ring(body, token = "good") {
  const headers = new Headers({ "content-type": "application/json" });
  if (token) headers.set("authorization", `Bearer ${token}`);
  const request = new Request("http://localhost/api/calls/ring", {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const res = await POST({ request });
  return { status: res.status, json: await res.json() };
}
beforeEach(reset);

test("CALL-008: no Bearer token is 401 unauthorized", async () => {
  assert.deepEqual(await ring({ listId: LIST }, null), { status: 401, json: { error: "unauthorized" } });
});

test("CALL-008: invalid JSON or a missing listId is 400 listId required", async () => {
  assert.deepEqual(await ring("{not json"), { status: 400, json: { error: "listId required" } });
  assert.deepEqual(await ring({ memberIds: ["p2"] }), { status: 400, json: { error: "listId required" } });
});

test("CALL-008: an invalid token is 401", async () => {
  assert.equal((await ring({ listId: LIST }, "stale")).status, 401);
});

test("CALL-008: an unknown List is 404 not found", async () => {
  world.list = null;
  assert.deepEqual(await ring({ listId: LIST }), { status: 404, json: { error: "not found" } });
});

test("CALL-008: missing Supabase env is 500 not configured", async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.VITE_SUPABASE_URL;
  assert.deepEqual(await ring({ listId: LIST }), { status: 500, json: { error: "not configured" } });
});

test("CALL-008: a ring_call 'not found' error is 404 and any other error 500, both 'could not start the call'", async () => {
  world.ring = { data: null, error: { message: "conversation not found" } };
  assert.deepEqual(await ring({ listId: LIST }), { status: 404, json: { error: "could not start the call" } });
  world.ring = { data: null, error: { message: "too many people to ring at once" } };
  assert.deepEqual(await ring({ listId: LIST }), { status: 500, json: { error: "could not start the call" } });
});

test("CALL-008: nobody eligible answers sent 0 rung 0 and pushes nothing", async () => {
  world.ring = { data: [], error: null };
  assert.deepEqual(await ring({ listId: LIST, memberIds: ["p2"] }), { status: 200, json: { sent: 0, rung: 0 } });
  assert.equal(world.pushes.length, 0);
});

test("CALL-008: ring_call runs as the caller with at most 50 string ids and a normalised call type", async () => {
  const ids = Array.from({ length: 60 }, (_, i) => `p${i}`);
  await ring({ listId: LIST, memberIds: [...ids, 7, null], callType: "video" });
  const [name, args, authz] = world.rpcs[0];
  assert.equal(name, "ring_call");
  assert.equal(authz, "Bearer good");
  assert.equal(args.p_list_id, LIST);
  assert.equal(args.p_recipients.length, 50);
  assert.ok(args.p_recipients.every((id) => typeof id === "string"));
  assert.equal(args.p_call_type, "video");
  await ring({ listId: LIST, callType: "hologram" });
  assert.equal(world.rpcs[1][1].p_call_type, null);
});

test("CALL-008: success pushes 'Incoming call' to the recipients' devices with the List route and call data", async () => {
  const r = await ring({ listId: LIST, memberIds: ["p2", "p3"], callType: "audio" });
  assert.deepEqual(r, { status: 200, json: { sent: 2, rung: 2 } });
  assert.deepEqual(world.tokenQueryIds, ["p2", "p3"]);
  const push = world.pushes[0];
  assert.deepEqual(push.tokens, ["tok-a", "tok-b"]);
  assert.deepEqual(push.notification, { title: "Incoming call", body: "Riya started a call in Clinic rollout" });
  assert.equal(push.data.url, `/lists/${LIST}`);
  assert.equal(push.data.kind, "incoming_call");
  assert.equal(push.data.hub, "0");
  assert.equal(push.data.callType, "audio");
  assert.equal(push.data.listKind, "list");
  assert.equal(push.data.fromUserId, "caller-1");
});

test("CALL-008: a DM ring routes the push to /team/<id>", async () => {
  world.list = { ...world.list, kind: "dm" };
  await ring({ listId: LIST });
  assert.equal(world.pushes[0].data.url, `/team/${LIST}`);
  assert.equal(world.pushes[0].data.hub, "1");
});

test("CALL-011: a caller who rings the same conversation many times in a row is rate-limited", async () => {
  const statuses = [];
  for (let i = 0; i < 20; i++) statuses.push((await ring({ listId: LIST, memberIds: ["p2"] })).status);
  assert.ok(statuses.includes(429), `expected a 429 after repeated rings, got ${[...new Set(statuses)].join(",")}`);
});
