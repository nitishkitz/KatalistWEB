import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { test, beforeEach, after } from "node:test";
import { BASE_ENV, bearer, call, createWorld, installRouteMocks, req, restoreEnv, root, setEnv } from "../support/api-route-fakes.mjs";

/**
 * Catalogue 05, section B6: Code Activity and public Bridge routes (CODE-020 to CODE-027, API-122).
 * Route-level checks run the real route modules against a scripted Supabase client; orchestration checks call the
 * service functions with scripted dependencies. GitHub and the model are never contacted.
 */
const world = createWorld();
installRouteMocks(world);
setEnv({ ...BASE_ENV });
after(restoreEnv);
beforeEach(() => world.reset());

const { CALLBACK_PATH, ENV_NAMES, loadConfig } = await import("../../src/features/code-activity/server/config.server.ts");
const { createGitHubClient } = await import("../../src/features/code-activity/server/github.server.ts");
const { toResponse } = await import("../../src/features/code-activity/server/http.server.ts");
const service = await import("../../src/features/code-activity/server/service.server.ts");
const workspace = await import("../../src/features/code-activity/server/workspace.server.ts");
const ai = await import("../../src/features/code-activity/server/ai.server.ts");
const thing = await import("../../src/features/code-activity/server/thing.server.ts");
const { randomToken } = await import("../../src/features/code-activity/server/crypto.server.ts");

const LIST = "10000000-0000-4000-8000-000000000001";
const CHANGE = "50000000-0000-4000-8000-000000000001";
const PROOF = "20000000-0000-4000-8000-000000000001";
const ACTOR = "60000000-0000-4000-8000-000000000001";
const KEY = "a0000000-0000-4000-8000-000000000001";
const SOURCE = "70000000-0000-4000-8000-000000000001";
const SHA = (c) => c.repeat(40);
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const cfg = loadConfig(
  {
    [ENV_NAMES.appId]: "1",
    [ENV_NAMES.appSlug]: "app",
    [ENV_NAMES.clientId]: "Iv1",
    [ENV_NAMES.clientSecret]: "client-secret",
    [ENV_NAMES.privateKey]: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    [ENV_NAMES.stateSecret]: "x".repeat(40),
    [ENV_NAMES.callbackUrl]: `http://localhost:8080${CALLBACK_PATH}`,
    [ENV_NAMES.allowedOrigins]: "http://localhost:8080",
  },
  { production: false },
);
assert.equal(cfg.configured, true);

