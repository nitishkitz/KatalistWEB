import assert from "node:assert/strict";
import { mock, test, beforeEach } from "node:test";
import { EventEmitter } from "node:events";

/**
 * Catalogue 02 (Court and Things): GET /api/link-preview session gate
 * (LINK-004), per-user rate limit (LINK-005) and fetch bounds (LINK-006).
 * node:http/node:https are replaced by scripted fakes; no socket is opened.
 */
const MAX_BYTES = 512 * 1024;
const CHUNK = 64 * 1024;

let world;
const reset = () => {
  world = { requests: [], scripts: new Map(), responses: [] };
};
reset();

// One scripted origin per hostname, so the module-level preview cache never
// hides a scenario.
function fakeRequest(url, _options, onResponse) {
  const target = new URL(url.toString());
  world.requests.push(target.toString());
  const script = world.scripts.get(target.hostname) ?? { kind: "html", status: 200, chunks: ["<html><head><title>Hi</title></head></html>"] };
  const req = new EventEmitter();
  req.destroyed = false;
  req.destroy = (error) => {
    req.destroyed = true;
    if (error) setImmediate(() => req.emit("error", error));
    return req;
  };
  req.end = () => {
    setImmediate(() => {
      if (script.kind === "timeout") {
        req.emit("timeout");
        return;
      }
      const res = new EventEmitter();
      res.statusCode = script.status;
      res.headers = { "content-type": script.contentType ?? "text/html; charset=utf-8" };
      res.destroyed = false;
      res.delivered = 0;
      res.resume = () => {};
      res.destroy = () => {
        res.destroyed = true;
        setImmediate(() => res.emit("close"));
        return res;
      };
      world.responses.push(res);
      onResponse(res);
      const chunks = [...script.chunks];
      const pump = () => {
        if (res.destroyed) return;
        const next = chunks.shift();
        if (next === undefined) {
          res.emit("end");
          return;
        }
        const buf = Buffer.isBuffer(next) ? next : Buffer.from(next);
        res.delivered += buf.length;
        res.emit("data", buf);
        setImmediate(pump);
      };
      setImmediate(pump);
    });
  };
  return req;
}

mock.module("node:https", { defaultExport: { request: fakeRequest } });
mock.module("node:http", { defaultExport: { request: fakeRequest } });
mock.module("@tanstack/react-router", {
  namedExports: { createFileRoute: () => (options) => options },
});
mock.module("@/lib/assistant-route.server", {
  namedExports: {
    requireAssistantUser: async (request) => {
      const auth = request.headers.get("authorization");
      if (!auth?.startsWith("Bearer ")) {
        throw new Response(JSON.stringify({ message: "Authentication required." }), { status: 401, headers: { "content-type": "application/json" } });
      }
      return { userId: auth.slice(7), client: {} };
    },
    assistantJson: (data, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } }),
  },
});

const { Route } = await import("../../src/routes/api/link-preview.ts");
const { resetRateLimits } = await import("../../server/lib/assistant-limits.ts");

const get = (target, user = "user-1") =>
  Route.server.handlers.GET({
    request: new Request(`https://app.example/api/link-preview?url=${encodeURIComponent(target)}`, {
      headers: user ? { authorization: `Bearer ${user}` } : {},
    }),
  });

beforeEach(() => {
  reset();
  resetRateLimits();
});

/* LINK-004 */

test("LINK-004: without a session the link-preview route returns 401 and fetches nothing", async () => {
  const res = await get("https://nosession.example.com/", null);
  assert.equal(res.status, 401);
  assert.deepEqual(world.requests, []);
});

/* LINK-005 */

test("LINK-005: the 61st request in a minute from one user returns 429 \"Try again shortly.\"", async () => {
  for (let i = 0; i < 60; i += 1) {
    const ok = await get("https://ratelimit.example.com/", "user-busy");
    assert.notEqual(ok.status, 429, `request ${i + 1} is within the limit`);
  }
  const limited = await get("https://ratelimit.example.com/", "user-busy");
  assert.equal(limited.status, 429);
  assert.deepEqual(await limited.json(), { message: "Try again shortly." });
});

test("LINK-005: one user's limit does not throttle another user", async () => {
  for (let i = 0; i < 61; i += 1) await get("https://ratelimit2.example.com/", "user-busy");
  const other = await get("https://ratelimit2.example.com/", "user-calm");
  assert.notEqual(other.status, 429);
});

/* LINK-006 */

test("LINK-006: a body over 512 KB is cut at the limit and the rest is never read", async () => {
  const head = Buffer.from('<html><head><meta property="og:title" content="Big page"></head><body>');
  const filler = Buffer.alloc(CHUNK, "a");
  const chunks = [head];
  for (let i = 0; i < 16; i += 1) chunks.push(filler); // about 1 MB in total
  world.scripts.set("big.example.com", { kind: "html", status: 200, chunks });

  const res = await get("https://big.example.com/");
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.preview?.title, "Big page", "the head of a large page still yields a preview");
  const response = world.responses[0];
  assert.equal(response.destroyed, true, "the response is destroyed once the limit is passed");
  assert.ok(response.delivered <= MAX_BYTES + CHUNK, `read ${response.delivered} bytes; must stop within one chunk of 512 KB`);
});

test("LINK-006: a timeout gives no preview and is not cached by the browser (no-store)", async () => {
  world.scripts.set("slow.example.com", { kind: "timeout" });
  const res = await get("https://slow.example.com/");
  assert.equal(res.status, 200);
  assert.equal((await res.json()).preview, null);
  assert.equal(res.headers.get("cache-control"), "no-store");
});

test("LINK-006: a non-2xx answer gives no preview with no-store", async () => {
  for (const [host, status] of [["down.example.com", 503], ["missing.example.com", 404]]) {
    world.scripts.set(host, { kind: "html", status, chunks: ['<html><head><meta property="og:title" content="Error page"></head></html>'] });
    const res = await get(`https://${host}/`);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).preview, null, `${status} must not yield a preview`);
    assert.equal(res.headers.get("cache-control"), "no-store");
  }
});

test("LINK-006: a good preview is privately cacheable for an hour", async () => {
  world.scripts.set("good.example.com", { kind: "html", status: 200, chunks: ['<html><head><meta property="og:title" content="Good"></head></html>'] });
  const res = await get("https://good.example.com/");
  assert.equal((await res.json()).preview?.title, "Good");
  assert.equal(res.headers.get("cache-control"), "private, max-age=3600");
});
