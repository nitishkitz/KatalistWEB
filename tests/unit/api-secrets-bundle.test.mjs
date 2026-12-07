import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

/**
 * Catalogue 05, section B7 (secrets and environment handling): static checks of client-reachable source.
 * "Client-reachable" follows the brief for this suite: any file under src/ that does not end in `.server.ts`
 * (server/ is excluded entirely). No build is run; a value can reach the browser bundle only through
 * `import.meta.env.VITE_*`, a Vite `define`, a widened `envPrefix`, or a literal in client source.
 */
const root = path.resolve(import.meta.dirname, "..", "..");
const rel = (f) => path.relative(root, f);
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}
const SOURCE_EXT = /\.(ts|tsx|js|jsx|mjs)$/;
const srcFiles = walk(path.join(root, "src")).filter((f) => SOURCE_EXT.test(f));
const clientReachable = srcFiles.filter((f) => !f.endsWith(".server.ts"));
const read = (f) => readFileSync(f, "utf8");

const SECRET_NAMES = [
  "SUPABASE_SERVICE_ROLE_KEY",
  "CRON_SECRET",
  "FIREBASE_SERVICE_ACCOUNT",
  "SARVAM_API_KEY",
  "CODE_ACTIVITY_GITHUB_CLIENT_SECRET",
  "CODE_ACTIVITY_GITHUB_PRIVATE_KEY",
  "CODE_ACTIVITY_STATE_SECRET",
  "CODE_ACTIVITY_GITHUB_WEBHOOK_SECRET",
  "CODE_ACTIVITY_SARVAM_API_KEY",
  "QA_VAULT_KEYS",
  "ASSISTANT_ACTION_SECRET",
  "COEY_SCHEDULER_SECRET",
  "KATALIST_STATIC_LOGIN_CODE",
  "KATALIST_AUTH_LIMIT_SECRET",
];

test("SEC-020: no client-reachable source reads a server secret through import.meta.env or a VITE_-prefixed alias (static check, no build)", () => {
  const hits = [];
  for (const file of clientReachable) {
    const text = read(file);
    for (const name of SECRET_NAMES) {
      if (new RegExp(`import\\.meta\\.env\\.(VITE_)?${name}\\b|\\bVITE_${name}\\b`).test(text)) hits.push(`${rel(file)}: ${name}`);
    }
  }
  assert.deepEqual(hits, []);
});

test("SEC-020: the Vite config neither widens envPrefix nor defines any server secret into the client bundle (static check)", () => {
  const config = read(path.join(root, "vite.config.ts"));
  assert.doesNotMatch(config, /envPrefix\s*:/, "envPrefix must stay at the default VITE_");
  const define = config.match(/\bdefine\s*:\s*\{[\s\S]*?\n\s*\}/)?.[0] ?? "";
  for (const name of SECRET_NAMES) assert.ok(!define.includes(name), `vite define exposes ${name}`);
  assert.doesNotMatch(define, /process\.env\b(?!\.NODE_ENV)/, "vite define must not inline process.env wholesale");
});

test("SEC-020: client-reachable modules outside the server route handlers never read a server secret from process.env (static check)", () => {
  const hits = [];
  for (const file of clientReachable) {
    const r = rel(file);
    if (r.startsWith(path.join("src", "routes", "api") + path.sep)) continue; // TanStack Start server handlers
    const text = read(file);
    for (const name of SECRET_NAMES) if (new RegExp(`process\\.env(\\.|\\[["'])${name}\\b`).test(text)) hits.push(`${r}: ${name}`);
  }
  assert.deepEqual(hits, []);
});

test("SEC-021: VITE_TURN_CREDENTIAL, VITE_TURN_USERNAME and VITE_METERED_API_KEY are not referenced by client-reachable source (static check)", () => {
  const hits = [];
  for (const file of clientReachable) {
    const text = read(file);
    for (const name of ["VITE_TURN_CREDENTIAL", "VITE_TURN_USERNAME", "VITE_METERED_API_KEY"]) {
      if (text.includes(name)) hits.push(`${rel(file)}: ${name}`);
    }
  }
  assert.deepEqual(hits, [], "TURN credentials must be minted by a server route, not bundled (B-06b)");
});

test("SEC-023: netlify.toml does not commit VITE_KATALIST_FIXED_OTP for a deployment pointed at a shared Supabase project", () => {
  const toml = read(path.join(root, "netlify.toml"));
  const pointsAtProject = /VITE_SUPABASE_URL\s*=\s*"https:\/\/[a-z0-9]+\.supabase\.co"/.test(toml);
  const fixedOtp = toml.match(/VITE_KATALIST_FIXED_OTP\s*=\s*"([^"]*)"/)?.[1];
  assert.ok(!(pointsAtProject && fixedOtp), `netlify.toml commits VITE_KATALIST_FIXED_OTP="${fixedOtp}" for a hosted Supabase project (B-06c)`);
});

