// Catalogue 04 · NUDGE-037..041 and HUB-044..045. Route tests for
// POST /api/nudges/notify and POST /api/hub/notify-message with a fake
// service-role client and a fake FCM sender.
import assert from "node:assert/strict";
import { test, mock, beforeEach } from "node:test";
import { fakeSupabase, eqValue } from "../support/fake-supabase-client.mjs";

let admin = fakeSupabase();
const pushes = [];
mock.module("@tanstack/react-router", { namedExports: { createFileRoute: () => (config) => config } });
mock.module("@/integrations/supabase/client.server", {
  namedExports: { supabaseAdmin: new Proxy({}, { get: (_, key) => admin[key] }) },
});
mock.module("@/lib/fcm.server", {
  namedExports: {
    sendPush: async (tokens, notification, data) => { pushes.push({ tokens, notification, data }); return tokens.length; },
  },
});
const { Route: nudgeNotify } = await import("../../src/routes/api/nudges/notify.ts");
const { Route: hubNotify } = await import("../../src/routes/api/hub/notify-message.ts");

beforeEach(() => { pushes.length = 0; admin = fakeSupabase(); });

const OWNER = "11111111-1111-4111-8111-111111111111";
const OWNER_ACTOR = "11111111-0000-4000-8000-000000000001";
const ASSIGNEE = "22222222-2222-4222-8222-222222222222";
const ASSIGNEE_ACTOR = "22222222-0000-4000-8000-000000000002";
const THING = "33333333-3333-4333-8333-333333333333";

function post(route, body, token = "user-token") {
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  return route.server.handlers.POST({ request: new Request("https://example.test/api", { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) }) });
}

function nudgeWorld({ uid = OWNER, thing = { id: THING, title: "Send the deck", current_assignee_actor_id: ASSIGNEE_ACTOR, owner_actor_id: OWNER_ACTOR }, recentNudges = [], assigneeProfile = ASSIGNEE } = {}) {
  return fakeSupabase({
    auth: { getUser: (token) => (token === "user-token" ? { data: { user: { id: uid } } } : { data: { user: null } }) },
    tables: {
      things: () => ({ data: thing ? [thing] : [] }),
      actors: (q) => {
        const profile = eqValue(q, "profile_id");
        if (profile === OWNER) return { data: [{ id: OWNER_ACTOR }] };
        if (profile === ASSIGNEE) return { data: [{ id: ASSIGNEE_ACTOR }] };
        if (eqValue(q, "id") === ASSIGNEE_ACTOR) return { data: assigneeProfile ? [{ profile_id: assigneeProfile }] : [] };
        if (eqValue(q, "id") === OWNER_ACTOR) return { data: [{ profile_id: OWNER }] };
        return { data: [] };
      },
      profiles: () => ({ data: [{ display_name: "Priya" }] }),
      device_tokens: () => ({ data: [{ token: "assignee-device" }] }),
      nudges: () => ({ data: recentNudges }),
    },
  });
}

test("NUDGE-038: /api/nudges/notify refuses a missing bearer (401), a missing thingId (400), an unknown Thing (404) and a caller who is not the owner (403)", async () => {
  admin = nudgeWorld();
  assert.equal((await post(nudgeNotify, { thingId: THING }, null)).status, 401);
  assert.equal((await post(nudgeNotify, {})).status, 400);
  assert.equal((await post(nudgeNotify, "{not json")).status, 400);
  assert.equal((await post(nudgeNotify, { thingId: THING }, "bad-token")).status, 401);
  admin = nudgeWorld({ thing: null });
  assert.equal((await post(nudgeNotify, { thingId: THING })).status, 404);
  admin = nudgeWorld({ uid: ASSIGNEE });
  const forbidden = await post(nudgeNotify, { thingId: THING });
  assert.equal(forbidden.status, 403);
  assert.deepEqual(await forbidden.json(), { error: "forbidden" });
  assert.equal(pushes.length, 0);
});

