import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test, mock } from "node:test";

/**
 * Catalogue 05, sections C and D (web-unit rows): Code Activity configuration, the QA gate, design cover
 * signing, demo-mode isolation, redirect sanitising, the Supabase proxy, the query retry policy, the Vite dev
 * maintenance middleware and the Neon-only migrator. Everything runs in process; no build, no network.
 */
const root = path.resolve(import.meta.dirname, "..", "..");
const href = (p) => pathToFileURL(path.join(root, p)).href;
const read = (p) => readFileSync(path.join(root, p), "utf8");
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

// ── module mocks (must precede the imports they affect) ────────────────────────────────────────────────────

const signCalls = [];
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      storage: {
        from: (bucket) => ({
          createSignedUrls: async (keys, ttl) => {
            signCalls.push({ bucket, keys: [...keys], ttl });
            return { data: keys.map((k) => ({ path: k, signedUrl: `https://signed.example.test/${k}`, error: null })), error: null };
          },
        }),
      },
    },
  },
});
mock.module("@/integrations/supabase/rpcs", { namedExports: { callUngeneratedRpc: async () => ({ data: null, error: null }) } });

let proxied = [];
mock.module("h3", {
  namedExports: {
    defineEventHandler: (fn) => fn,
    getRequestURL: (event) => new URL(event.url),
    proxyRequest: async (_event, target) => (proxied.push(target), new Response("proxied")),
    createError: (o) => Object.assign(new Error(o.message), o),
  },
});

const viteMiddlewares = [];
mock.module("vite", { namedExports: { defineConfig: (f) => f, loadEnv: () => ({}) } });
mock.module("@tanstack/react-start/plugin/vite", { namedExports: { tanstackStart: () => ({ name: "mock:tanstack-start" }) } });
mock.module("@vitejs/plugin-react", { defaultExport: () => ({ name: "mock:react" }) });
mock.module("@tailwindcss/vite", { defaultExport: () => ({ name: "mock:tailwind" }) });
mock.module("nitro/vite", { namedExports: { nitro: () => ({ name: "mock:nitro" }) } });
mock.module(href("tooling/vite/grok-pwa-plugin.mjs"), { namedExports: { grokPwaPlugin: () => ({ name: "mock:grok" }) } });

// ── CODE-050 ───────────────────────────────────────────────────────────────────────────────────────────────

const { CALLBACK_PATH, ENV_NAMES, loadConfig, loadWebhookSecret } = await import("../../src/features/code-activity/server/config.server.ts");
const { generateKeyPairSync } = await import("node:crypto");
const PEM = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const caEnv = (patch = {}) => ({
  [ENV_NAMES.appId]: "1",
  [ENV_NAMES.appSlug]: "app",
  [ENV_NAMES.clientId]: "Iv1",
  [ENV_NAMES.clientSecret]: "client-secret",
  [ENV_NAMES.privateKey]: PEM,
  [ENV_NAMES.stateSecret]: "s".repeat(32),
  [ENV_NAMES.callbackUrl]: `https://app.example.test${CALLBACK_PATH}`,
  [ENV_NAMES.allowedOrigins]: "https://app.example.test",
  ...patch,
});

test("CODE-050: a short state secret, a non-https or non-allowlisted callback URL, or a short webhook secret is 'not configured'", () => {
  assert.equal(loadConfig(caEnv(), { production: true }).configured, true, "the baseline is valid");
  const short = loadConfig(caEnv({ [ENV_NAMES.stateSecret]: "s".repeat(31) }), { production: true });
  assert.equal(short.configured, false);
  assert.ok(short.invalid.includes(ENV_NAMES.stateSecret));
  const http = loadConfig(caEnv({ [ENV_NAMES.callbackUrl]: `http://app.example.test${CALLBACK_PATH}`, [ENV_NAMES.allowedOrigins]: "http://app.example.test" }), { production: true });
  assert.equal(http.configured, false);
  const foreign = loadConfig(caEnv({ [ENV_NAMES.callbackUrl]: `https://evil.example.test${CALLBACK_PATH}` }), { production: true });
  assert.equal(foreign.configured, false);
  assert.ok(foreign.invalid.includes(ENV_NAMES.callbackUrl));
  assert.equal(loadWebhookSecret({ [ENV_NAMES.webhookSecret]: "w".repeat(19) }), null);
  assert.equal(loadWebhookSecret({ [ENV_NAMES.webhookSecret]: "w".repeat(20) }), "w".repeat(20));
  for (const r of [short, http, foreign]) assert.ok(!JSON.stringify(r).includes("client-secret") && !JSON.stringify(r).includes("BEGIN PRIVATE KEY"), "values are never echoed");
});

