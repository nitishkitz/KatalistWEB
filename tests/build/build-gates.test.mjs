import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

/**
 * Catalogue 05, BUILD-001, BUILD-002 and BUILD-015: the web release gates run as tests.
 * tsc and eslint run as child processes on the working tree (read-only: --noEmit, no --fix).
 * The Playwright config is evaluated in a child process under different environments; no browser starts.
 */
const root = path.resolve(import.meta.dirname, "..", "..");
const run = promisify(execFile);
const bin = (name) => path.join(root, "node_modules", ".bin", name);
const SLOW = { timeout: 600_000 };

test("BUILD-001: npm run typecheck (tsc --noEmit) exits 0", SLOW, async () => {
  const result = await run(bin("tsc"), ["--noEmit", "-p", "tsconfig.json"], { cwd: root, maxBuffer: 64 * 1024 * 1024 }).then(
    (r) => ({ code: 0, out: r.stdout + r.stderr }),
    (e) => ({ code: e.code ?? 1, out: `${e.stdout ?? ""}${e.stderr ?? ""}` }),
  );
  assert.equal(result.code, 0, `tsc reported errors:\n${result.out.split("\n").slice(0, 40).join("\n")}`);
});

test("BUILD-002: npm run lint (eslint .) reports 0 errors (warnings allowed)", SLOW, async () => {
  const out = await run(bin("eslint"), [".", "-f", "json"], { cwd: root, maxBuffer: 256 * 1024 * 1024 }).then(
    (r) => r.stdout,
    (e) => e.stdout ?? "",
  );
  let report;
  try {
    report = JSON.parse(out);
  } catch {
    assert.fail(`eslint did not produce a JSON report: ${String(out).slice(0, 400)}`);
  }
  const errors = report.flatMap((f) => f.messages.filter((m) => m.severity === 2).map((m) => `${path.relative(root, f.filePath)}:${m.line} ${m.ruleId} ${m.message}`));
  assert.deepEqual(errors, [], "eslint errors");
});

const configScript = `
const { default: config } = await import(${JSON.stringify(path.join(root, "playwright.config.ts"))});
console.log(JSON.stringify({ projects: config.projects.map((p) => p.name), webServer: config.webServer ?? null, baseURL: config.projects[0]?.use?.baseURL }));
`;
async function loadConfig(env) {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^KATALIST_(STAGING|LIVE|E2E|A_|B_|TEST_ACCOUNT|INCLUDE_PHONE)/.test(k) && k !== "CI"));
  const { stdout } = await run(process.execPath, ["--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", configScript], { cwd: root, env: { ...clean, ...env } });
  return JSON.parse(stdout.trim().split("\n").pop());
}
const STAGING = {
  KATALIST_STAGING_BASE_URL: "https://staging.example.test",
  KATALIST_TEST_ACCOUNT_EMAIL: "zz-test@example.test",
  KATALIST_TEST_ACCOUNT_PASSWORD: "not-a-real-password",
  KATALIST_STAGING_SUPABASE_URL: "https://staging-db.example.test",
  KATALIST_STAGING_SUPABASE_PUBLISHABLE_KEY: "pk",
};
const LIVE = {
  KATALIST_LIVE_BASE_URL: "https://live.example.test",
  KATALIST_A_PHONE: "+919000000001",
  KATALIST_B_PHONE: "+919000000002",
  KATALIST_LIVE_OTP: "000000",
  KATALIST_A_NAME: "A",
  KATALIST_B_NAME: "B",
};

test("BUILD-015: with no approval variables only preview projects register, on port 4173 with reuseExistingServer false", SLOW, async () => {
  const cfg = await loadConfig({});
  assert.ok(cfg.projects.every((n) => n.startsWith("preview-")), JSON.stringify(cfg.projects));
  assert.ok(cfg.projects.includes("preview-desktop"));
  assert.equal(cfg.baseURL, "http://localhost:4173");
  assert.equal(cfg.webServer.reuseExistingServer, false);
  assert.match(cfg.webServer.command, /--port 4173\b/);
  assert.equal(cfg.webServer.url, "http://localhost:4173");
});

test("BUILD-015: staging registers only with KATALIST_STAGING_ISOLATED=true, and live only with KATALIST_LIVE_TARGET_APPROVED=true", SLOW, async () => {
  assert.ok(!(await loadConfig(STAGING)).projects.includes("staging"), "credentials without the isolation acknowledgement");
  assert.ok(!(await loadConfig({ ...STAGING, KATALIST_STAGING_ISOLATED: "yes" })).projects.includes("staging"), "only the exact value true counts");
  const staging = await loadConfig({ ...STAGING, KATALIST_STAGING_ISOLATED: "true" });
  assert.ok(staging.projects.includes("staging"));
  assert.equal(staging.webServer, null, "a staging run never starts a local server");
  assert.ok(!(await loadConfig(LIVE)).projects.includes("live"), "live credentials without approval");
  const live = await loadConfig({ ...LIVE, KATALIST_LIVE_TARGET_APPROVED: "true" });
  assert.ok(live.projects.includes("live"));
  assert.ok(!live.projects.includes("staging"));
});

test("BUILD-015: KATALIST_E2E_PORT moves the preview server and base URL together", SLOW, async () => {
  const cfg = await loadConfig({ KATALIST_E2E_PORT: "4199" });
  assert.equal(cfg.baseURL, "http://localhost:4199");
  assert.match(cfg.webServer.command, /--port 4199\b/);
  assert.equal(cfg.webServer.reuseExistingServer, false);
});