/** A GitHub client that records every property access: any touch is a provider call. */
function trackingGitHub() {
  const touched = [];
  const github = new Proxy({}, { get: (_t, prop) => (touched.push(String(prop)), () => { throw new Error(`GitHub ${String(prop)} called`); }) });
  return { github, touched };
}
function rpcClient(label, handlers = {}, calls = []) {
  return {
    calls,
    rpc: async (name, args) => {
      calls.push({ label, name, args });
      const h = handlers[name];
      return (typeof h === "function" ? await h(args) : h) ?? { data: null, error: null };
    },
  };
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

// ── CODE-020 ───────────────────────────────────────────────────────────────────────────────────────────────

test("CODE-020: every bearer-authenticated code-activity route without a token returns 401 {error:'unauthorized'} with private, no-store and nosniff", async () => {
  const files = walk(path.join(root, "src/routes/api/code-activity")).filter((f) => f.endsWith(".ts") && !f.endsWith(path.join("authorize", "callback.ts")));
  assert.ok(files.length >= 20, `found ${files.length} code-activity routes`);
  for (const file of files) {
    const { Route } = await import(file);
    for (const method of Object.keys(Route.server.handlers)) {
      const body = method === "GET" ? undefined : { listId: LIST };
      const res = await call(Route, method, req(`/api/code-activity/x?listId=${LIST}`, { method, body }));
      const label = `${method} ${path.relative(root, file)}`;
      assert.equal(res.status, 401, label);
      assert.equal((await res.json()).error, "unauthorized", label);
      assert.equal(res.headers.get("cache-control"), "private, no-store", label);
      assert.equal(res.headers.get("x-content-type-options"), "nosniff", label);
    }
  }
  assert.deepEqual(world.dataCalls(), []);
});

// ── CODE-021 ───────────────────────────────────────────────────────────────────────────────────────────────

test("CODE-021: commit-detail with a bad sha, compare with an invalid ref, and commits with a bad path return 400 before any read", async () => {
  const get = async (p, query) => {
    const { Route } = await import(`../../src/routes/api/code-activity/${p}.ts`);
    return call(Route, "GET", req(`/api/code-activity/${p}?listId=${LIST}&${query}`, { method: "GET", headers: bearer() }));
  };
  const cases = [
    ["commit-detail", "sha=abc123"],
    ["commit-detail", `sha=${"g".repeat(40)}`],
    ["commit-detail", `sha=${"a".repeat(65)}`],
    ["commit-detail", ""],
    ["compare", `head=..%2Fmain&base=main`],
    ["compare", `head=main&base=${encodeURIComponent("bad ref")}`],
    ["compare", `head=main`],
    ["commits", `branch=main&path=${encodeURIComponent("../secrets")}`],
    ["commits", `branch=main&path=${encodeURIComponent("/etc/passwd")}`],
    ["commits", `branch=main&path=${"a".repeat(256)}`],
    ["commits", `branch=main&path=${encodeURIComponent("src/../../x")}`],
  ];
  for (const [p, query] of cases) {
    const res = await get(p, query);
    assert.equal(res.status, 400, `${p}?${query.slice(0, 60)}`);
  }
  assert.deepEqual(world.dataCalls(), [], "validation happens before any database or provider read");
});

// ── CODE-022 ───────────────────────────────────────────────────────────────────────────────────────────────

test("CODE-022: branches, change-stats, deployments and commits on a List where code_activity_connection_status denies access make no service-role connection read and no GitHub call", async () => {
  const denials = [
    { data: null, error: { code: "42501", message: "not allowed" } },
    { data: [], error: null },
    { data: [{ status: "active", needs_reverification: true }], error: null },
    { data: [{ status: "disconnected" }], error: null },
  ];
  for (const denial of denials) {
    const adminCalls = [];
    const { github, touched } = trackingGitHub();
    const deps = { config: cfg, github, admin: () => rpcClient("admin", {}, adminCalls) };
    const user = rpcClient("user", { code_activity_connection_status: denial });
    const results = [
      await workspace.branches(deps, { user, listId: LIST }),
      await workspace.changeStats(deps, { user, listId: LIST, items: `commit:${SHA("a")}` }),
      await workspace.deployments(deps, { user, listId: LIST }),
      await workspace.commits(deps, { user, listId: LIST, branch: "main", cursor: null, author: null, path: null, since: null, until: null }),
    ];
    for (const r of results) assert.equal(r.status, 403, JSON.stringify(denial));
    assert.deepEqual(adminCalls, [], "no service-role connection read");
    assert.deepEqual(touched, [], "no GitHub call");
    assert.equal(user.calls.filter((c) => c.name === "code_activity_connection_status").length, 4, "the database is asked first, as the caller");
  }
});

// ── CODE-023 ───────────────────────────────────────────────────────────────────────────────────────────────

const githubForStart = () => ({ installUrl: (s) => `https://github.com/apps/app/installations/new?state=${s}`, authorizeUrl: ({ state }) => `https://github.com/login/oauth/authorize?state=${state}` });

test("CODE-023: authorize/start from a non-owner returns 403 and sets no cookie", async () => {
  const user = rpcClient("user", { code_activity_start_authorization: { data: null, error: { code: "42501", message: "only the List Owner" } } });
  const result = await service.startAuthorization({ config: cfg, github: githubForStart(), admin: () => rpcClient("admin") }, { user, listId: LIST, flow: "oauth" });
  const res = toResponse(result);
  assert.equal(res.status, 403);
  assert.equal(res.headers.get("set-cookie"), null);
  assert.doesNotMatch(await res.text(), /only the List Owner/);
});

test("CODE-023: a successful authorize/start sets the nonce cookie with Path=/api/code-activity; HttpOnly; Secure; SameSite=Lax; Max-Age=600", async () => {
  for (const flow of ["oauth", "install"]) {
    const user = rpcClient("user", { code_activity_start_authorization: { data: null, error: null } });
    const res = toResponse(await service.startAuthorization({ config: cfg, github: githubForStart(), admin: () => rpcClient("admin") }, { user, listId: LIST, flow }));
    assert.equal(res.status, 200, flow);
    const cookie = res.headers.get("set-cookie");
    for (const part of ["ca_connect_nonce=", "Path=/api/code-activity", "HttpOnly", "Secure", "SameSite=Lax", "Max-Age=600"]) assert.ok(cookie.includes(part), `${flow}: ${part}`);
    assert.equal(res.headers.get("cache-control"), "private, no-store");
  }
});

// ── CODE-025 ───────────────────────────────────────────────────────────────────────────────────────────────

test("CODE-025: POST connection without the nonce cookie returns 403 and reads no proof", async () => {
  const adminCalls = [];
  const { github, touched } = trackingGitHub();
  const result = await service.connect({ config: cfg, github, admin: () => rpcClient("admin", {}, adminCalls) }, { userId: "u", user: rpcClient("user"), listId: LIST, proofId: PROOF, acknowledged: true, cookieHeader: null });
  assert.equal(result.status, 403);
  assert.deepEqual(adminCalls, []);
  assert.deepEqual(touched, []);
});

test("CODE-025: POST connection with a proof bound to another List or profile returns 403 or 409 and never connects", async () => {
  const nonce = randomToken();
  const adminCalls = [];
  const { github, touched } = trackingGitHub();
  const user = rpcClient("user");
  // The server-only proof lookup is keyed by proof, List, profile and nonce hash: a proof for another List or profile returns no row.
  const admin = () => rpcClient("admin", { code_activity_server_get_proof: { data: [], error: null } }, adminCalls);
  const result = await service.connect({ config: cfg, github, admin }, { userId: "u", user, listId: LIST, proofId: PROOF, acknowledged: true, cookieHeader: `ca_connect_nonce=${nonce}` });
  assert.ok([403, 409].includes(result.status), `got ${result.status}`);
  assert.equal(adminCalls[0].args.p_list_id, LIST);
  assert.equal(adminCalls[0].args.p_profile_id, "u");
  assert.deepEqual(touched, []);
  assert.equal(user.calls.filter((c) => c.name === "code_activity_connect").length, 0);
});

test("CODE-025: DELETE connection without confirm:true returns 400 and calls nothing", async () => {
  for (const confirm of [undefined, false, "true", 1]) {
    const user = rpcClient("user");
    const result = await service.disconnect({ user, listId: LIST, confirm });
    assert.equal(result.status, 400, String(confirm));
    assert.deepEqual(user.calls, []);
  }
});

// ── CODE-026 ───────────────────────────────────────────────────────────────────────────────────────────────

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
function aiSetup({ rpc = {}, stillAllowed = [true, true] } = {}) {
  const calls = [];
  const modelCalls = [];
  let checks = 0;
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes("/access_tokens")) return json({ token: "ghs_installation_token", expires_at: "x", repository_selection: "selected", permissions: { metadata: "read" }, repositories: [{ id: 501 }] });
    if (u.includes("/installation/repositories")) return json({ repositories: [{ id: 501, full_name: "acme/web" }] });
    if (u.includes("/pulls/7/files")) return json([{ filename: "src/nav.tsx", status: "modified", additions: 5, deletions: 1, patch: "@@ -1 +1 @@\n-a\n+b" }]);
    if (u.includes("/pulls/7")) return json({ title: "Responsive nav", body: "Menu", state: "open", head: { sha: SHA("a") }, additions: 5, deletions: 1, changed_files: 1, html_url: "https://github.com/acme/web/pull/7" });
    if (u.includes("/check-runs")) return json({ check_runs: [] });
    if (u.includes("/status")) return json({ statuses: [], total_count: 0 });
    return json({}, 404);
  };
  const defaults = {
    code_activity_ai_begin: { data: [{ o_connection_id: "30000000-0000-4000-8000-000000000001", o_generation: 3 }], error: null },
    code_activity_ai_still_allowed: () => ({ data: stillAllowed[checks++] ?? false, error: null }),
    code_activity_server_take_budget: { data: true, error: null },
    code_activity_change_for_read: { data: [{ connection_id: "c", generation: 1, id: CHANGE, kind: "pull_request", pr_number: 7, pr_state: "open", title: "stored", head_sha: SHA("a"), before_sha: null, head_ref: "nav", base_ref: "main", author_login: "ana", author_kind: "user", source_url: "https://github.com/acme/web/pull/7", last_activity_at: "2026-10-07T11:00:00.000Z" }], error: null },
    code_activity_server_connection_for_provider: { data: [{ o_installation_id: 77, o_repository_id: 501 }], error: null },
  };
  const client = (label) => rpcClient(label, { ...defaults, ...rpc }, calls);
  const aiFetch = async (url, init) => {
    modelCalls.push({ url, init });
    return json({ choices: [{ finish_reason: "stop", message: { content: '{"title":"T","description":"D","summary":"S"}' } }] });
  };
  return { calls, modelCalls, deps: { config: cfg, github: createGitHubClient({ config: cfg.config, fetchImpl }), admin: () => client("admin"), ai: { apiKey: "sk_test_sarvam_key_0123456789", model: "sarvam-105b" }, aiFetch }, user: client("user") };
}