test("CODE-050: with that configuration the start route and the webhook answer 503", async () => {
  const service = await import("../../src/features/code-activity/server/service.server.ts");
  const { toResponse } = await import("../../src/features/code-activity/server/http.server.ts");
  const notConfigured = loadConfig(caEnv({ [ENV_NAMES.stateSecret]: "short" }), { production: true });
  const user = { rpc: async () => assert.fail("no database call when not configured") };
  const res = toResponse(await service.startAuthorization({ config: notConfigured, github: null, admin: () => user }, { user, listId: "10000000-0000-4000-8000-000000000001", flow: "oauth" }));
  assert.equal(res.status, 503);
  const hook = await import("../../src/features/code-activity/server/webhook.server.ts");
  const body = JSON.stringify({ zen: "x" });
  const result = await hook.handleWebhook({ secret: loadWebhookSecret({ [ENV_NAMES.webhookSecret]: "w".repeat(19) }), admin: () => user }, new Request("https://app.example.test/api/public/code-activity/github/webhook", { method: "POST", body, headers: { "x-github-event": "ping", "x-github-delivery": "3f2504e0-4f89-41d3-9a0c-0305e82c3301", "x-hub-signature-256": "sha256=00" } }));
  assert.equal(result.status, 503);
});

// ── QA-040 ─────────────────────────────────────────────────────────────────────────────────────────────────

test("QA-040: resolveQaEnabled — flag 'false' is off everywhere, 'true' is on, unset follows development", async () => {
  const { resolveQaEnabled } = await import("../../src/features/qa/qa-gate.ts");
  for (const development of [true, false]) {
    assert.equal(resolveQaEnabled({ development, flag: "false" }), false);
    assert.equal(resolveQaEnabled({ development, flag: " FALSE " }), false);
    assert.equal(resolveQaEnabled({ development, flag: "true" }), true);
    assert.equal(resolveQaEnabled({ development, flag: undefined }), development);
  }
});

test("QA-040: useQaEnabled renders the QA tab absent on the first server render, even with the flag on", async () => {
  globalThis.__KATALIST_TEST_ENV__ = { DEV: true, VITE_QA_ENABLED: "true" };
  try {
    const React = await import("react");
    const { renderToString } = await import("react-dom/server");
    const { useQaEnabled } = await import("../../src/features/qa/use-qa-enabled.ts");
    const Probe = () => React.createElement("span", null, useQaEnabled() ? "qa-tab" : "no-qa-tab");
    assert.equal(renderToString(React.createElement(Probe)), "<span>no-qa-tab</span>");
  } finally {
    delete globalThis.__KATALIST_TEST_ENV__;
  }
});

// ── DES-022 ────────────────────────────────────────────────────────────────────────────────────────────────

test("DES-022: cover signing sends at most 100 keys per batch and asks for 3,600-second URLs", async () => {
  const { signDesignCovers } = await import("../../src/features/designs/covers-supabase.ts");
  const keys = Array.from({ length: 150 }, (_, i) => `list/design/${i}.png`);
  const urls = await signDesignCovers([...keys, keys[0], ""]);
  assert.equal(signCalls.length, 1);
  assert.equal(signCalls[0].bucket, "design-covers");
  assert.ok(signCalls[0].keys.length <= 100);
  assert.equal(new Set(signCalls[0].keys).size, signCalls[0].keys.length, "keys are de-duplicated");
  assert.equal(signCalls[0].ttl, 3600);
  assert.ok(urls.size <= 100);
});

// ── DEMO-004 / DEMO-005 ────────────────────────────────────────────────────────────────────────────────────

test("DEMO-004: roleForDemoList and projectDemoList return null for a non-member; the owner reads 'Owned by you'", async () => {
  const { roleForDemoList, projectDemoList } = await import("../../src/features/demo/visibility.ts");
  const list = { id: "l1", name: "Launch", ownerActorId: "p-owner", ownerLine: "Owned by Owner", role: "owner", members: [{ actorId: "p-owner", role: "owner", name: "Olive Owner" }, { actorId: "p-viewer", role: "view_only", name: "Vic" }] };
  assert.equal(roleForDemoList(list, "p-stranger"), null);
  assert.equal(projectDemoList(list, "p-stranger"), null);
  assert.equal(projectDemoList(list, "p-owner").ownerLine, "Owned by you");
  assert.equal(projectDemoList(list, "p-viewer").ownerLine, "Owned by Olive Owner");
  assert.equal(projectDemoList(list, "p-viewer").role, "view_only");
});

