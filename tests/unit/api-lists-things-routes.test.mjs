import assert from "node:assert/strict";
import { test, beforeEach, after } from "node:test";
import {
  BASE_ENV,
  GOOD_TOKEN,
  OTHER_ID,
  USER_ID,
  bearer,
  bodyText,
  call,
  createWorld,
  installRouteMocks,
  matches,
  req,
  restoreEnv,
  setEnv,
} from "../support/api-route-fakes.mjs";

/**
 * Catalogue 05, section B5: authentication and validation of the Lists, Buckets, Things, people, nudge, Hub and
 * call routes. The real route modules, the real h3 adapter (fromH3) and the real require-user run; only Supabase
 * and Firebase are scripted. A failing test here describes a product defect (see the catalogue's B-xx table).
 */
const world = createWorld();
installRouteMocks(world);
setEnv({ ...BASE_ENV, VITE_KATALIST_DEMO_MODE: undefined, KATALIST_DEMO_MODE: undefined });
after(restoreEnv);
beforeEach(() => world.reset());

const route = async (p) => (await import(`../../src/routes/api/${p}.ts`)).Route;
const addItem = await route("buckets/add-item");
const addMember = await route("lists/add-member");
const changeRole = await route("lists/change-role");
const removeMember = await route("lists/remove-member");
const resolveNames = await route("lists/resolve-names");
const directory = await route("people/directory");
const completeAttachment = await route("things/complete-attachment");
const signAttachments = await route("things/sign-attachments");
const reopen = await route("things/reopen");
const notifyMention = await route("things/notify-mention");
const nudgesNotify = await route("nudges/notify");
const hubNotify = await route("hub/notify-message");
const ring = await route("calls/ring");

const LIST = "11111111-1111-4111-8111-111111111111";
const THING = "22222222-2222-4222-8222-222222222222";
const BUCKET = "33333333-3333-4333-8333-333333333333";
const PERSON = "44444444-4444-4444-8444-444444444444";
const MY_ACTOR = "55555555-5555-4555-8555-555555555555";
const OTHER_ACTOR = "66666666-6666-4666-8666-666666666666";
const ATTACHMENT = "77777777-7777-4777-8777-777777777777";
const MESSAGE = "88888888-8888-4888-8888-888888888888";
const COMMENT = "99999999-9999-4999-8999-999999999999";
const RAW = "RAW_DB_TEXT_SENTINEL";

const post = (Route, path, body, headers = bearer()) => call(Route, "POST", req(path, { body, headers }));
const adminCalls = () => world.log.filter((e) => e.role === "admin" && e.kind !== "getUser");

// ── API-090 ────────────────────────────────────────────────────────────────────────────────────────────────

