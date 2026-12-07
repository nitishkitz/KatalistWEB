import assert from "node:assert/strict";
import { mock, test, beforeEach } from "node:test";
import { pathToFileURL } from "node:url";
import path from "node:path";

/**
 * Catalogue 02 (Court and Things): /api/things/reopen (ACT-005) and
 * /api/things/complete-attachment (FILE-003, FILE-004) with scripted
 * collaborators. No network and no database.
 */
const root = path.resolve(import.meta.dirname, "..", "..");
const href = (p) => pathToFileURL(path.join(root, p)).href;

const ME = "actor-me";
const OTHER = "actor-other";
const THING = "11111111-1111-4111-8111-111111111111";
const ATT = "22222222-2222-4222-8222-222222222222";
const STAGING = "staging/u/" + ATT;
const STORAGE = "things/" + THING + "/" + ATT;

let world;
const reset = () => {
  world = {
    actor: { id: ME },
    thing: { id: THING, owner_actor_id: ME, work_status: "cancelled" },
    thingError: null,
    attachment: { id: ATT, uploaded_by_actor_id: ME, staging_key: STAGING, storage_key: STORAGE, status: "pending" },
    // Fake storage bucket: a move removes the staging object.
    objects: new Set([STAGING]),
    moveCalls: [],
    rpcCalls: [],
    rpcFailures: 0,
    adminUpdates: [],
    calls: [],
  };
};
reset();

mock.module("h3", {
  namedExports: {
    defineEventHandler: (fn) => fn,
    readBody: async (e) => e.body,
    getHeader: (e, n) => e.headers?.[n],
    createError: (o) => Object.assign(new Error(o.message), o),
  },
});

const query = (table) => {
  const q = {};
  q.select = () => q;
  q.eq = () => q;
  q.maybeSingle = async () => {
    world.calls.push(["select", table]);
    if (table === "actors") return { data: world.actor, error: null };
    if (table === "things") return { data: world.thingError ? null : world.thing, error: world.thingError };
    if (table === "thing_attachments") return { data: world.attachment, error: null };
    return { data: null, error: null };
  };
  return q;
};

mock.module(href("server/lib/require-user.ts"), {
  namedExports: {
    requireUser: async (event) => {
      const auth = event.headers?.authorization;
      if (typeof auth !== "string" || !auth.startsWith("Bearer ")) {
        throw Object.assign(new Error("Authentication required."), { statusCode: 401, message: "Authentication required." });
      }
      return {
        userId: "user-1",
        client: {
          from: (table) => query(table),
          rpc: async (name, args) => {
            world.rpcCalls.push([name, args]);
            if (world.rpcFailures > 0) {
              world.rpcFailures -= 1;
              return { data: null, error: { message: "connection reset" } };
            }
            world.attachment = { ...world.attachment, status: "ready" };
            return { data: { ...world.attachment }, error: null };
          },
        },
      };
    },
  },
});

mock.module(href("server/lib/supabase-admin.ts"), {
  namedExports: {
    getSupabaseAdmin: () => ({
      from: (table) => {
        const q = query(table);
        q.update = (patch) => {
          world.adminUpdates.push([table, patch]);
          const u = {};
          u.eq = () => u;
          u.select = () => u;
          u.single = async () => ({ data: { ...world.thing, ...patch }, error: null });
          return u;
        };
        return q;
      },
      storage: {
        from: () => ({
          move: async (from, to) => {
            world.moveCalls.push([from, to]);
            if (world.moveError) return { data: null, error: world.moveError };
            if (!world.objects.has(from)) return { data: null, error: { message: "Object not found" } };
            world.objects.delete(from);
            world.objects.add(to);
            return { data: { message: "Successfully moved" }, error: null };
          },
        }),
      },
    }),
  },
});

const reopen = (await import(href("server/handlers/things/reopen.post.ts"))).default;
const complete = (await import(href("server/handlers/things/complete-attachment.post.ts"))).default;

const authed = (body) => ({ headers: { authorization: "Bearer token" }, body });

const expectStatus = async (promise, statusCode, message) => {
  await assert.rejects(promise, (error) => {
    assert.equal(error.statusCode, statusCode);
    if (message) assert.equal(error.message, message);
    return true;
  });
};

beforeEach(reset);

/* ACT-005 */

test("ACT-005: /api/things/reopen returns 401 without a session and touches nothing", async () => {
  await expectStatus(reopen({ headers: {}, body: { thingId: THING } }), 401, "Authentication required.");
  assert.deepEqual(world.calls, []);
  assert.deepEqual(world.adminUpdates, []);
});

test("ACT-005: /api/things/reopen returns 400 without a thingId", async () => {
  await expectStatus(reopen(authed({})), 400, "thingId is required.");
  await expectStatus(reopen(authed(null)), 400, "thingId is required.");
  assert.deepEqual(world.adminUpdates, []);
});

