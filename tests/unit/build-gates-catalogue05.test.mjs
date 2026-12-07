import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { after, describe, test } from "node:test";

/**
 * Catalogue 05 build and release gates (BUILD-001, BUILD-002, BUILD-003, BUILD-015, SEC-020, SEC-021).
 *
 * - BUILD-001/002 run the real `tsc --noEmit` and `eslint . --quiet` on this checkout.
 * - SEC-020/021 run a real production `vite build` in a throwaway copy under the OS temp folder, with
 *   planted sentinel values for every server secret and for the TURN/Metered client variables, then search
 *   every emitted file. The copy has no .env files, the child gets an explicit minimal environment pointing
 *   Supabase at a dead local URL, and the build output never touches this checkout's dist/.output/.vercel.
 * - BUILD-003/015 read the CI workflow and import playwright.config.ts under controlled environments.
 *
 * These spawn real tools, so this file takes about two minutes of wall time (tsc is the slowest step).
 */
const root = path.resolve(import.meta.dirname, "..", "..");
const bin = (name) => path.join(root, "node_modules", ".bin", name);

function run(cmd, args, { cwd = root, env = process.env, timeoutMs = 540_000 } = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, out });
    });
  });
}
const tail = (s, n = 4000) => (s.length > n ? "…" + s.slice(-n) : s);

// ---- sentinel build (SEC-020, SEC-021) ---------------------------------------------------------------
const SERVER_SECRETS = {
  SUPABASE_SERVICE_ROLE_KEY: "SENTINEL_srv_service_role_c05",
  CRON_SECRET: "SENTINEL_srv_cron_c05",
  FIREBASE_SERVICE_ACCOUNT: '{"type":"service_account","private_key":"SENTINEL_srv_firebase_c05"}',
  SARVAM_API_KEY: "SENTINEL_srv_sarvam_c05",
  CODE_ACTIVITY_GITHUB_CLIENT_SECRET: "SENTINEL_srv_ca_client_secret_c05",
  CODE_ACTIVITY_GITHUB_PRIVATE_KEY: "SENTINEL_srv_ca_private_key_c05",
  CODE_ACTIVITY_GITHUB_WEBHOOK_SECRET: "SENTINEL_srv_ca_webhook_c05",
  CODE_ACTIVITY_STATE_SECRET: "SENTINEL_srv_ca_state_c05",
  CODE_ACTIVITY_SARVAM_API_KEY: "SENTINEL_srv_ca_sarvam_c05",
  QA_VAULT_KEYS: '{"1":"SENTINEL_srv_qa_vault_c05"}',
  ASSISTANT_ACTION_SECRET: "SENTINEL_srv_assistant_action_c05",
  COEY_SCHEDULER_SECRET: "SENTINEL_srv_coey_scheduler_c05",
  KATALIST_STATIC_LOGIN_CODE: "SENTINEL_srv_static_login_c05",
};
const CLIENT_TURN = {
  VITE_TURN_CREDENTIAL: "SENTINEL_cli_turn_credential_c05",
  VITE_TURN_USERNAME: "SENTINEL_cli_turn_username_c05",
  VITE_METERED_API_KEY: "SENTINEL_cli_metered_key_c05",
};
const sentinelOf = (value) => value.match(/SENTINEL_[a-z_]+_c05/)[0];

const work = mkdtempSync(path.join(tmpdir(), "katalist-c05-build-"));
after(() => rmSync(work, { recursive: true, force: true }));

function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const buildPromise = (async () => {
  for (const entry of ["src", "server", "public", "tooling", "scripts", "migrations", "package.json", "vite.config.ts", "tsconfig.json", "components.json"]) {
    if (existsSync(path.join(root, entry))) cpSync(path.join(root, entry), path.join(work, entry), { recursive: true });
  }
  symlinkSync(path.join(root, "node_modules"), path.join(work, "node_modules"), "dir");
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TMPDIR: process.env.TMPDIR ?? tmpdir(),
    NODE_ENV: "production",
    NITRO_PRESET: "node-server",
    VITE_SUPABASE_URL: "http://127.0.0.1:9",
    VITE_SUPABASE_PUBLISHABLE_KEY: "e2e-fixture-key",
    VITE_SUPABASE_PROJECT_ID: "e2e-fixture",
    SUPABASE_URL: "http://127.0.0.1:9",
    SUPABASE_PUBLISHABLE_KEY: "e2e-fixture-key",
    ...SERVER_SECRETS,
    ...CLIENT_TURN,
  };
  const result = await run(bin("vite"), ["build"], { cwd: work, env });
  const outDir = path.join(work, ".output");
  const files = walk(outDir).concat(walk(path.join(work, "dist")));
  const contents = new Map(files.map((f) => [path.relative(work, f), readFileSync(f, "latin1")]));
  return { result, contents };
})();
const hits = (contents, sentinel, prefix = "") =>
  [...contents].filter(([file, body]) => file.startsWith(prefix) && body.includes(sentinel)).map(([file]) => file);