for (const [name, fn] of [["draft", ai.generateDraft], ["summary", ai.summarize]]) {
  test(`CODE-026: changes/${name} with consent off returns 403 and calls neither GitHub nor the model`, async () => {
    const s = aiSetup({ rpc: { code_activity_ai_begin: { data: null, error: { code: "42501", message: "consent is off" } } } });
    const r = await fn(s.deps, { user: s.user, listId: LIST, changeId: CHANGE });
    assert.equal(r.status, 403);
    assert.equal(s.modelCalls.length, 0);
    assert.ok(!s.calls.some((c) => c.name === "code_activity_change_for_read"));
  });

  test(`CODE-026: changes/${name} over the database rate limit (SQLSTATE 54000) returns 429`, async () => {
    const s = aiSetup({ rpc: { code_activity_ai_begin: { data: null, error: { code: "54000", message: "rate" } } } });
    const r = await fn(s.deps, { user: s.user, listId: LIST, changeId: CHANGE });
    assert.equal(r.status, 429);
    assert.equal(s.modelCalls.length, 0);
  });

  test(`CODE-026: changes/${name} re-checks consent after the model call and discards the output when consent was withdrawn`, async () => {
    const s = aiSetup({ stillAllowed: [true, false] });
    const r = await fn(s.deps, { user: s.user, listId: LIST, changeId: CHANGE });
    assert.equal(s.modelCalls.length, 1, "the model was called once");
    assert.equal(r.status, 403);
    assert.equal(r.body.error, "consent_withdrawn");
    assert.ok(!JSON.stringify(r.body).includes('"S"') && !("summary" in r.body) && !("title" in r.body));
  });
}