test("DEMO-005: Arjun's fixtures reach screens only through local-state, and every consumer gates local-state on a preview session (source)", () => {
  const files = walk(path.join(root, "src")).filter((f) => /\.(ts|tsx)$/.test(f));
  const rel = (f) => path.relative(root, f);
  const arjunImporters = files.filter((f) => /features\/demo\/arjun-workspace/.test(readFileSync(f, "utf8"))).map(rel).sort();
  const allowed = ["src/features/buckets/fixtures.ts", "src/features/court/fixtures.ts", "src/features/demo/seed.ts", "src/features/lists/fixtures.ts", "src/features/things/local-state.ts"];
  assert.deepEqual(arjunImporters.filter((f) => !allowed.includes(f)), [], "Arjun data imported outside the demo fixtures");
  const fixtureModules = /features\/(court|lists|buckets)\/fixtures|features\/demo\/seed|features\/things\/local-state/;
  const ungated = files
    .filter((f) => !allowed.includes(rel(f)) && !rel(f).startsWith("src/features/demo/"))
    .filter((f) => fixtureModules.test(readFileSync(f, "utf8")))
    .filter((f) => !/isPreviewSession|isPreviewMode|demoEnabled|preview\s*[?:&|]|\bpreview\)/.test(readFileSync(f, "utf8")))
    .map(rel);
  assert.deepEqual(ungated, [], "these modules read demo fixtures without any preview/demo gate");
});

test("DEMO-005: a real session is never a preview session, and demo data is off when demo mode is off", async () => {
  mock.module("@/hooks/useSession", { namedExports: { getStoredDemoSession: () => ({ user: { app_metadata: { provider: "demo" } } }) } });
  const realSession = { user: { id: "u1", app_metadata: { provider: "phone" } } };
  const demoSession = { user: { id: "p-arjun", app_metadata: { provider: "demo" } } };
  globalThis.__KATALIST_TEST_ENV__ = { VITE_KATALIST_DEMO_MODE: "true" };
  const { isPreviewSession } = await import("../../src/lib/session-mode.ts");
  try {
    assert.equal(isPreviewSession(realSession), false);
    assert.equal(isPreviewSession(demoSession), true);
    globalThis.__KATALIST_TEST_ENV__ = { VITE_KATALIST_DEMO_MODE: "false", VITE_KATALIST_ENV: "production" };
    assert.equal(isPreviewSession(demoSession), false, "a forged demo session is ignored when demo mode is off");
  } finally {
    delete globalThis.__KATALIST_TEST_ENV__;
  }
});

// ── NAV-002 ────────────────────────────────────────────────────────────────────────────────────────────────

test("NAV-002: sanitizeRedirectTarget accepts only same-app paths and rejects /\\evil.example and other backslash forms", async () => {
  const { sanitizeRedirectTarget } = await import("../../src/lib/validate-redirect.ts");
  assert.equal(sanitizeRedirectTarget("/lists/1?tab=hub"), "/lists/1?tab=hub");
  for (const bad of ["//evil.example", "https://evil.example", "/x?next=https://evil.example", "", 42, null]) assert.equal(sanitizeRedirectTarget(bad), "/", String(bad));
  for (const bad of ["/\\evil.example", "/\\/evil.example", "\\\\evil.example", "/\t/evil.example"]) {
    const out = sanitizeRedirectTarget(bad);
    assert.equal(new URL(out, "https://app.example.test").origin, "https://app.example.test", `${JSON.stringify(bad)} escapes the origin`);
    assert.equal(out, "/", `${JSON.stringify(bad)} must fall back to "/" (B-30)`);
  }
});

// ── NAV-009 ────────────────────────────────────────────────────────────────────────────────────────────────