test("API-090: /api/buckets/add-item without bucketId, or without both thingId and listId, returns 400 and calls no RPC", async () => {
  for (const body of [{ thingId: THING }, { bucketId: BUCKET }, {}]) {
    const res = await post(addItem, "/api/buckets/add-item", body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  assert.equal(world.log.filter((e) => e.kind === "rpc").length, 0);
});

test("API-090: /api/buckets/add-item maps an add_to_bucket error to 403 without the raw database message", async () => {
  world.rpc = () => ({ data: null, error: { message: `${RAW}: bucket owned by someone else` } });
  const res = await post(addItem, "/api/buckets/add-item", { bucketId: BUCKET, thingId: THING });
  assert.equal(res.status, 403);
  assert.ok(!(await bodyText(res)).includes(RAW), "the RPC's raw message must not reach the client");
});

// ── API-091 / DEMO-007 ─────────────────────────────────────────────────────────────────────────────────────

test("API-091 DEMO-007: add-member with a personId that matches a demo persona only by substring makes no service-role lookup or createUser in a non-demo deployment, and returns 404", async () => {
  // The caller can see nobody called "a": the scoped lookups all come back empty.
  world.query = () => ({ data: null, error: null });
  const res = await post(addMember, "/api/lists/add-member", { listId: LIST, personId: "a" });
  assert.deepEqual(adminCalls(), [], "no service-role query and no auth.admin.createUser");
  assert.equal(world.log.filter((e) => e.kind === "createUser").length, 0);
  assert.equal(res.status, 404);
});

// ── API-092 ────────────────────────────────────────────────────────────────────────────────────────────────

const memberRoutes = [
  ["add-member", addMember, "add_list_member"],
  ["change-role", changeRole, "change_list_role"],
  ["remove-member", removeMember, "remove_list_member"],
];

for (const [name, Route] of memberRoutes) {
  test(`API-092: /api/lists/${name} with a missing listId or personId returns 400`, async () => {
    assert.equal((await post(Route, `/api/lists/${name}`, { listId: LIST })).status, 400);
    assert.equal((await post(Route, `/api/lists/${name}`, { personId: PERSON })).status, 400);
    assert.equal(world.log.filter((e) => e.kind === "rpc").length, 0);
  });
}

for (const [name, Route, rpcName] of memberRoutes) {
  test(`API-092: /api/lists/${name} from a non-owner returns 403 without the RPC's raw text`, async () => {
    world.query = (ctx) => (ctx.table === "actors" ? { data: { id: PERSON, profile_id: OTHER_ID }, error: null } : { data: null, error: null });
    world.rpc = ({ name: n }) => (n === rpcName ? { data: null, error: { message: `${RAW} only the List Owner may change members` } } : { data: null, error: null });
    const res = await post(Route, `/api/lists/${name}`, { listId: LIST, personId: PERSON });
    assert.equal(res.status, 403);
    assert.ok(!(await bodyText(res)).includes(RAW), "the RPC's raw message must not reach the client");
  });
}

// ── API-093 ────────────────────────────────────────────────────────────────────────────────────────────────

test("API-093: /api/lists/resolve-names with listIds that is not an array returns 400 (not a 500 TypeError)", async () => {
  for (const listIds of ["not-an-array", 42, { a: 1 }]) {
    const res = await post(resolveNames, "/api/lists/resolve-names", { listIds });
    assert.equal(res.status, 400, JSON.stringify(listIds));
  }
});

test("API-093: /api/lists/resolve-names with more than 500 ids returns 400 before any read", async () => {
  const listIds = Array.from({ length: 501 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
  const res = await post(resolveNames, "/api/lists/resolve-names", { listIds });
  assert.equal(res.status, 400);
  assert.equal(world.log.filter((e) => e.kind === "query").length, 0);
});

test("API-093: /api/lists/resolve-names does not answer a database error with 200 {ok:false, error}", async () => {
  world.query = () => ({ data: null, error: { message: RAW } });
  const res = await post(resolveNames, "/api/lists/resolve-names", { listIds: [LIST] });
  assert.notEqual(res.status, 200, "a failed read must not be reported as a successful response");
  assert.ok(!(await bodyText(res)).includes(RAW));
});

// ── API-094 ────────────────────────────────────────────────────────────────────────────────────────────────

test("API-094: /api/people/directory returns only the caller's list_visible_identities rows, read as the caller, with email for self only", async () => {
  world.rpc = ({ name, role, token }) => {
    assert.equal(name, "list_visible_identities");
    assert.equal(role, "user");
    assert.equal(token, GOOD_TOKEN);
    return {
      data: [
        { profile_id: USER_ID, actor_id: MY_ACTOR, display_name: "Me", avatar_url: null, email: "me@example.test", connected: false },
        { profile_id: OTHER_ID, actor_id: null, display_name: "Friend", avatar_url: null, email: null, connected: true },
      ],
      error: null,
    };
  };
  const res = await call(directory, "GET", req("/api/people/directory", { method: "GET", headers: bearer() }));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.people.map((p) => p.id), [USER_ID, OTHER_ID]);
  assert.equal(body.people.find((p) => p.id === USER_ID).email, "me@example.test");
  assert.equal(body.people.find((p) => p.id === OTHER_ID).email, null);
  assert.deepEqual(adminCalls(), [], "the directory never reads with the service role");
  assert.deepEqual(world.log.filter((e) => e.kind === "query"), [], "no table is read directly");
});

// ── API-095 ────────────────────────────────────────────────────────────────────────────────────────────────

function attachmentWorld(attachment) {
  world.query = (ctx) => {
    if (ctx.table === "actors") return { data: { id: MY_ACTOR }, error: null };
    if (ctx.table === "thing_attachments") return { data: attachment, error: null };
    return { data: null, error: null };
  };
}
const pendingAttachment = (extra = {}) => ({
  id: ATTACHMENT,
  uploaded_by_actor_id: MY_ACTOR,
  staging_key: `staging/${USER_ID}/c1/a.png`,
  storage_key: `things/${THING}/a.png`,
  status: "pending",
  ...extra,
});
const completeBody = (a) => ({ attachmentId: ATTACHMENT, stagingKey: a.staging_key, storageKey: a.storage_key });

test("API-095: /api/things/complete-attachment from someone other than the uploader returns 403 and moves nothing", async () => {
  const a = pendingAttachment({ uploaded_by_actor_id: OTHER_ACTOR });
  attachmentWorld(a);
  const res = await post(completeAttachment, "/api/things/complete-attachment", completeBody(a));
  assert.equal(res.status, 403);
  assert.equal(world.log.filter((e) => e.kind === "storage").length, 0);
});

test("API-095: /api/things/complete-attachment with a staging or storage key that differs from the database returns 400", async () => {
  const a = pendingAttachment();
  attachmentWorld(a);
  for (const patch of [{ stagingKey: `staging/${USER_ID}/other.png` }, { storageKey: `things/${THING}/other.png` }]) {
    const res = await post(completeAttachment, "/api/things/complete-attachment", { ...completeBody(a), ...patch });
    assert.equal(res.status, 400, JSON.stringify(patch));
  }
  assert.equal(world.log.filter((e) => e.kind === "storage").length, 0);
});

test("API-095: a /api/things/complete-attachment storage failure is a 500 that does not echo the storage message", async () => {
  const a = pendingAttachment();
  attachmentWorld(a);
  world.storage = () => ({ data: null, error: { message: `${RAW} bucket thing-attachments object missing` } });
  const res = await post(completeAttachment, "/api/things/complete-attachment", completeBody(a));
  assert.equal(res.status, 500);
  assert.ok(!(await bodyText(res)).includes(RAW), "storage text must not reach the client");
});

test("API-095: a /api/things/complete-attachment RPC failure is a 500 that does not echo the RPC message", async () => {
  const a = pendingAttachment();
  attachmentWorld(a);
  world.rpc = () => ({ data: null, error: { message: `${RAW} complete_thing_attachment: no storage object` } });
  const res = await post(completeAttachment, "/api/things/complete-attachment", completeBody(a));
  assert.equal(res.status, 500);
  assert.ok(!(await bodyText(res)).includes(RAW), "RPC text must not reach the client");
});

// ── API-096 ────────────────────────────────────────────────────────────────────────────────────────────────

function signingWorld(visible) {
  world.query = (ctx) => {
    if (ctx.table !== "thing_attachments") return { data: null, error: null };
    assert.equal(ctx.role, "user", "visibility is decided by the caller's RLS-scoped read");
    const requested = ctx.filters.find(([op, col]) => op === "in" && col === "storage_key")[2];
    return { data: requested.filter((p) => visible.includes(p)).map((storage_key) => ({ storage_key })), error: null };
  };
  world.storage = ({ args }) => ({ data: args[0].map((p) => ({ path: p, signedUrl: `https://signed.example.test/${p}` })), error: null });
}

test("API-096: /api/things/sign-attachments refuses paths beyond 100, signs only Things the caller can see, and URLs live 3,600 s", async () => {
  const paths = Array.from({ length: 150 }, (_, i) => `things/${THING}/f${i}.png`);
  const hidden = `things/${THING}/f3.png`;
  signingWorld(paths.filter((p) => p !== hidden));
  const res = await post(signAttachments, "/api/things/sign-attachments", { paths });
  assert.equal(res.status, 200);
  const { urls } = await res.json();
  const rlsRead = world.log.find((e) => e.kind === "query" && e.table === "thing_attachments");
  const requested = rlsRead.filters.find(([op]) => op === "in")[2];
  assert.ok(requested.length <= 100, "at most 100 paths reach the read");
  assert.ok(rlsRead.filters.some(([op, col, val]) => op === "eq" && col === "status" && val === "ready"));
  const signing = world.log.filter((e) => e.kind === "storage");
  assert.equal(signing.length, 1);
  assert.equal(signing[0].method, "createSignedUrls");
  assert.equal(signing[0].args[1], 3600);
  assert.ok(signing[0].args[0].length <= 100);
  assert.ok(!(hidden in urls), "a path the caller cannot see is never signed");
  for (const p of paths.slice(100)) assert.ok(!(p in urls), `path beyond the limit must be refused: ${p}`);
});

test("API-096: /api/things/sign-attachments refuses a path outside things/ and signs nothing", async () => {
  signingWorld([`things/${THING}/a.png`, `staging/${OTHER_ID}/x.png`]);
  const res = await post(signAttachments, "/api/things/sign-attachments", { paths: [`things/${THING}/a.png`, `staging/${OTHER_ID}/x.png`] });
  assert.equal(res.status, 400);
  assert.equal(world.log.filter((e) => e.kind === "storage").length, 0);
});

// ── API-097 ────────────────────────────────────────────────────────────────────────────────────────────────

// Reopen runs through the reopen_thing RPC on the caller's own session, never through an admin-client update (T-9).
function reopenWorld(thing, reopened = { data: { id: THING, work_status: "not_started" }, error: null }) {
  world.query = (ctx) => {
    if (ctx.table === "actors") return { data: { id: MY_ACTOR }, error: null };
    if (ctx.table === "things" && ctx.op === "select") return { data: thing, error: null };
    return { data: null, error: null };
  };
  world.rpc = ({ name }) => (name === "reopen_thing" ? reopened : { data: null, error: null });
}
const reopenCalls = () => world.log.filter((e) => e.kind === "rpc" && e.name === "reopen_thing");

test("API-097: /api/things/reopen from a non-owner returns 403 and writes nothing", async () => {
  reopenWorld({ id: THING, owner_actor_id: OTHER_ACTOR, work_status: "cancelled" });
  const res = await post(reopen, "/api/things/reopen", { thingId: THING });
  assert.equal(res.status, 403);
  assert.equal(world.log.filter((e) => e.op === "update").length, 0);
  assert.equal(reopenCalls().length, 0);
});

test("API-097: /api/things/reopen for an unknown Thing returns 404", async () => {
  reopenWorld(null);
  assert.equal((await post(reopen, "/api/things/reopen", { thingId: THING })).status, 404);
  assert.equal(reopenCalls().length, 0);
});

test("API-097: /api/things/reopen of a cancelled Thing that the database refuses has a defined, neutral outcome (no raw trigger text)", async () => {
  reopenWorld(
    { id: THING, owner_actor_id: MY_ACTOR, work_status: "cancelled" },
    { data: null, error: { message: `${RAW} this Thing is cancelled and can no longer change` } },
  );
  const res = await post(reopen, "/api/things/reopen", { thingId: THING });
  assert.ok(res.status >= 400, "a refused reopen is not reported as success");
  assert.ok(!(await bodyText(res)).includes(RAW), "the transition trigger's raw text must not reach the client");
  assert.equal(reopenCalls().length, 1, "the reopen goes through the RPC");
});

// ── API-098 ────────────────────────────────────────────────────────────────────────────────────────────────

function mentionWorld({ authorProfile = USER_ID } = {}) {
  const notifications = [
    { id: "n1", profile_id: OTHER_ID, title: "Me mentioned you", body: "hi", payload: { source_id: COMMENT } },
    { id: "n2", profile_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", title: "Me mentioned you", body: "hi", payload: { source_id: COMMENT } },
  ];
  world.query = (ctx) => {
    if (ctx.table === "thing_comments") return { data: { id: COMMENT, thing_id: THING, author_actor_id: MY_ACTOR }, error: null };
    if (ctx.table === "actors") return { data: { profile_id: authorProfile }, error: null };
    if (ctx.table === "notifications" && ctx.op === "select") return { data: notifications.map((n) => ({ ...n, payload: { ...n.payload } })), error: null };
    if (ctx.table === "notifications" && ctx.op === "update") {
      // Atomic claim: the conditional update matches only while payload->>pushed_at is null.
      const id = ctx.filters.find(([op, col]) => op === "eq" && col === "id")[2];
      const row = notifications.find((n) => n.id === id);
      if (row.payload.pushed_at) return { data: null, error: null };
      row.payload = ctx.payload.payload;
      return { data: { id }, error: null };
    }
    if (ctx.table === "device_tokens") return { data: [{ token: "tok-a" }], error: null };
    return { data: null, error: null };
  };
}

test("API-098: /api/things/notify-mention for a comment the caller did not author returns 403 and pushes nothing", async () => {
  mentionWorld({ authorProfile: OTHER_ID });
  const res = await post(notifyMention, "/api/things/notify-mention", { commentId: COMMENT });
  assert.equal(res.status, 403);
  assert.equal(world.pushes.length, 0);
});

test("API-098: /api/things/notify-mention pushes each mention at most once across repeated calls (pushed_at claim)", async () => {
  mentionWorld();
  const first = await post(notifyMention, "/api/things/notify-mention", { commentId: COMMENT });
  const second = await post(notifyMention, "/api/things/notify-mention", { commentId: COMMENT });
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(world.pushes.length, 1, "the second call finds every mention already claimed");
  assert.deepEqual((await second.json()).sent, 0);
});

// ── API-099 ────────────────────────────────────────────────────────────────────────────────────────────────

function nudgeWorld({ owner = MY_ACTOR, recordedNudge = null } = {}) {
  world.query = (ctx) => {
    if (ctx.table === "things") return { data: { id: THING, title: "Ship it", current_assignee_actor_id: OTHER_ACTOR, owner_actor_id: owner }, error: null };
    if (ctx.table === "actors" && matches({ profile_id: USER_ID }, ctx.filters)) return { data: { id: MY_ACTOR }, error: null };
    if (ctx.table === "actors") return { data: { profile_id: OTHER_ID }, error: null };
    if (ctx.table === "profiles") return { data: { display_name: "Me" }, error: null };
    if (ctx.table === "device_tokens") return { data: [{ token: "tok-b" }], error: null };
    if (ctx.table === "nudges" || ctx.table === "thing_nudge_state") return { data: recordedNudge, error: null };
    return { data: null, error: null };
  };
}

test("API-099: /api/nudges/notify from someone who is not the owner returns 403 and pushes nothing", async () => {
  nudgeWorld({ owner: OTHER_ACTOR });
  const res = await post(nudgesNotify, "/api/nudges/notify", { thingId: THING });
  assert.equal(res.status, 403);
  assert.equal(world.pushes.length, 0);
});

test("API-099: /api/nudges/notify sends no push when no nudge_thing was recorded in the cooldown window", async () => {
  nudgeWorld({ recordedNudge: null });
  const res = await post(nudgesNotify, "/api/nudges/notify", { thingId: THING });
  assert.ok(res.status < 500);
  assert.equal(world.pushes.length, 0, "a push without a recorded nudge bypasses cooldown, caps and quiet hours (B-06)");
});

// ── API-100 ────────────────────────────────────────────────────────────────────────────────────────────────

function hubWorld(message, { claims = [true, false] } = {}) {
  let claim = 0;
  world.query = (ctx) => {
    if (ctx.table === "lists") return { data: { id: LIST, name: "Team", owner_profile_id: USER_ID, kind: "group" }, error: null };
    if (ctx.table === "list_members") return { data: [{ profile_id: OTHER_ID }], error: null };
    if (ctx.table === "list_messages") return { data: message && matches(message, ctx.filters) ? message : null, error: null };
    if (ctx.table === "profiles") return { data: { display_name: "Me" }, error: null };
    if (ctx.table === "device_tokens") return { data: [{ token: "tok-b", profile_id: OTHER_ID }], error: null };
    return { data: null, error: null };
  };
  world.rpc = ({ name }) => (name === "claim_list_message_push" ? { data: claims[claim++] ?? false, error: null } : { data: null, error: null });
}
const message = (extra = {}) => ({ id: MESSAGE, list_id: LIST, author_profile_id: USER_ID, body: "hello", kind: "message", attachment: null, mentioned_profile_ids: [], deleted_at: null, ...extra });
const hubPost = (body = { listId: LIST, messageId: MESSAGE }) => post(hubNotify, "/api/hub/notify-message", body);

test("API-100: /api/hub/notify-message refuses a message not authored by the caller, deleted, of another kind, or from another List", async () => {
  const cases = [
    ["not the author", message({ author_profile_id: OTHER_ID }), [403]],
    ["deleted", message({ deleted_at: "2026-12-01T00:00:00Z" }), [403, 404]],
    ["system kind", message({ kind: "system" }), [403]],
    ["another List", message({ list_id: "12121212-1212-4212-8212-121212121212" }), [403, 404]],
  ];
  for (const [label, row, statuses] of cases) {
    world.reset();
    hubWorld(row);
    const res = await hubPost();
    assert.ok(statuses.includes(res.status), `${label}: got ${res.status}`);
    assert.equal(world.pushes.length, 0, label);
  }
});

test("API-100: a second /api/hub/notify-message call for the same message sends no second push (claim_list_message_push)", async () => {
  hubWorld(message());
  const first = await hubPost();
  const second = await hubPost();
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(world.pushes.length, 1);
  assert.equal((await second.json()).alreadyClaimed, true);
});

// ── API-101 ────────────────────────────────────────────────────────────────────────────────────────────────

function ringWorld({ listExists = true, ringError = null } = {}) {
  world.query = (ctx) => (ctx.table === "lists" ? { data: listExists ? { id: LIST, name: "Team", owner_profile_id: OTHER_ID, kind: "list" } : null, error: null } : { data: null, error: null });
  world.rpc = ({ name }) => (name === "ring_call" ? (ringError ? { data: null, error: ringError } : { data: [], error: null }) : { data: null, error: null });
}

test("API-101: /api/calls/ring with more than 50 memberIds returns 400 and rings nobody", async () => {
  ringWorld();
  const memberIds = Array.from({ length: 51 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
  const res = await post(ring, "/api/calls/ring", { listId: LIST, memberIds, callType: "audio" });
  assert.equal(res.status, 400);
  assert.equal(world.log.filter((e) => e.kind === "rpc" && e.name === "ring_call").length, 0);
});

test("API-101: /api/calls/ring with an unknown callType returns 400", async () => {
  ringWorld();
  const res = await post(ring, "/api/calls/ring", { listId: LIST, memberIds: [OTHER_ID], callType: "hologram" });
  assert.equal(res.status, 400);
});

test("API-101: a non-party to /api/calls/ring gets the same response as for an unknown List (no existence oracle)", async () => {
  ringWorld({ listExists: false });
  const unknown = await post(ring, "/api/calls/ring", { listId: LIST, memberIds: [OTHER_ID], callType: "audio" });
  world.reset();
  ringWorld({ listExists: true, ringError: { message: "not a participant of this call", code: "42501" } });
  const nonParty = await post(ring, "/api/calls/ring", { listId: LIST, memberIds: [OTHER_ID], callType: "audio" });
  assert.equal(nonParty.status, unknown.status);
  assert.deepEqual(await nonParty.json(), await unknown.json());
});
