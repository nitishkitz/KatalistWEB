import assert from "node:assert/strict";
import { test, beforeEach, after, mock } from "node:test";
import { BASE_ENV, OTHER_ID, USER_ID, bearer, call, createWorld, installRouteMocks, req, restoreEnv, setEnv } from "../support/api-route-fakes.mjs";

/**
 * Catalogue 05: /api/push/test (API-102) and the Firebase sender's configuration handling (SEC-025).
 * The REAL src/lib/fcm.server.ts runs here; it never reaches Firebase because no valid credential is ever set.
 */
const world = createWorld();
installRouteMocks(world, { fcm: false });
setEnv({ ...BASE_ENV, KATALIST_OUTBOUND_DELIVERY_ENABLED: "true", KATALIST_MAINTENANCE: undefined, FIREBASE_SERVICE_ACCOUNT: undefined });
after(restoreEnv);
beforeEach(() => world.reset());

const { Route: pushTest } = await import("../../src/routes/api/push/test.ts");
const send = () => call(pushTest, "POST", req("/api/push/test", { headers: bearer() }));
const tokensFor = (byProfile) => (ctx) => {
  if (ctx.table !== "device_tokens") return { data: null, error: null };
  const profile = ctx.filters.find(([op, col]) => op === "eq" && col === "profile_id")?.[2];
  return { data: (byProfile[profile] ?? []).map((token) => ({ token })), error: null };
};

test("API-102: /api/push/test reads only the caller's own device_tokens", async () => {
  world.query = tokensFor({ [USER_ID]: ["mine"], [OTHER_ID]: ["theirs"] });
  await send();
  const reads = world.log.filter((e) => e.kind === "query" && e.table === "device_tokens");
  assert.equal(reads.length, 1);
  assert.deepEqual(reads[0].filters, [["eq", "profile_id", USER_ID]]);
});

test("API-102: /api/push/test with no registered tokens returns 409", async () => {
  world.query = tokensFor({ [OTHER_ID]: ["theirs"] });
  assert.equal((await send()).status, 409);
});

test("API-102: /api/push/test without FIREBASE_SERVICE_ACCOUNT returns 503", async () => {
  setEnv({ FIREBASE_SERVICE_ACCOUNT: undefined });
  world.query = tokensFor({ [USER_ID]: ["mine"] });
  const res = await send();
  assert.equal(res.status, 503);
  assert.doesNotMatch(await res.text(), /FIREBASE|private_key/i);
});

test("API-102 SEC-025: a malformed FIREBASE_SERVICE_ACCOUNT gives 503 and is logged without any of the JSON", async () => {
  const SENTINEL = "SECRET_SENTINEL_PRIVATE_KEY_MATERIAL";
  setEnv({ FIREBASE_SERVICE_ACCOUNT: `{"type":"service_account","private_key":"${SENTINEL}", broken` });
  world.query = tokensFor({ [USER_ID]: ["mine"] });
  const logged = [];
  const spy = mock.method(console, "error", (...args) => logged.push(args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : String(a))).join(" ")));
  try {
    const res = await send();
    assert.equal(res.status, 503);
    assert.ok(!(await res.text()).includes(SENTINEL));
  } finally {
    spy.mock.restore();
    setEnv({ FIREBASE_SERVICE_ACCOUNT: undefined });
  }
  assert.ok(logged.length > 0, "the configuration fault is logged");
  for (const line of logged) assert.ok(!line.includes(SENTINEL), `log line contains service-account JSON: ${line.slice(0, 160)}`);
});
