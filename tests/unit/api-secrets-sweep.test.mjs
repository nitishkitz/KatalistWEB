import assert from "node:assert/strict";
import dns from "node:dns";
import { EventEmitter } from "node:events";
import http from "node:http";
import https from "node:https";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { test, mock, after } from "node:test";
import { BASE_ENV, GOOD_TOKEN, createWorld, installRouteMocks, req, restoreEnv, root, setEnv } from "../support/api-route-fakes.mjs";

/**
 * Catalogue 05, SEC-024: every /api route is called in process while every upstream it can reach (PostgREST,
 * RPC, Storage, auth admin, fetch, DNS and raw sockets) fails with an error whose text contains a sentinel.
 * The sentinel must never appear in any HTTP body. The session check itself succeeds, so each route runs past
 * authentication. Nothing leaves the process.
 */
const SENTINEL = "SECRET_SENTINEL_7f3a";
const world = createWorld();
installRouteMocks(world);
const CRON = "cron-secret-for-sweep-0123456789";
setEnv({
  ...BASE_ENV,
  CRON_SECRET: CRON,
  COEY_SCHEDULER_SECRET: CRON,
  KATALIST_BACKGROUND_JOBS_ENABLED: "true",
  KATALIST_OUTBOUND_DELIVERY_ENABLED: "true",
  KATALIST_MAINTENANCE: undefined,
  KATALIST_COEY_CONVERSATION_ENABLED: "true",
  KATALIST_COEY_RETENTION_READY: "true",
  KATALIST_PHONE_AUTH_MODE: "static",
  KATALIST_STATIC_LOGIN_CODE: "123456",
  KATALIST_AUTH_LIMIT_SECRET: "pepper-for-sweep",
  SARVAM_API_KEY: "sarvam-key-for-sweep",
  ASSISTANT_ACTION_SECRET: "assistant-secret-for-sweep",
  KATALIST_ASK_AGENT: "off",
});
const fail = () => ({ data: null, error: { message: `${SENTINEL} upstream failure`, code: "XX000", details: SENTINEL, hint: SENTINEL } });
world.query = fail;
world.rpc = fail;
world.storage = fail;
world.createUser = fail;
world.generateLink = fail;

const realFetch = globalThis.fetch;
globalThis.fetch = async () => {
  throw new Error(`${SENTINEL} fetch failed`);
};
mock.method(dns, "lookup", (_h, _o, cb) => (typeof _o === "function" ? _o : cb)(Object.assign(new Error(`${SENTINEL} dns`), { code: "ENOTFOUND" })));
const deadRequest = () => {
  const r = new EventEmitter();
  r.end = () => setImmediate(() => r.emit("error", new Error(`${SENTINEL} socket`)));
  r.destroy = () => {};
  r.setTimeout = () => r;
  return r;
};
mock.method(http, "request", deadRequest);
mock.method(https, "request", deadRequest);
after(() => {
  globalThis.fetch = realFetch;
  mock.restoreAll();
  restoreEnv();
});

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}
const UUID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const BODY = {
  listId: UUID, thingId: UUID, bucketId: UUID, personId: UUID, attachmentId: UUID, commentId: UUID, messageId: UUID, accountId: UUID,
  changeId: UUID, proofId: UUID, sourceId: UUID, key: UUID, id: UUID, evidenceId: UUID, runId: UUID, caseId: UUID, ids: [UUID], evidenceIds: [UUID],
  stagingKey: `staging/${UUID}/a.png`, storageKey: `things/${UUID}/a.png`, paths: [`things/${UUID}/a.png`], memberIds: [UUID], callType: "audio",
  question: "What is overdue?", history: [{ role: "user", content: "Plan the review" }], text: "call Priya tomorrow", request_id: "r1", draft_revision: 0,
  query: "lighthouse", context: "work", revision: 0, state: { a: 1 }, phone: "+919876543210", otp: "123456", token: "t".repeat(40), body: "hello",
  clientToken: UUID, action: "catch", role: "collaborator", title: "Check nav", importance: "next", sharingAcknowledged: true, confirm: true,
  type: "prepare_nudge", targetIds: [UUID], params: { actorId: UUID }, idempotencyKey: "sweep-key-1", enabled: true, flow: "oauth",
  label: "Account", username: "qa@example.test", password: "Synthetic-Sweep-1", mimeType: "image/png", sizeBytes: 10, document: { type: "doc", content: [] },
};
const QUERY = `?listId=${UUID}&id=${UUID}&context=work&url=https://example.com/a&sha=${"a".repeat(40)}&branch=main&head=main&base=dev&items=commit:${"a".repeat(40)}&changeId=${UUID}`;

async function settle(promise, ms = 4000) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((resolve) => (timer = setTimeout(() => resolve({ timedOut: true }), ms)))]);
  } finally {
    clearTimeout(timer);
  }
}

test("SEC-024: no /api route echoes an upstream error's text (sentinel) in its HTTP body, across every route and method", { timeout: 120_000 }, async () => {
  const files = walk(path.join(root, "src/routes/api")).filter((f) => f.endsWith(".ts"));
  const leaks = [];
  const hung = [];
  let calls = 0;
  for (const file of files) {
    const { Route } = await import(file);
    const urlPath = "/api/" + path.relative(path.join(root, "src/routes/api"), file).replace(/\.ts$/, "").split(path.sep).join("/");
    for (const [method, handler] of Object.entries(Route.server.handlers)) {
      for (const authorization of [`Bearer ${GOOD_TOKEN}`, `Bearer ${CRON}`]) {
        const headers = { authorization, "x-cron-secret": CRON, cookie: "katalist_bridge=" + "s".repeat(40) };
        const request = req(`${urlPath}${QUERY}`, { method, headers, body: method === "GET" || method === "DELETE" ? undefined : BODY });
        calls++;
        const outcome = await settle(
          (async () => {
            try {
              const res = await handler({ request });
              return { status: res.status, text: await settle(res.text(), 3000).then((t) => (typeof t === "string" ? t : "")) };
            } catch (error) {
              return { status: "threw", text: error instanceof Response ? await error.text() : "" };
            }
          })(),
        );
        if (outcome.timedOut) hung.push(`${method} ${urlPath}`);
        else if (outcome.text.includes(SENTINEL)) leaks.push(`${method} ${urlPath} (${outcome.status}): ${outcome.text.slice(0, 120)}`);
      }
    }
  }
  assert.ok(calls > 100, `swept ${calls} calls`);
  assert.deepEqual({ leaks: [...new Set(leaks)].sort(), hung }, { leaks: [], hung: [] }, "upstream text reached the client, or a route did not answer within the sweep deadline");
});