// ---- typecheck and lint (BUILD-001, BUILD-002) ------------------------------------------------------
const tscPromise = run(bin("tsc"), ["--noEmit"]);
const eslintPromise = run(bin("eslint"), [".", "--quiet", "--format", "json"]);

describe("catalogue 05 build gates", { concurrency: true }, () => {
  test("BUILD-001: `npm run typecheck` (tsc --noEmit) exits 0 on this checkout", { timeout: 600_000 }, async () => {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
    assert.equal(pkg.scripts.typecheck, "tsc --noEmit");
    const { code, signal, out } = await tscPromise;
    assert.equal(signal, null, "tsc was killed by the timeout");
    assert.equal(code, 0, tail(out));
  });

  test("BUILD-002: `npm run lint` (eslint .) reports 0 errors on this checkout", { timeout: 600_000 }, async () => {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
    assert.equal(pkg.scripts.lint, "eslint .");
    const { signal, out } = await eslintPromise;
    assert.equal(signal, null, "eslint was killed by the timeout");
    const json = out.slice(out.indexOf("["), out.lastIndexOf("]") + 1);
    const report = JSON.parse(json);
    const errors = report.flatMap((f) =>
      f.messages.filter((m) => m.severity === 2).map((m) => `${path.relative(root, f.filePath)}:${m.line}:${m.column} ${m.ruleId ?? "parse"} ${m.message}`),
    );
    assert.deepEqual(errors, [], `eslint errors:\n${errors.join("\n")}`);
  });

  test("SEC-020: a production vite build contains none of the planted server secret values", { timeout: 600_000 }, async () => {
    const { result, contents } = await buildPromise;
    assert.equal(result.code, 0, tail(result.out));
    assert.ok([...contents.keys()].some((f) => f.startsWith(".output/public/assets/") && f.endsWith(".js")), "the build emitted client assets");
    const leaks = Object.entries(SERVER_SECRETS)
      .map(([name, value]) => [name, hits(contents, sentinelOf(value))])
      .filter(([, files]) => files.length > 0)
      .map(([name, files]) => `${name} in ${files.join(", ")}`);
    assert.deepEqual(leaks, [], "server secret values must never be emitted into build output");
  });

  test("SEC-021: the client bundle carries no TURN credential, TURN username or Metered API key", { timeout: 600_000 }, async () => {
    const { result, contents } = await buildPromise;
    assert.equal(result.code, 0, tail(result.out));
    const leaks = Object.entries(CLIENT_TURN)
      .map(([name, value]) => [name, hits(contents, value, ".output/public/").concat(hits(contents, value, "dist/"))])
      .filter(([, files]) => files.length > 0)
      .map(([name, files]) => `${name} in ${files.join(", ")}`);
    assert.deepEqual(leaks, [], "TURN credentials must be minted by a server route, not bundled (B-06b)");
  });
});