test("NUDGE-039: an assignee without a profile, or the caller themself, gets {sent:0}; otherwise one 'Coey' push of at most 140 characters goes to the assignee's tokens", async () => {
  admin = nudgeWorld({ assigneeProfile: null });
  assert.deepEqual(await (await post(nudgeNotify, { thingId: THING })).json(), { sent: 0 });
  admin = nudgeWorld({ assigneeProfile: OWNER });
  assert.deepEqual(await (await post(nudgeNotify, { thingId: THING })).json(), { sent: 0 });
  assert.equal(pushes.length, 0);

  const recent = [{ id: "n1", thing_id: THING, from_actor_id: OWNER_ACTOR, to_actor_id: ASSIGNEE_ACTOR, created_at: new Date().toISOString() }];
  admin = nudgeWorld({ recentNudges: recent, thing: { id: THING, title: "T".repeat(300), current_assignee_actor_id: ASSIGNEE_ACTOR, owner_actor_id: OWNER_ACTOR } });
  const body = await (await post(nudgeNotify, { thingId: THING })).json();
  assert.equal(body.sent, 1);
  assert.equal(pushes.length, 1);
  assert.deepEqual(pushes[0].tokens, ["assignee-device"]);
  assert.equal(pushes[0].notification.title, "Coey");
  assert.ok(pushes[0].notification.body.endsWith(" just yawned. Pick it up?"));
  assert.equal(pushes[0].notification.body.length, 140);
  assert.equal(pushes[0].data.kind, "nudge");
});

test("NUDGE-040: an owner who calls /api/nudges/notify with no nudge just recorded sends no push", async () => {
  admin = nudgeWorld({ recentNudges: [] });
  for (let i = 0; i < 5; i += 1) await post(nudgeNotify, { thingId: THING });
  assert.equal(pushes.length, 0, `expected no push without a recorded nudge, got ${pushes.length}`);
});

test("NUDGE-041: a nudge push opens a real web route for the Court (/), not /court", async () => {
  const recent = [{ id: "n2", thing_id: THING, from_actor_id: OWNER_ACTOR, to_actor_id: ASSIGNEE_ACTOR, created_at: new Date().toISOString() }];
  admin = nudgeWorld({ recentNudges: recent });
  await post(nudgeNotify, { thingId: THING });
  assert.equal(pushes.length, 1);
  assert.notEqual(pushes[0].data.url, "/court");
  assert.match(pushes[0].data.url, /^\/(\?thing=[0-9a-f-]+)?$/);
});

// ------------------------------------------------------- hub notify ------

const LIST = "44444444-4444-4444-8444-444444444444";
const MSG = "55555555-5555-4555-8555-555555555555";
const OTHER = "66666666-6666-4666-8666-666666666666";
const STRANGER = "77777777-7777-4777-8777-777777777777";

function hubWorld({ uid = OWNER, list = { id: LIST, name: "Design crew", owner_profile_id: OWNER, kind: "group" }, members = [ASSIGNEE, OTHER], message, errors = {}, claim = true, tokens } = {}) {
  const msg = message === undefined ? { id: MSG, list_id: LIST, author_profile_id: OWNER, body: "Ship it @Ravi", kind: "message", attachment: null, mentioned_profile_ids: [ASSIGNEE] } : message;
  return fakeSupabase({
    auth: { getUser: (token) => (token === "user-token" ? { data: { user: { id: uid } } } : { data: { user: null } }) },
    tables: {
      lists: () => (errors.list ? { data: null, error: { message: "x" } } : { data: list ? [list] : [] }),
      list_members: () => (errors.members ? { data: null, error: { message: "x" } } : { data: members.map((profile_id) => ({ profile_id })) }),
      list_messages: () => (errors.message ? { data: null, error: { message: "x" } } : { data: msg ? [msg] : [] }),
      profiles: () => ({ data: [{ display_name: "Priya", avatar_url: "https://img.example/priya.jpg" }] }),
      device_tokens: () => (errors.tokens ? { data: null, error: { message: "x" } } : { data: tokens ?? [{ profile_id: ASSIGNEE, token: "tok-ravi" }, { profile_id: OTHER, token: "tok-other" }] }),
    },
    rpc: { claim_list_message_push: () => (errors.claim ? { data: null, error: { message: "x" } } : { data: claim, error: null }) },
  });
}