// ── CODE-027 ───────────────────────────────────────────────────────────────────────────────────────────────

const draftBase = { listId: LIST, changeId: CHANGE, key: KEY, title: "Check nav", notes: null, assigneeActorId: ACTOR, dueAt: null, importance: "next", headSha: SHA("a"), acknowledgeSourceChange: false, aiGenerated: false };
const wsBase = { listId: LIST, sourceId: SOURCE, key: KEY, title: "Check nav", notes: null, assigneeActorId: ACTOR, dueAt: null, importance: "next", reviewedSha: SHA("a"), acknowledgeSourceChange: false };
const badFields = [
  ["empty title", { title: "" }],
  ["blank title", { title: "   " }],
  ["title over 300", { title: "t".repeat(301) }],
  ["notes over 8,000", { notes: "n".repeat(8001) }],
  ["bad importance", { importance: "urgent" }],
  ["bad ISO date", { dueAt: "2026-13-45" }],
  ["date without zone", { dueAt: "2026-12-07T10:00:00" }],
  ["unparseable instant", { dueAt: "2026-02-31T25:61:00Z" }],
];

test("CODE-027: drafts/confirm and workspace-confirm return 400 for a bad title, notes, importance or ISO date, and call no RPC", async () => {
  for (const [label, patch] of badFields) {
    const user = rpcClient("user", { confirm_code_activity_draft: { data: [{ o_thing_id: "t", o_replayed: false }], error: null }, confirm_code_activity_workspace_thing: { data: [{ o_thing_id: "t", o_replayed: false }], error: null } });
    const a = await thing.confirmDraft({ user, ...draftBase, ...patch });
    const b = await thing.confirmWorkspaceThing({ user, ...wsBase, ...patch });
    assert.equal(a.status, 400, `drafts/confirm: ${label}`);
    assert.equal(b.status, 400, `workspace-confirm: ${label}`);
    assert.deepEqual(user.calls, [], label);
  }
  const ok = rpcClient("user", { confirm_code_activity_draft: { data: [{ o_thing_id: "t", o_replayed: false }], error: null } });
  assert.equal((await thing.confirmDraft({ user: ok, ...draftBase, title: "t".repeat(300), notes: "n".repeat(8000), dueAt: "2026-12-08T09:00:00Z" })).status, 200, "the limits themselves are accepted");
});

// ── API-122 ────────────────────────────────────────────────────────────────────────────────────────────────

test("API-122: 1,000 Bridge redeem attempts in a minute from one IP are rate-limited", async () => {
  const { Route } = await import("../../src/routes/api/public/bridge/redeem.ts");
  world.rpc = () => ({ data: [], error: null });
  const statuses = new Map();
  for (let i = 0; i < 1000; i++) {
    const res = await call(Route, "POST", req("/api/public/bridge/redeem", { body: { token: `guess-${String(i).padStart(30, "0")}` }, headers: { "x-forwarded-for": "203.0.113.50", "x-real-ip": "203.0.113.50" } }));
    statuses.set(res.status, (statuses.get(res.status) ?? 0) + 1);
    if (res.status === 429) break; // a limiter has engaged; the remaining guesses are not needed
  }
  assert.ok((statuses.get(429) ?? 0) > 0, `no attempt was rate-limited: ${JSON.stringify([...statuses])} (B-22)`);
  assert.ok(world.log.filter((e) => e.kind === "rpc").length < 1000, "every guess reached the database");
});