test("ACT-005: /api/things/reopen returns 404 for a Thing the caller cannot see", async () => {
  world.thing = null;
  await expectStatus(reopen(authed({ thingId: THING })), 404, "Thing not found.");
  assert.deepEqual(world.adminUpdates, []);
});

test("ACT-005: /api/things/reopen returns 403 for a caller who is not the Owner", async () => {
  world.thing = { ...world.thing, owner_actor_id: OTHER };
  await expectStatus(reopen(authed({ thingId: THING })), 403, "Only the Thing Owner can reopen it.");
  assert.deepEqual(world.adminUpdates, []);
});

test("ACT-005: /api/things/reopen returns 400 when the Thing is not cancelled", async () => {
  for (const status of ["not_started", "in_progress", "completed"]) {
    world.thing = { ...world.thing, work_status: status };
    await expectStatus(reopen(authed({ thingId: THING })), 400, "Only a Cancelled Thing can be reopened.");
  }
  assert.deepEqual(world.adminUpdates, []);
});

test("ACT-005: /api/things/reopen reopens a cancelled Thing for its Owner", async () => {
  const result = await reopen(authed({ thingId: THING }));
  assert.equal(result.ok, true);
  assert.equal(world.adminUpdates.length, 1);
  const [table, patch] = world.adminUpdates[0];
  assert.equal(table, "things");
  assert.equal(patch.work_status, "not_started");
  assert.equal(patch.cancelled_at, null);
  assert.equal(patch.acknowledgement, "waiting_for_catch");
});

/* FILE-003 */

test("FILE-003: complete-attachment returns 400 when a field is missing", async () => {
  for (const body of [
    {},
    { attachmentId: ATT, stagingKey: STAGING },
    { attachmentId: ATT, storageKey: STORAGE },
    { stagingKey: STAGING, storageKey: STORAGE },
  ]) {
    await expectStatus(complete(authed(body)), 400, "attachmentId, stagingKey and storageKey are required.");
  }
  assert.deepEqual(world.moveCalls, []);
});

test("FILE-003: complete-attachment returns 400 on a staging or storage key mismatch", async () => {
  await expectStatus(
    complete(authed({ attachmentId: ATT, stagingKey: "staging/u/other", storageKey: STORAGE })),
    400,
    "Staging/storage key mismatch.",
  );
  await expectStatus(
    complete(authed({ attachmentId: ATT, stagingKey: STAGING, storageKey: "things/other/elsewhere" })),
    400,
    "Staging/storage key mismatch.",
  );
  assert.deepEqual(world.moveCalls, []);
});

test("FILE-003: complete-attachment returns 403 when the caller did not upload the attachment", async () => {
  world.attachment = { ...world.attachment, uploaded_by_actor_id: OTHER };
  await expectStatus(
    complete(authed({ attachmentId: ATT, stagingKey: STAGING, storageKey: STORAGE })),
    403,
    "You did not upload this attachment.",
  );
  assert.deepEqual(world.moveCalls, []);
});

test("FILE-003: complete-attachment returns ok for an attachment that is already ready, without moving it", async () => {
  world.attachment = { ...world.attachment, status: "ready" };
  const result = await complete(authed({ attachmentId: ATT, stagingKey: STAGING, storageKey: STORAGE }));
  assert.equal(result.ok, true);
  assert.equal(result.attachment.id, ATT);
  assert.deepEqual(world.moveCalls, []);
  assert.deepEqual(world.rpcCalls, []);
});

test("FILE-003: complete-attachment returns 500 when the storage move fails", async () => {
  world.moveError = { message: "storage unavailable" };
  await expectStatus(
    complete(authed({ attachmentId: ATT, stagingKey: STAGING, storageKey: STORAGE })),
    500,
    "storage unavailable",
  );
  assert.deepEqual(world.rpcCalls, []);
});

test("FILE-003: complete-attachment returns 401 without a session", async () => {
  await expectStatus(complete({ headers: {}, body: { attachmentId: ATT, stagingKey: STAGING, storageKey: STORAGE } }), 401);
  assert.deepEqual(world.moveCalls, []);
});

/* FILE-004 */

test("FILE-004: a retry after the move succeeded but complete_thing_attachment failed still completes", async () => {
  world.rpcFailures = 1;
  const body = { attachmentId: ATT, stagingKey: STAGING, storageKey: STORAGE };
  await expectStatus(complete(authed(body)), 500);
  // The object now lives at the storage key and the row is still pending.
  assert.equal(world.objects.has(STORAGE), true);
  assert.equal(world.attachment.status, "pending");

  const retried = await complete(authed(body));
  assert.equal(retried.ok, true);
  assert.equal(world.attachment.status, "ready");
  assert.equal(world.rpcCalls.length, 2);
});
