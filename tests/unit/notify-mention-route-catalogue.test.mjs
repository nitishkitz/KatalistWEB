import assert from "node:assert/strict";
import { mock, test, beforeEach } from "node:test";

/**
 * Catalogue 02 (Court and Things) MENT-006: /api/things/notify-mention with a
 * scripted admin client and a scripted FCM sender. No network, no database.
 */
const COMMENT = "33333333-3333-4333-8333-333333333333";
const THING = "11111111-1111-4111-8111-111111111111";

let world;
const reset = () => {
  world = {
    users: { "good-token": "profile-author", "other-token": "profile-other" },
    comment: { id: COMMENT, thing_id: THING, author_actor_id: "actor-author" },
    commentError: null,
    actors: { "actor-author": { profile_id: "profile-author" } },
    notifications: [
      { id: "n1", kind: "mention", profile_id: "profile-a", title: "Asha mentioned you", body: "@Bo look", payload: { source_id: COMMENT } },
      { id: "n2", kind: "mention", profile_id: "profile-b", title: "Asha mentioned you", body: "@Bo look", payload: { source_id: COMMENT } },
    ],
    tokens: [
      { profile_id: "profile-a", token: "tok-a" },
      { profile_id: "profile-b", token: "tok-b" },
    ],
    pushes: [],
    pushFails: false,
  };
};
reset();

function builder(table) {
  const state = { filters: [], patch: null, inIds: null };
  const run = () => {
    if (table === "thing_comments") return { data: world.commentError ? null : world.comment, error: world.commentError };
    if (table === "actors") {
      const id = state.filters.find(([c]) => c === "id")?.[1];
      return { data: world.actors[id] ?? null, error: null };
    }
    if (table === "notifications") {
      if (state.patch) {
        const id = state.filters.find(([c]) => c === "id")?.[1];
        const row = world.notifications.find((n) => n.id === id);
        const unclaimed = row && (row.payload?.pushed_at ?? null) === null;
        if (!row || !unclaimed) return { data: null, error: null };
        row.payload = state.patch.payload;
        return { data: { id: row.id }, error: null };
      }
      const source = state.filters.find(([c]) => c === "payload->>source_id")?.[1];
      const rows = world.notifications
        .filter((n) => n.kind === "mention" && n.payload?.source_id === source)
        .map((n) => ({ ...n, payload: { ...n.payload } }));
      return { data: rows, error: null };
    }
    if (table === "device_tokens") {
      return { data: world.tokens.filter((t) => state.inIds.includes(t.profile_id)), error: null };
    }
    return { data: null, error: null };
  };
  const q = {
    select: () => q,
    eq: (c, v) => (state.filters.push([c, v]), q),
    filter: () => q,
    in: (_c, ids) => ((state.inIds = ids), q),
    update: (patch) => ((state.patch = patch), q),
    maybeSingle: async () => run(),
    then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
  };
  return q;
}

mock.module("@tanstack/react-router", {
  namedExports: { createFileRoute: () => (options) => options },
});
mock.module("@/integrations/supabase/client.server", {
  namedExports: {
    supabaseAdmin: {
      auth: {
        getUser: async (token) => {
          const id = world.users[token];
          return id ? { data: { user: { id } }, error: null } : { data: { user: null }, error: { message: "bad jwt" } };
        },
      },
      from: (table) => builder(table),
    },
  },
});
mock.module("@/lib/fcm.server", {
  namedExports: {
    sendPush: async (tokens, notification, data) => {
      world.pushes.push({ tokens, notification, data });
      if (world.pushFails) throw new Error("FCM unavailable");
      return tokens.length;
    },
  },
});

const { Route } = await import("../../src/routes/api/things/notify-mention.ts");

const post = (body, token = "good-token") =>
  Route.server.handlers.POST({
    request: new Request("https://example.test/api/things/notify-mention", {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  });

beforeEach(reset);

test("MENT-006: 401 without a bearer token", async () => {
  const res = await post({ commentId: COMMENT }, null);
  assert.equal(res.status, 401);
  assert.deepEqual(world.pushes, []);
});

test("MENT-006: 401 with a bad bearer token", async () => {
  const res = await post({ commentId: COMMENT }, "forged-token");
  assert.equal(res.status, 401);
  assert.deepEqual(world.pushes, []);
});

test("MENT-006: 400 for a missing, malformed or non-uuid commentId", async () => {
  for (const body of [{}, { commentId: "not-a-uuid" }, "not json"]) {
    const res = await post(body);
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: "Valid commentId required" });
  }
  assert.deepEqual(world.pushes, []);
});

test("MENT-006: 404 for a comment that does not exist", async () => {
  world.comment = null;
  const res = await post({ commentId: COMMENT });
  assert.equal(res.status, 404);
  assert.deepEqual(world.pushes, []);
});

test("MENT-006: 403 when the caller did not write the comment", async () => {
  const res = await post({ commentId: COMMENT }, "other-token");
  assert.equal(res.status, 403);
  assert.deepEqual(world.pushes, []);
  assert.equal(world.notifications.every((n) => !n.payload.pushed_at), true, "a refused caller must not claim anything");
});

test("MENT-006: the author's call pushes every pending mention once and opens the Thing", async () => {
  const res = await post({ commentId: COMMENT });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { sent: 2 });
  assert.equal(world.pushes.length, 1);
  assert.deepEqual([...world.pushes[0].tokens].sort(), ["tok-a", "tok-b"]);
  assert.equal(world.pushes[0].data.url, `/?thing=${THING}`);
  assert.equal(world.pushes[0].data.kind, "mention");
});

test("MENT-006: a repeated call pushes nothing again (pushed_at claim)", async () => {
  await post({ commentId: COMMENT });
  const again = await post({ commentId: COMMENT });
  assert.deepEqual(await again.json(), { sent: 0 });
  assert.equal(world.pushes.length, 1);
});

test("MENT-006: two concurrent calls push each notification once in total", async () => {
  const [a, b] = await Promise.all([post({ commentId: COMMENT }), post({ commentId: COMMENT })]);
  const sent = (await a.json()).sent + (await b.json()).sent;
  assert.equal(sent, 2);
  const tokens = world.pushes.flatMap((p) => p.tokens).sort();
  assert.deepEqual(tokens, ["tok-a", "tok-b"]);
});

test("MENT-006: recipients without device tokens return sent: 0", async () => {
  world.tokens = [];
  const res = await post({ commentId: COMMENT });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { sent: 0 });
  assert.deepEqual(world.pushes, []);
});

test("MENT-006: a push that fails to send is not recorded as pushed, so a retry can still deliver it once", async () => {
  world.pushFails = true;
  await post({ commentId: COMMENT }).catch(() => null);
  world.pushFails = false;
  const retry = await post({ commentId: COMMENT });
  assert.equal(retry.status, 200);
  assert.deepEqual(await retry.json(), { sent: 2 }, "the failed delivery must remain claimable for a retry");
});
