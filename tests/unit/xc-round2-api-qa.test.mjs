import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { BASE_ENV, GOOD_TOKEN, OTHER_TOKEN, USER_ID, call, createWorld, installRouteMocks, req, restoreEnv, setEnv } from "../support/api-route-fakes.mjs";

/**
 * Catalogue 07, row XC-API-005: POST /api/qa/evidence/begin (src/routes/api/qa/evidence/begin.ts ->
 * server/handlers/qa/evidence/begin.post.ts), run in process through the real h3 adapter, the real requireUser and the
 * real getSupabaseAdmin. Only the Supabase client is scripted; `qa_begin_evidence` is modelled on
 * supabase/migrations/20261009144940_manual_qa.sql (qa_require_manage on the attempt's List, storage key
 * qa/<list>/<attempt>/<evidence>). Any outbound request fails the test.
 *
 * Callers: GOOD_TOKEN is a QA participant (can manage QA) of the run's List; OTHER_TOKEN is signed in but is not.
 */
const world = createWorld();
installRouteMocks(world);
setEnv({ ...BASE_ENV });

const LIST = "10000000-0000-4000-8000-000000000001";
const OTHER_LIST = "10000000-0000-4000-8000-000000000002";
const ATTEMPT = "40000000-0000-4000-8000-000000000001";
const OTHER_ATTEMPT = "40000000-0000-4000-8000-000000000002";
const EVIDENCE = "e0000000-0000-4000-8000-000000000001";
/** Each attempt belongs to one run case of one run of one List. */
const ATTEMPTS = new Map([[ATTEMPT, { listId: LIST }], [OTHER_ATTEMPT, { listId: OTHER_LIST }]]);
const PARTICIPANTS = new Map([[LIST, new Set([USER_ID])], [OTHER_LIST, new Set()]]);
const keyFor = (listId, attemptId) => `qa/${listId}/${attemptId}/${EVIDENCE}`;

let state;
function resetWorld() {
  world.reset();
  state = { rows: [] };
  world.rpc = ({ role, token, name, args }) => {
    if (role !== "user") return { data: null, error: { code: "42501", message: "server role must not begin uploads" } };
    const uid = world.users[token];
    if (name === "qa_begin_evidence") {
      const attempt = ATTEMPTS.get(args.p_attempt_id);
      if (!attempt) return { data: null, error: { code: "P0002", message: "Attempt not found" } };
      if (!uid || !PARTICIPANTS.get(attempt.listId)?.has(uid)) return { data: null, error: { code: "42501", message: "You don't have permission to manage QA in this List." } };
      const row = { id: EVIDENCE, attempt_id: args.p_attempt_id, list_id: attempt.listId, storage_key: keyFor(attempt.listId, args.p_attempt_id), status: "pending", created_by: uid };
      state.rows.push(row);
      return { data: row, error: null };
    }
    if (name === "qa_abort_evidence") return { data: null, error: null };
    return { data: null, error: null };
  };
  world.storage = ({ method, args }) =>
    method === "createSignedUploadUrl"
      ? { data: { signedUrl: `https://project.example.test/storage/v1/object/upload/sign/qa-evidence/${args[0]}?token=upload-token-1`, token: "upload-token-1", path: args[0] }, error: null }
      : { data: null, error: { message: `unexpected storage call ${method}` } };
}

const realFetch = globalThis.fetch;
const unexpected = [];
globalThis.fetch = async (input) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  unexpected.push(url);
  throw new Error(`unexpected network request to ${url}`);
};
after(() => {
  globalThis.fetch = realFetch;
  restoreEnv();
  assert.deepEqual(unexpected, [], "no request left the process");
});
beforeEach(resetWorld);

const { Route } = await import("../../src/routes/api/qa/evidence/begin.ts");
const upload = (patch = {}) => ({ attemptId: ATTEMPT, fileName: "screen.png", mimeType: "image/png", sizeBytes: 2048, ...patch });
async function begin(body, token = GOOD_TOKEN) {
  const headers = token ? { authorization: `Bearer ${token}` } : {};
  const res = await call(Route, "POST", req("/api/qa/evidence/begin", { body, headers }));
  return { res, status: res.status, body: await res.clone().json().catch(() => null) };
}
const storageCalls = () => world.log.filter((e) => e.kind === "storage");

test("XC-API-005: /api/qa/evidence/begin returns 401 without a session", async () => {
  for (const token of [null, "not-a-session"]) {
    resetWorld();
    const r = await begin(upload(), token);
    assert.equal(r.status, 401, `${token ?? "no"} token`);
    assert.deepEqual(world.dataCalls(), [], "no database or storage call besides verifying the session");
  }
});

test("XC-API-005: /api/qa/evidence/begin refuses a caller who is not a QA participant of the run's List and signs nothing", async () => {
  const stranger = await begin(upload(), OTHER_TOKEN);
  assert.equal(stranger.status, 403);
  assert.deepEqual(storageCalls(), [], "no signed upload for a non-participant");
  resetWorld();
  const elsewhere = await begin(upload({ attemptId: OTHER_ATTEMPT }), GOOD_TOKEN);
  assert.equal(elsewhere.status, 403, "a participant of one List cannot begin an upload for another List's run");
  assert.deepEqual(storageCalls(), []);
  const rpc = world.log.find((e) => e.kind === "rpc");
  assert.deepEqual([rpc.role, rpc.name, rpc.args.p_attempt_id], ["user", "qa_begin_evidence", OTHER_ATTEMPT], "the database decides, as the caller");
});

test("XC-API-005: /api/qa/evidence/begin responds with a signed upload for that run case only", async () => {
  const r = await begin(upload({ path: keyFor(OTHER_LIST, OTHER_ATTEMPT), bucket: "avatars", storageKey: "qa/other" }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const key = keyFor(LIST, ATTEMPT);
  assert.deepEqual(r.body, { evidenceId: EVIDENCE, bucket: "qa-evidence", path: key, token: "upload-token-1" });
  const signs = storageCalls();
  assert.equal(signs.length, 1, "exactly one object is signed");
  assert.deepEqual([signs[0].role, signs[0].bucket, signs[0].method, signs[0].args[0]], ["admin", "qa-evidence", "createSignedUploadUrl", key], "the key the database issued for this attempt, never one from the request");
  const order = world.log.filter((e) => e.kind !== "getUser").map((e) => e.name ?? e.method);
  assert.deepEqual(order, ["qa_begin_evidence", "createSignedUploadUrl"], "authorised in the database before anything is signed");
  assert.match(r.res.headers.get("cache-control") ?? "", /no-store/);
});
