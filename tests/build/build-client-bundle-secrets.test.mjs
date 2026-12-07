import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

/**
 * Catalogue 05, SEC-020 and SEC-021: a real production build of the browser bundle with planted sentinel values.
 *
 * Only the Vite `client` environment is built (no SSR, no Nitro), into a throwaway directory under os.tmpdir(), so
 * nothing is written into the repository (.vercel/output, dist, .output stay untouched). Every server secret and
 * every bundled TURN variable is set to a unique sentinel before the config loads; the test then searches every
 * emitted file for each sentinel.
 */
const root = path.resolve(import.meta.dirname, "..", "..");

const SERVER_SECRETS = [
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
const TURN_VARS = ["VITE_TURN_CREDENTIAL", "VITE_TURN_USERNAME", "VITE_METERED_API_KEY"];
const sentinel = (name) => `KtSentinel_${name}_7c41e0`;

let outDir;
let emitted = [];
const savedEnv = {};
const savedCwd = process.cwd();

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

before(async () => {
  for (const name of [...SERVER_SECRETS, ...TURN_VARS, "VITE_TURN_URL", "NODE_ENV"]) savedEnv[name] = process.env[name];
  for (const name of [...SERVER_SECRETS, ...TURN_VARS]) process.env[name] = sentinel(name);
  process.env.VITE_TURN_URL = "turns:turn.example.test:5349";
  process.env.NODE_ENV = "production";
  outDir = mkdtempSync(path.join(tmpdir(), "katalist-sec020-"));
  process.chdir(root); // vite.config.ts reads .env files relative to process.cwd()
  const { createBuilder } = await import("vite");
  const builder = await createBuilder({
    root,
    mode: "production",
    logLevel: "error",
    environments: { client: { build: { outDir, emptyOutDir: true } } },
    // The Nitro plugin points the client outDir at .vercel/output/static; force the throwaway directory last.
    plugins: [
      {
        name: "katalist-test:client-outdir",
        enforce: "post",
        configEnvironment(name, config) {
          if (name === "client") {
            config.build ??= {};
            config.build.outDir = outDir;
            config.build.emptyOutDir = true;
          }
        },
      },
    ],
  });
  assert.equal(path.resolve(builder.environments.client.config.build.outDir), path.resolve(outDir), "the client build must not write into the repository");
  await builder.build(builder.environments.client);
  emitted = walk(outDir).filter((f) => /\.(js|mjs|css|html|json|map|txt|webmanifest)$/.test(f));
}, { timeout: 300_000 });

after(() => {
  process.chdir(savedCwd);
  for (const [k, v] of Object.entries(savedEnv)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  if (outDir) rmSync(outDir, { recursive: true, force: true });
});

const filesContaining = (needle) => emitted.filter((f) => readFileSync(f, "utf8").includes(needle)).map((f) => path.relative(outDir, f));

test("SEC-020: a production client build contains none of the planted server-secret sentinel values", () => {
  assert.ok(emitted.some((f) => f.endsWith(".js")), "the client build emitted JavaScript");
  const leaks = SERVER_SECRETS.map((name) => [name, filesContaining(sentinel(name))]).filter(([, files]) => files.length);
  assert.deepEqual(leaks, [], `server secrets reached the browser bundle: ${JSON.stringify(leaks)}`);
});

test("SEC-021: a production client build does not contain the TURN username, credential or Metered API key (B-06b)", () => {
  const leaks = TURN_VARS.map((name) => [name, filesContaining(sentinel(name))]).filter(([, files]) => files.length);
  assert.deepEqual(leaks, [], `TURN credentials are bundled into the browser build and should be minted by a server route: ${JSON.stringify(leaks)}`);
});