// ── SEC-027 ────────────────────────────────────────────────────────────────────────────────────────────────

/** Local import graph over src/ and server/ (relative and `@/` specifiers only). */
function importGraph() {
  const files = [...srcFiles, ...walk(path.join(root, "server")).filter((f) => SOURCE_EXT.test(f))];
  const resolveSpec = (from, spec) => {
    let base;
    if (spec.startsWith("@/")) base = path.join(root, "src", spec.slice(2));
    else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
    else return null;
    for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) if (existsSync(c) && statSync(c).isFile()) return c;
    return null;
  };
  const importers = new Map();
  for (const file of files) {
    const text = read(file);
    for (const m of text.matchAll(/(?:import|export)\s[^"'`]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)) {
      const target = resolveSpec(file, m[1] ?? m[2]);
      if (!target) continue;
      if (!importers.has(target)) importers.set(target, new Set());
      importers.get(target).add(file);
    }
  }
  return importers;
}
const serverOnly = (f) => f.endsWith(".server.ts") || rel(f).startsWith("server" + path.sep) || rel(f).startsWith(path.join("src", "routes", "api") + path.sep);

test("SEC-027: src/lib/auth/preview.ts (PREVIEW_CLIENT_SECRET) is imported only through server-only modules, never from client-reachable code", () => {
  const importers = importGraph();
  const target = path.join(root, "src/lib/auth/preview.ts");
  // Every module that (transitively) pulls in preview.ts, stopping at server-only boundaries.
  const reached = new Set();
  const queue = [target];
  while (queue.length) {
    const file = queue.shift();
    for (const importer of importers.get(file) ?? []) {
      if (serverOnly(importer) || reached.has(importer)) continue;
      reached.add(importer);
      queue.push(importer);
    }
  }
  // A client-reachable module in that chain is acceptable only if nothing client-reachable imports it (it is dead
  // or reached solely from server-only code). A route component, the router or the app shell must never be in it.
  const exposed = [...reached].filter((f) => rel(f).startsWith(path.join("src", "routes") + path.sep) || /src\/(router|client|main|app)\.tsx?$/.test(rel(f)) || [...(importers.get(f) ?? [])].some((i) => !serverOnly(i) && !reached.has(i)));
  assert.deepEqual(exposed.map(rel), [], `preview.ts is reachable from client code via: ${[...reached].map(rel).join(", ")}`);
});

// ── SEC-024 is in api-secrets-sweep.test.mjs; BUILD-013 (partial) follows ───────────────────────────────────

test("BUILD-013: every required server and client variable named by the catalogue is read by the code that needs it (static check)", () => {
  const all = [...srcFiles, ...walk(path.join(root, "server")).filter((f) => SOURCE_EXT.test(f))].map(read).join("\n");
  const required = [
    "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SERVICE_ROLE_KEY", "CRON_SECRET", "ASSISTANT_ACTION_SECRET", "FIREBASE_SERVICE_ACCOUNT",
    "SARVAM_API_KEY", "SARVAM_MODEL", "KATALIST_PHONE_AUTH_MODE", "KATALIST_BACKGROUND_JOBS_ENABLED", "VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY",
  ];
  // VITE_SUPABASE_PROJECT_ID is listed by the catalogue but no app code reads it, so it is not asserted here.
  const missing = required.filter((name) => !new RegExp(`\\b${name}\\b`).test(all));
  assert.deepEqual(missing, []);
});

test("BUILD-013: the service-role clients fail fast and name the missing variable when Supabase server configuration is absent", async () => {
  const saved = { url: process.env.SUPABASE_URL, vurl: process.env.VITE_SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY };
  delete process.env.SUPABASE_URL;
  delete process.env.VITE_SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  try {
    const { getSupabaseAdmin } = await import("../../server/lib/supabase-admin.ts");
    assert.throws(() => getSupabaseAdmin(), /SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set/);
    const { supabaseAdmin } = await import("../../src/integrations/supabase/client.server.ts");
    const errors = [];
    const original = console.error;
    console.error = (...a) => errors.push(a.join(" "));
    try {
      assert.throws(() => supabaseAdmin.rpc, /Missing Supabase environment variable\(s\): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY/);
    } finally {
      console.error = original;
    }
  } finally {
    for (const [k, v] of [["SUPABASE_URL", saved.url], ["VITE_SUPABASE_URL", saved.vurl], ["SUPABASE_SERVICE_ROLE_KEY", saved.key]]) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
});