test("NAV-009: the router's QueryClient never retries permission or not-found failures and retries a transient read once", async () => {
  const { retryReadOnce } = await import("../../src/lib/query-policy.ts");
  for (const error of [{ status: 401 }, { status: 403 }, { status: 404 }, { code: "42501" }, { code: "PGRST116" }, new Error("permission denied for table things"), new Error("JWT expired"), new Error("Thing not found")]) {
    assert.equal(retryReadOnce(0, error), false, JSON.stringify(error.message ?? error));
  }
  for (const error of [{ status: 503 }, new Error("Failed to fetch"), new Error("network error")]) {
    assert.equal(retryReadOnce(0, error), true, "first transient failure is retried");
    assert.equal(retryReadOnce(1, error), false, "only once");
  }
  assert.match(read("src/router.tsx"), /defaultOptions:\s*\{[\s\S]*queries:\s*\{\s*retry:\s*retryReadOnce\s*\}/, "the router installs retryReadOnce (source)");
});

// ── NAV-010 ────────────────────────────────────────────────────────────────────────────────────────────────

test("NAV-010: the Supabase proxy cannot be steered outside the allow-list with percent-encoded dot segments", async () => {
  process.env.SUPABASE_URL = "https://project.example.test";
  const { default: proxy } = await import("../../server/routes/supabase/[...path].ts");
  const attempts = [
    "/supabase/rest/v1/%2e%2e/%2e%2e/admin",
    "/supabase/rest/v1/%2e%2e%2f%2e%2e%2fadmin",
    "/supabase/rest/v1/..%2f..%2fadmin",
    "/supabase/storage/v1/%2E%2E/%2E%2E/pg-meta/v1/query",
    "/supabase/auth/v1/..%5c..%5cadmin",
  ];
  const escaped = [];
  for (const p of attempts) {
    proxied = [];
    try {
      await proxy({ url: `https://app.example.test${p}` });
    } catch {
      continue; // refused (404) — fine
    }
    for (const target of proxied) {
      const once = new URL(target);
      // What an upstream that decodes %2F / %5C once would resolve.
      const decoded = new URL(decodeURIComponent(once.pathname).replace(/\\/g, "/"), once.origin);
      if (once.origin !== "https://project.example.test" || !/^\/(auth|rest|storage|functions)\/v1(\/|$)/.test(decoded.pathname)) escaped.push(`${p} -> ${target}`);
    }
  }
  delete process.env.SUPABASE_URL;
  assert.deepEqual(escaped, [], "encoded dot segments escape the allow-list (B-31)");
});

// ── API-028 ────────────────────────────────────────────────────────────────────────────────────────────────

test("API-028: the Vite dev maintenance middleware still serves /api/version, matching production", async () => {
  const { default: factory } = await import("../../vite.config.ts");
  const config = factory({ command: "serve", isPreview: false, mode: "test" });
  const plugin = config.plugins.flat(Infinity).find((p) => p?.name === "katalist:reset-maintenance");
  assert.ok(plugin, "the dev maintenance plugin is registered");
  plugin.configureServer({ middlewares: { use: (fn) => viteMiddlewares.push(fn) } });
  const middleware = viteMiddlewares.at(-1);
  const run = (url) => {
    let nextCalled = false;
    const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end() {} };
    middleware({ url, method: "GET", headers: {} }, res, () => (nextCalled = true));
    return { nextCalled, status: res.statusCode };
  };
  const saved = process.env.KATALIST_MAINTENANCE;
  process.env.KATALIST_MAINTENANCE = "true";
  try {
    assert.equal(run("/api/lists/add-member").status, 503, "other routes are blocked");
    const version = run("/api/version");
    assert.equal(version.nextCalled, true, "/api/version must reach the app during maintenance (B-28)");
  } finally {
    if (saved === undefined) delete process.env.KATALIST_MAINTENANCE;
    else process.env.KATALIST_MAINTENANCE = saved;
  }
});

// ── BUILD-012 ──────────────────────────────────────────────────────────────────────────────────────────────

test("BUILD-012: npm run db:migrate without DATABASE_URL skips with exit 0 and never touches supabase/migrations", () => {
  const env = { ...process.env };
  delete env.DATABASE_URL;
  const run = spawnSync(process.execPath, [path.join(root, "scripts/migrate.mjs")], { cwd: root, env, encoding: "utf8", timeout: 20_000 });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /DATABASE_URL not set — skipping/);
  const text = read("scripts/migrate.mjs");
  assert.doesNotMatch(text.replace(/\/\*[\s\S]*?\*\//, ""), /supabase[/\\]migrations|"supabase"/, "the migrator must not read supabase/migrations");
  assert.match(text, /join\(dirname\(fileURLToPath\(import\.meta\.url\)\), "\.\.", "migrations"\)/);
  assert.equal(JSON.parse(read("package.json")).scripts["db:migrate"], "node scripts/migrate.mjs");
});
