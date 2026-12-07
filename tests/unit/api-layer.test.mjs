import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { createError, defineEventHandler, getHeader, readBody, setHeader } from "h3";
import { fromH3 } from "../../src/lib/h3-route.server.ts";

/**
 * One HTTP layer: every endpoint is a TanStack Start route. Nitro's file router
 * (`server/api/**`) used to register handlers that shadowed Start routes in
 * production only, so dev and prod answered the same URL with different code.
 */
const root = path.resolve(import.meta.dirname, "..", "..");
const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

test("Nitro has no file-routed API handlers that could shadow Start routes", () => {
  assert.equal(existsSync(path.join(root, "server/api")), false);
});

test("every server/handlers handler is exposed by a Start route at the same URL and method", () => {
  const handlers = walk(path.join(root, "server/handlers")).filter((p) => p.endsWith(".ts"));
  assert.ok(handlers.length >= 18);
  for (const file of handlers) {
    const rel = path.relative(path.join(root, "server/handlers"), file).replace(/\\/g, "/");
    const [, name, method] = rel.match(/^(.*)\.(get|post)\.ts$/) ?? [];
    assert.ok(name, `handler file name must end in .get.ts or .post.ts: ${rel}`);
    const routeFile = path.join(root, "src/routes/api", `${name}.ts`);
    assert.ok(existsSync(routeFile), `missing Start route for /api/${name}`);
    const source = readFileSync(routeFile, "utf8");
    assert.match(source, new RegExp(`createFileRoute\\("/api/${name.replace(/[/-]/g, "\\$&")}"\\)`));
    assert.match(source, new RegExp(`${method.toUpperCase()}: fromH3\\(handler\\)`));
    assert.match(source, new RegExp(`server/handlers/${name}\\.${method}"`));
  }
});

test("vite dev no longer carries its own copies of production handlers", () => {
  const config = readFileSync(path.join(root, "vite.config.ts"), "utf8");
  for (const removed of ["listMemberPlugin", "thingsReopenPlugin", "completeAttachmentPlugin", "DEMO_PERSONAS"]) {
    assert.equal(config.includes(removed), false, `${removed} should be gone from vite.config.ts`);
  }
});

const post = (body, headers = {}) =>
  new Request("http://localhost/api/example", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

test("fromH3 passes the request through and returns the handler's JSON and headers", async () => {
  const route = fromH3(
    defineEventHandler(async (event) => {
      setHeader(event, "Cache-Control", "no-store");
      return { body: await readBody(event), auth: getHeader(event, "authorization") ?? null };
    }),
  );
  const res = await route({ request: post({ listId: "l1" }, { authorization: "Bearer token" }) });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(await res.json(), { body: { listId: "l1" }, auth: "Bearer token" });
});

test("fromH3 turns a thrown h3 error into its status code and message", async () => {
  const route = fromH3(
    defineEventHandler(() => {
      throw createError({ statusCode: 401, message: "Authentication required." });
    }),
  );
  const res = await route({ request: post({}) });
  assert.equal(res.status, 401);
  assert.equal((await res.json()).message, "Authentication required.");
});