test("HUB-044: notify-message checks bearer, ids, session, List, membership, message and authorship in order", async () => {
  admin = hubWorld();
  assert.equal((await post(hubNotify, { listId: LIST, messageId: MSG }, null)).status, 401);
  assert.equal((await post(hubNotify, { listId: "nope", messageId: MSG })).status, 400);
  assert.equal((await post(hubNotify, { listId: LIST, messageId: MSG }, "bad-token")).status, 401);
  admin = hubWorld({ list: null });
  assert.equal((await post(hubNotify, { listId: LIST, messageId: MSG })).status, 404);
  admin = hubWorld({ uid: STRANGER });
  assert.equal((await post(hubNotify, { listId: LIST, messageId: MSG })).status, 403);
  admin = hubWorld({ message: null });
  assert.equal((await post(hubNotify, { listId: LIST, messageId: MSG })).status, 404);
  admin = hubWorld({ uid: ASSIGNEE });
  assert.equal((await post(hubNotify, { listId: LIST, messageId: MSG })).status, 403, "a member cannot push someone else's message");
  admin = hubWorld({ message: { id: MSG, list_id: LIST, author_profile_id: OWNER, body: "started a call", kind: "system", attachment: null, mentioned_profile_ids: [] } });
  assert.equal((await post(hubNotify, { listId: LIST, messageId: MSG })).status, 403, "system messages are never pushed");
  for (const key of ["list", "members", "message", "tokens"]) {
    admin = hubWorld({ errors: { [key]: true } });
    assert.equal((await post(hubNotify, { listId: LIST, messageId: MSG })).status, 503, `${key} lookup failure`);
  }
  assert.equal(pushes.length, 0);
});

test("HUB-045: a group message pushes 'mentioned you' to mentioned members and '<sender>: <preview>' to the rest, linking to /team/<id>", async () => {
  admin = hubWorld();
  const body = await (await post(hubNotify, { listId: LIST, messageId: MSG })).json();
  assert.equal(body.sent, 2);
  const mention = pushes.find((p) => p.data.kind === "mention");
  const message = pushes.find((p) => p.data.kind === "message");
  assert.deepEqual(mention.tokens, ["tok-ravi"]);
  assert.equal(mention.notification.title, "Priya mentioned you");
  assert.deepEqual(message.tokens, ["tok-other"]);
  assert.equal(message.notification.title, "Design crew");
  assert.equal(message.notification.body, "Priya: Ship it @Ravi");
  assert.equal(message.data.url, `/team/${LIST}`);
  // The Android app draws these with the sender's photo (see nativeAvatarPush).
  for (const push of [mention, message]) {
    assert.equal(push.data.fromName, "Priya");
    assert.equal(push.data.fromAvatarUrl, "https://img.example/priya.jpg");
  }
});

test("HUB-045: a DM uses the sender as the title; a task List links to /lists/<id>; bodies are cut to 140 characters", async () => {
  admin = hubWorld({ list: { id: LIST, name: "Ravi", owner_profile_id: OWNER, kind: "dm" }, members: [OTHER], message: { id: MSG, list_id: LIST, author_profile_id: OWNER, body: "x".repeat(400), kind: "message", attachment: null, mentioned_profile_ids: [] } });
  await post(hubNotify, { listId: LIST, messageId: MSG });
  assert.equal(pushes[0].notification.title, "Priya");
  assert.equal(pushes[0].notification.body.length, 140);
  assert.equal(pushes[0].data.url, `/team/${LIST}`);
  pushes.length = 0;
  admin = hubWorld({ list: { id: LIST, name: "Launch", owner_profile_id: OWNER, kind: "task" }, members: [OTHER], message: { id: MSG, list_id: LIST, author_profile_id: OWNER, body: "", kind: "message", attachment: { name: "a.pdf" }, mentioned_profile_ids: [] } });
  await post(hubNotify, { listId: LIST, messageId: MSG });
  assert.equal(pushes[0].data.url, `/lists/${LIST}`);
  assert.equal(pushes[0].notification.body, "Priya: 📎 attachment");
});

test("HUB-045: a message is pushed once; a second call returns {sent:0, alreadyClaimed:true} and a claim error returns 503", async () => {
  admin = hubWorld({ claim: false });
  assert.deepEqual(await (await post(hubNotify, { listId: LIST, messageId: MSG })).json(), { sent: 0, alreadyClaimed: true });
  assert.equal(pushes.length, 0);
  admin = hubWorld({ errors: { claim: true } });
  assert.equal((await post(hubNotify, { listId: LIST, messageId: MSG })).status, 503);
});