// ---- CI gate (BUILD-003) -----------------------------------------------------------------------------
test("BUILD-003: the quality workflow runs npm test, typecheck, lint and build on every pull request and on pushes to main and dev", () => {
  const yml = readFileSync(path.join(root, ".github", "workflows", "quality.yml"), "utf8");
  assert.match(yml, /^on:\s*\n\s+pull_request:/m);
  assert.match(yml, /push:\s*\n\s+branches:\s*\[\s*main,\s*dev\s*\]/);
  for (const step of ["npm test", "npm run typecheck", "npm run lint", "npm run build:app"]) {
    assert.match(yml, new RegExp(`- run: ${step.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "m"), step);
  }
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  assert.match(pkg.scripts.test, /--test 'tests\/unit\/\*\*\/\*\.test\.mjs'$/);
});

// ---- Playwright project gating (BUILD-015) -----------------------------------------------------------
const GATE_VARS = [
  "KATALIST_STAGING_ISOLATED", "KATALIST_STAGING_BASE_URL", "KATALIST_TEST_ACCOUNT_EMAIL", "KATALIST_TEST_ACCOUNT_PASSWORD",
  "KATALIST_STAGING_SUPABASE_URL", "KATALIST_STAGING_SUPABASE_PUBLISHABLE_KEY", "KATALIST_LIVE_TARGET_APPROVED",
  "KATALIST_LIVE_BASE_URL", "KATALIST_A_PHONE", "KATALIST_B_PHONE", "KATALIST_LIVE_OTP", "KATALIST_A_NAME", "KATALIST_B_NAME",
  "KATALIST_E2E_PORT", "KATALIST_INCLUDE_PHONE_VIEWPORT",
];
let loadCount = 0;
async function loadPlaywrightConfig(vars) {
  const saved = Object.fromEntries(GATE_VARS.map((k) => [k, process.env[k]]));
  for (const k of GATE_VARS) delete process.env[k];
  Object.assign(process.env, vars);
  try {
    const url = pathToFileURL(path.join(root, "playwright.config.ts")).href + `?c05=${++loadCount}`;
    return (await import(url)).default;
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}
const STAGING_FULL = {
  KATALIST_STAGING_BASE_URL: "https://staging.invalid", KATALIST_TEST_ACCOUNT_EMAIL: "qa@example.invalid",
  KATALIST_TEST_ACCOUNT_PASSWORD: "x", KATALIST_STAGING_SUPABASE_URL: "https://staging-db.invalid",
  KATALIST_STAGING_SUPABASE_PUBLISHABLE_KEY: "k",
};
const LIVE_FULL = {
  KATALIST_LIVE_BASE_URL: "https://live.invalid", KATALIST_A_PHONE: "+10000000001", KATALIST_B_PHONE: "+10000000002",
  KATALIST_LIVE_OTP: "000000", KATALIST_A_NAME: "A", KATALIST_B_NAME: "B",
};
const names = (cfg) => cfg.projects.map((p) => p.name);

describe("BUILD-015 Playwright project gating", () => {
  test("BUILD-015: with no approval variables only preview projects register, on port 4173, with a fresh server", async () => {
    const cfg = await loadPlaywrightConfig({});
    assert.deepEqual(names(cfg).filter((n) => !n.startsWith("preview-")), []);
    assert.ok(names(cfg).includes("preview-desktop"));
    for (const p of cfg.projects) assert.equal(p.use.baseURL, "http://localhost:4173", p.name);
    assert.equal(cfg.webServer.url, "http://localhost:4173");
    assert.match(cfg.webServer.command, /--port 4173\b/);
    assert.equal(cfg.webServer.reuseExistingServer, false);
  });

  test("BUILD-015: staging values without KATALIST_STAGING_ISOLATED=true do not register the staging project", async () => {
    for (const isolated of [undefined, "false", "1", "TRUE"]) {
      const vars = { ...STAGING_FULL, ...(isolated === undefined ? {} : { KATALIST_STAGING_ISOLATED: isolated }) };
      const cfg = await loadPlaywrightConfig(vars);
      assert.ok(!names(cfg).includes("staging"), `KATALIST_STAGING_ISOLATED=${isolated}`);
      assert.ok(cfg.webServer, "the local preview server stays configured");
    }
  });

  test("BUILD-015: KATALIST_STAGING_ISOLATED=true with the full staging set registers staging and no live project", async () => {
    const cfg = await loadPlaywrightConfig({ ...STAGING_FULL, KATALIST_STAGING_ISOLATED: "true" });
    assert.ok(names(cfg).includes("staging"));
    assert.ok(!names(cfg).includes("live"));
    const missingOne = await loadPlaywrightConfig({ ...STAGING_FULL, KATALIST_STAGING_ISOLATED: "true", KATALIST_TEST_ACCOUNT_PASSWORD: "" });
    assert.ok(!names(missingOne).includes("staging"), "a missing staging credential keeps staging off");
  });

  test("BUILD-015: live values register the live project only with KATALIST_LIVE_TARGET_APPROVED=true", async () => {
    const unapproved = await loadPlaywrightConfig(LIVE_FULL);
    assert.ok(!names(unapproved).includes("live"));
    const approved = await loadPlaywrightConfig({ ...LIVE_FULL, KATALIST_LIVE_TARGET_APPROVED: "true" });
    assert.ok(names(approved).includes("live"));
    assert.ok(!names(approved).includes("staging"));
  });

  test("BUILD-015: KATALIST_E2E_PORT moves every preview project and the web server together", async () => {
    const cfg = await loadPlaywrightConfig({ KATALIST_E2E_PORT: "4184" });
    for (const p of cfg.projects) assert.equal(p.use.baseURL, "http://localhost:4184", p.name);
    assert.equal(cfg.webServer.url, "http://localhost:4184");
    assert.equal(cfg.webServer.reuseExistingServer, false);
  });
});
