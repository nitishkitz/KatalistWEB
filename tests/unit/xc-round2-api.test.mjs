import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { after, beforeEach, test } from "node:test";
import { BASE_ENV, GOOD_TOKEN, OTHER_ID, OTHER_TOKEN, USER_ID, call, createWorld, installRouteMocks, req, restoreEnv, setEnv } from "../support/api-route-fakes.mjs";

/**
 * Catalogue 07, rows XC-API-001, XC-API-002 and XC-API-003: Code Activity API routes, run in process.
 *
 * The real route modules run with the real `authenticate`, `buildDeps`, GitHub client, meter and services. Only the
 * Supabase client (scripted by `dbRpc` below, modelled on the SQL in supabase/migrations/2026100718*_code_activity_*.sql
 * and 20261008100000_code_activity_workspace_creation.sql) and `globalThis.fetch` (a fake GitHub and a fake model) are
 * replaced. Any other outbound request fails the test. Nothing opens a socket.
 *
 * Callers: GOOD_TOKEN is the List owner, COLLAB_TOKEN a collaborator, OTHER_TOKEN a signed-in stranger (no membership).
 */
const world = createWorld();
installRouteMocks(world);

const LIST = "10000000-0000-4000-8000-000000000001";
const CONN = "30000000-0000-4000-8000-000000000001";
const CHANGE = "50000000-0000-4000-8000-000000000001";
const SOURCE = "70000000-0000-4000-8000-000000000001";
const SOURCE_2 = "70000000-0000-4000-8000-000000000002";
const LEASE = "80000000-0000-4000-8000-000000000001";
const ACTOR = "60000000-0000-4000-8000-000000000001";
const KEY_1 = "a0000000-0000-4000-8000-000000000001";
const KEY_2 = "a0000000-0000-4000-8000-000000000002";
const COLLAB_TOKEN = "collab-token";
const COLLAB_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
world.users[COLLAB_TOKEN] = COLLAB_ID;
const MEMBERS = new Map([[USER_ID, "owner"], [COLLAB_ID, "collaborator"]]);

const REPO = "acme/web";
const REPO_ID = 501;
const INSTALLATION = 77;
/** Reachable by the same installation but NOT selected for this List: it must never appear anywhere. */
const OTHER_REPO = "acme/secret-other";
const OTHER_REPO_ID = 999;
const SHA = (c) => c.repeat(40);

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
setEnv({
  ...BASE_ENV,
  NODE_ENV: "test",
  CODE_ACTIVITY_GITHUB_APP_ID: "1",
  CODE_ACTIVITY_GITHUB_APP_SLUG: "katalist-test",
  CODE_ACTIVITY_GITHUB_CLIENT_ID: "Iv1.test",
  CODE_ACTIVITY_GITHUB_CLIENT_SECRET: "client-secret-for-tests",
  CODE_ACTIVITY_GITHUB_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  CODE_ACTIVITY_STATE_SECRET: "s".repeat(40),
  CODE_ACTIVITY_GITHUB_CALLBACK_URL: "http://localhost:8080/api/code-activity/github/authorize/callback",
  CODE_ACTIVITY_ALLOWED_ORIGINS: "http://localhost:8080",
  CODE_ACTIVITY_SARVAM_API_KEY: "sk_test_sarvam_key_0123456789",
  CODE_ACTIVITY_SARVAM_MODEL: undefined,
});

// ---- the database, as the SQL behaves ----------------------------------------------------------------------

let db;
const ok = (data) => ({ data, error: null });
const denied = () => ({ data: null, error: { code: "42501", message: "not allowed" } });
const changeRow = { id: CHANGE, connection_id: CONN, generation: 1, kind: "pull_request", pr_number: 7, pr_state: "open", title: "stored", head_sha: SHA("a"), before_sha: null, head_ref: "nav", base_ref: "main", author_login: "ana", author_kind: "user", source_url: `https://github.com/${REPO}/pull/7`, last_activity_at: "2026-10-07T11:00:00.000Z" };
const feedRow = { id: CHANGE, kind: "pull_request", title: "Responsive nav", pr_number: 7, pr_state: "open", author_login: "ana", author_kind: "user", head_ref: "nav", base_ref: "main", head_sha: SHA("a"), source_url: `https://github.com/${REPO}/pull/7`, last_activity_at: "2026-10-07T11:00:00.000Z", check_state: "passed", checks_revision: SHA("a") };
const OTHER_LIST = "10000000-0000-4000-8000-000000000002";
const PROOFS = [
  { list_id: LIST, proof_id: "20000000-0000-4000-8000-000000000001", repository_full_name: REPO, visibility: "private", repository_updated_at: "2026-10-07T10:00:00Z" },
  { list_id: OTHER_LIST, proof_id: "20000000-0000-4000-8000-000000000002", repository_full_name: OTHER_REPO, visibility: "private", repository_updated_at: "2026-10-07T10:00:00Z" },
];

function resetDb() {
  db = { budget: true, things: [], receipts: new Map(), sources: [], finished: [] };
  world.rpc = dbRpc;
}

function dbRpc({ role, token, name, args }) {
  if (role === "admin") {
    switch (name) {
      case "code_activity_server_connection_for_provider":
        if (args.p_list_id !== LIST) return ok([]);
        if (args.p_expected_connection_id && args.p_expected_connection_id !== CONN) return ok([]);
        return ok([{ o_connection_id: CONN, o_installation_id: INSTALLATION, o_repository_id: REPO_ID, o_generation: 1 }]);
      case "code_activity_server_take_budget":
        return ok(db.budget);
      case "code_activity_server_record_workspace_source":
        if (args.p_list_id !== LIST || args.p_connection_id !== CONN || args.p_generation !== 1) return denied();
        db.sources.push(args);
        return ok(SOURCE);
      case "code_activity_server_finish_refresh":
        db.finished.push(args);
        return ok(true);
      default:
        return ok(null);
    }
  }
  const uid = world.users[token];
  const member = args?.p_list_id === LIST ? MEMBERS.get(uid) : undefined;
  switch (name) {
    // code_activity_enabled_for = can_view_list AND flags: a non-member gets no row at all.
    case "code_activity_connection_status":
      return ok(member ? [{ status: "active", repository_full_name: REPO, last_synced_at: "2026-10-07T11:05:00Z", sync_status: "ok", needs_reverification: false }] : []);
    case "code_activity_is_enabled":
      return ok(Boolean(member));
    case "code_activity_ai_status":
      return ok(member ? [{ o_available: true, o_consent: true }] : []);
    case "code_activity_ai_begin":
      return member ? ok([{ o_connection_id: CONN, o_generation: 1 }]) : denied();
    case "code_activity_ai_still_allowed":
      return ok(Boolean(member));
    case "code_activity_change_for_read":
      return ok(member && args.p_change_id === CHANGE ? [changeRow] : []);
    case "code_activity_feed":
      return ok(member ? [feedRow] : []);
    case "code_activity_begin_refresh":
      return member ? ok([{ o_connection_id: CONN, o_generation: 1, o_lease_token: LEASE }]) : denied();
    case "code_activity_assignee_candidates":
      return ok(member ? [{ actor_id: ACTOR, name: "Owner", role: "owner", is_self: member === "owner" }] : []);
    case "code_activity_set_consent":
      return member === "owner" ? ok(null) : denied();
    case "code_activity_list_selection_proofs":
      return ok(member === "owner" ? PROOFS.filter((p) => p.list_id === args.p_list_id) : []);
    case "confirm_code_activity_workspace_thing": {
      // Receipt table keyed by (actor, List, idempotency key); a repeat of the same content replays the first result.
      if (!uid) return denied();
      const receiptKey = `${uid}:${args.p_list_id}:${args.p_idempotency_key}`;
      const hash = JSON.stringify([args.p_list_id, args.p_source_id, args.p_title, args.p_notes, args.p_assignee_actor_id, args.p_due_at, args.p_importance, args.p_reviewed_sha, args.p_acknowledge_source_change]);
      const prior = db.receipts.get(receiptKey);
      if (prior) return prior.hash === hash ? ok([{ o_thing_id: prior.thingId, o_replayed: true }]) : { data: null, error: { code: "23505", message: "conflict" } };
      if (!member) return denied();
      const thingId = `90000000-0000-4000-8000-${String(db.things.length + 1).padStart(12, "0")}`;
      db.things.push({ id: thingId, sourceId: args.p_source_id, title: args.p_title });
      db.receipts.set(receiptKey, { hash, thingId });
      return ok([{ o_thing_id: thingId, o_replayed: false }]);
    }
    default:
      return ok(null);
  }
}

// ---- GitHub and the model, behind fetch ------------------------------------------------------------------

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const commitFull = (sha) => ({ sha, commit: { message: "fix: autofill\n\nbody", author: { name: "Ana", date: "2026-10-07T10:00:00Z" }, committer: { date: "2026-10-07T10:00:00Z" } }, author: { login: "ana" }, stats: { additions: 4, deletions: 2, total: 6 }, files: [{ filename: "src/a.ts", status: "modified", additions: 4, deletions: 2, patch: "@@ -1 +1 @@\n-a\n+b" }], html_url: `https://github.com/${REPO}/commit/${sha}` });
const prDetail = { number: 7, title: "Responsive nav", body: "Menu", state: "open", head: { sha: SHA("a"), ref: "nav" }, base: { ref: "main" }, user: { login: "ana", type: "User" }, additions: 5, deletions: 1, changed_files: 1, html_url: `https://github.com/${REPO}/pull/7`, updated_at: "2026-10-07T11:00:00Z" };

function githubReply(url, init) {
  const u = new URL(url);
  const p = u.pathname;
  if (init?.method === "POST" && p === `/app/installations/${INSTALLATION}/access_tokens`) {
    const asked = JSON.parse(init.body ?? "{}");
    return json({ token: "ghs_installation_token_for_tests", expires_at: "2026-12-07T13:00:00Z", repository_selection: "selected", permissions: asked.permissions, repositories: (asked.repository_ids ?? []).map((id) => ({ id })) }, 201);
  }
  if (p === "/installation/repositories") return json({ total_count: 2, repositories: [{ id: REPO_ID, full_name: REPO }, { id: OTHER_REPO_ID, full_name: OTHER_REPO }] });
  const base = `/repos/${REPO}`;
  if (!p.startsWith(base)) return json({ message: "Not Found" }, 404);
  const rest = p.slice(base.length);
  if (rest === "") return json({ default_branch: "main", full_name: REPO });
  if (rest === "/branches") return json([{ name: "main", commit: { sha: SHA("a") }, protected: true }, { name: "feat", commit: { sha: SHA("b") }, protected: false }]);
  if (rest === "/branches/main") return json({ name: "main", commit: { sha: SHA("a") } });
  if (rest === "/branches/feat") return json({ name: "feat", commit: { sha: SHA("b") } });
  if (rest === `/compare/${SHA("a")}...${SHA("b")}`) return json({ status: "ahead", ahead_by: 2, behind_by: 0, total_commits: 2 });
  if (rest === "/commits") return json([{ ...commitFull(SHA("a")), author: { login: "ana", avatar_url: "https://avatars.githubusercontent.com/u/1" } }]);
  if (/^\/commits\/[0-9a-f]{40}\/check-runs$/.test(rest)) return json({ total_count: 1, check_runs: [{ id: 1, name: "ci", status: "completed", conclusion: "success", html_url: `https://github.com/${REPO}/runs/1` }] });
  if (/^\/commits\/[0-9a-f]{40}\/status$/.test(rest)) return json({ state: "success", total_count: 0, statuses: [] });
  if (rest === `/commits/${SHA("a")}`) return json(commitFull(SHA("a")));
  if (rest === "/deployments") return json([{ id: 1, sha: SHA("a"), ref: "main", environment: "production", created_at: "2026-10-07T10:00:00Z", description: "ship", creator: { login: "ana" } }]);
  if (rest === "/deployments/1/statuses") return json([{ id: 9, state: "success", created_at: "2026-10-07T10:05:00Z", log_url: "https://example.com/log", environment_url: "https://example.com" }]);
  if (rest === "/pulls") return json([prDetail]);
  if (rest === "/pulls/7") return json(prDetail);
  if (rest === "/pulls/7/files") return json([{ filename: "src/nav.tsx", status: "modified", additions: 5, deletions: 1, patch: "@@ -1 +1 @@\n-a\n+b" }]);
  if (rest === "/activity") return json([{ activity_type: "push", ref: "refs/heads/main", before: SHA("c"), after: SHA("d"), timestamp: "2026-10-07T09:00:00Z", actor: { login: "ana", type: "User" } }]);
  return json({ message: "Not Found" }, 404);
}

const realFetch = globalThis.fetch;
const unexpected = [];
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const host = new URL(url).hostname;
  if (host === "api.github.com") {
    world.log.push({ kind: "github", url, method: init.method ?? "GET", body: init.body });
    return githubReply(url, init);
  }
  if (host === "api.sarvam.ai") {
    world.log.push({ kind: "model", url });
    return json({ choices: [{ finish_reason: "stop", message: { content: '{"summary":"Adds a responsive menu."}' } }] });
  }
  unexpected.push(url);
  throw new Error(`unexpected network request to ${url}`);
};
after(() => {
  globalThis.fetch = realFetch;
  restoreEnv();
  assert.deepEqual(unexpected, [], "no request left the process");
});
beforeEach(() => {
  world.reset();
  resetDb();
});

// ---- helpers -----------------------------------------------------------------------------------------------

const route = async (p) => (await import(`../../src/routes/api/code-activity/${p}.ts`)).Route;
async function send(path, { method = "GET", query = "", body, token = GOOD_TOKEN, headers = {} } = {}) {
  const Route = await route(path);
  const auth = token ? { authorization: `Bearer ${token}` } : {};
  const sep = query ? `&${query}` : "";
  const res = await call(Route, method, req(`/api/code-activity/${path}?listId=${LIST}${sep}`, { method, body, headers: { ...auth, ...headers } }));
  const text = await res.clone().text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  return { res, status: res.status, body: parsed, text };
}
const githubCalls = () => world.log.filter((e) => e.kind === "github");
const modelCalls = () => world.log.filter((e) => e.kind === "model");
const repoUrls = () => githubCalls().map((c) => new URL(c.url).pathname).filter((p) => p.startsWith("/repos/"));
const rpcIndex = (name, role) => world.log.findIndex((e) => e.kind === "rpc" && e.name === name && (role === undefined || e.role === role));
const firstGitHubIndex = () => world.log.findIndex((e) => e.kind === "github");
const mintRequests = () => githubCalls().filter((c) => c.url.endsWith("/access_tokens")).map((c) => JSON.parse(c.body));

async function assertUnauthorized(path, opts) {
  for (const token of [null, "not-a-session"]) {
    world.reset();
    resetDb();
    const r = await send(path, { ...opts, token });
    assert.equal(r.status, 401, `${path} with ${token ?? "no"} token`);
    assert.equal(r.body?.error, "unauthorized");
    assert.deepEqual(world.dataCalls(), [], "no database call besides verifying the session");
    assert.deepEqual(githubCalls(), [], "no GitHub request");
    assert.deepEqual(modelCalls(), [], "no model request");
  }
}

// ═══ XC-API-001 ═══════════════════════════════════════════════════════════════════════════════════════════════

const READS = [
  { path: "branches", query: "", check: ["code_activity_connection_status"], expect: (b) => assert.deepEqual(b.branches.map((x) => x.name), ["main", "feat"]) },
  { path: "commits", query: "branch=main", check: ["code_activity_connection_status"], expect: (b) => assert.equal(b.items.length, 1) },
  { path: "compare", query: "head=feat&base=main", check: ["code_activity_connection_status"], expect: (b) => assert.deepEqual([b.status, b.ahead, b.behind], ["ahead", 2, 0]) },
  { path: "change-stats", query: `items=commit:${SHA("a")}`, check: ["code_activity_connection_status"], expect: (b) => assert.deepEqual([b.results[0].status, b.results[0].additions, b.results[0].deletions], ["ok", 4, 2]) },
  { path: "changes/summary", method: "POST", body: { listId: LIST, changeId: CHANGE }, check: ["code_activity_ai_begin", "code_activity_change_for_read"], expect: (b) => assert.equal(b.summary, "Adds a responsive menu.") },
  { path: "deployments", query: "", check: ["code_activity_connection_status"], expect: (b) => assert.deepEqual([b.permission, b.items.length, b.items[0].state], ["ok", 1, "success"]) },
];

for (const r of READS) {
  const opts = { method: r.method ?? "GET", query: r.query, body: r.body };

  test(`XC-API-001: /api/code-activity/${r.path} returns 401 without a session`, async () => {
    await assertUnauthorized(r.path, opts);
  });

  test(`XC-API-001: /api/code-activity/${r.path} asks the database, as the caller, whether the List and its repository may be seen before any GitHub request`, async () => {
    const res = await send(r.path, opts);
    assert.equal(res.status, 200, res.text);
    const first = firstGitHubIndex();
    assert.ok(first > 0, "GitHub was read");
    for (const name of r.check) {
      const i = rpcIndex(name, "user");
      assert.ok(i >= 0 && i < first, `${name} runs as the caller before GitHub`);
    }
    const conn = rpcIndex("code_activity_server_connection_for_provider", "admin");
    assert.ok(conn >= 0 && conn < first, "the List's repository is read from the database before GitHub");
    assert.equal(world.log[conn].args.p_list_id, LIST);
  });

  test(`XC-API-001: /api/code-activity/${r.path} makes no GitHub call when the database denies access`, async () => {
    const res = await send(r.path, { ...opts, token: OTHER_TOKEN });
    assert.equal(res.status, 403, res.text);
    assert.equal(res.body.error, "not_allowed");
    assert.deepEqual(githubCalls(), [], "no GitHub request for a caller who may not see the List");
    assert.deepEqual(modelCalls(), []);
    assert.equal(rpcIndex("code_activity_server_connection_for_provider", "admin"), -1, "the server-only repository read is not reached");
    assert.ok(rpcIndex(r.check[0], "user") >= 0, "the denial came from the database");
  });

  test(`XC-API-001: /api/code-activity/${r.path} returns the metered result`, async () => {
    const res = await send(r.path, opts);
    assert.equal(res.status, 200, res.text);
    r.expect(res.body);
    assert.equal(res.res.headers.get("cache-control"), "private, no-store");
    const takes = world.log.filter((e) => e.kind === "rpc" && e.name === "code_activity_server_take_budget");
    assert.ok(takes.length >= 1, "the installation budget is taken");
    for (const t of takes) assert.deepEqual([t.role, t.args.p_installation_id, t.args.p_interactive], ["admin", INSTALLATION, true]);
    assert.ok(rpcIndex("code_activity_server_take_budget") < firstGitHubIndex(), "the budget is taken before the first GitHub request");
    assert.ok(githubCalls().length <= takes.reduce((n, t) => n + t.args.p_cost, 0), "every GitHub request was paid for from the budget");
    for (const mint of mintRequests()) assert.deepEqual(mint.repository_ids, [REPO_ID], "the token is narrowed to the List's repository");

    world.reset();
    resetDb();
    db.budget = false;
    const spent = await send(r.path, opts);
    assert.equal(spent.status, 429, `a spent budget is reported: ${spent.text}`);
    assert.equal(spent.body.error, "rate_limited");
    assert.deepEqual(githubCalls(), [], "no GitHub request once the budget is spent");
    assert.deepEqual(modelCalls(), []);
  });
}

// ═══ XC-API-002 ═══════════════════════════════════════════════════════════════════════════════════════════════

const sourceBody = { listId: LIST, kind: "commit", key: SHA("a") };
const confirmBody = (patch = {}) => ({ listId: LIST, sourceId: SOURCE, key: KEY_1, title: "Verify autofill", notes: null, assigneeActorId: ACTOR, dueAt: null, importance: "next", reviewedSha: SHA("a"), acknowledgeSourceChange: false, ...patch });

test("XC-API-002: /api/code-activity/workspace-source returns 401 without a session", async () => {
  await assertUnauthorized("workspace-source", { method: "POST", body: sourceBody });
});

test("XC-API-002: /api/code-activity/workspace-confirm returns 401 without a session", async () => {
  await assertUnauthorized("workspace-confirm", { method: "POST", body: confirmBody() });
  assert.deepEqual(db.things, []);
});

test("XC-API-002: /api/code-activity/workspace-source lets the List owner record a source read from GitHub for this List", async () => {
  const r = await send("workspace-source", { method: "POST", body: sourceBody });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual([r.body.sourceId, r.body.revisionSha, r.body.title], [SOURCE, SHA("a"), "fix: autofill"]);
  assert.equal(db.sources.length, 1);
  assert.deepEqual([db.sources[0].p_list_id, db.sources[0].p_connection_id, db.sources[0].p_generation, db.sources[0].p_kind, db.sources[0].p_provider_key], [LIST, CONN, 1, "commit", SHA("a")]);
  const read = world.log.findIndex((e) => e.kind === "github" && e.url.includes(`/commits/${SHA("a")}`));
  assert.ok(read >= 0 && read < rpcIndex("code_activity_server_record_workspace_source", "admin"), "read from GitHub before it is recorded");
});

for (const [who, token] of [["a signed-in non-member", OTHER_TOKEN], ["a collaborator who is not the List owner", COLLAB_TOKEN]]) {
  test(`XC-API-002: /api/code-activity/workspace-source refuses ${who} and records nothing`, async () => {
    const r = await send("workspace-source", { method: "POST", body: sourceBody, token });
    assert.equal(r.status, 403, r.text);
    assert.equal(r.body.error, "not_allowed");
    assert.deepEqual(db.sources, [], "no source recorded");
    assert.equal(rpcIndex("code_activity_server_record_workspace_source"), -1, "the recording function is not called");
  });
}

test("XC-API-002: /api/code-activity/workspace-confirm creates one Thing per confirmed change through confirm_code_activity_workspace_thing", async () => {
  const a = await send("workspace-confirm", { method: "POST", body: confirmBody() });
  const b = await send("workspace-confirm", { method: "POST", body: confirmBody({ sourceId: SOURCE_2, key: KEY_2, title: "Check the second change" }) });
  assert.deepEqual([a.status, b.status], [200, 200], a.text + b.text);
  assert.equal(a.body.replayed, false);
  assert.equal(b.body.replayed, false);
  assert.notEqual(a.body.thingId, b.body.thingId);
  assert.deepEqual(db.things.map((t) => t.sourceId), [SOURCE, SOURCE_2], "one Thing per confirmed change");
  const calls = world.log.filter((e) => e.kind === "rpc");
  assert.deepEqual(calls.map((c) => [c.role, c.name]), [["user", "confirm_code_activity_workspace_thing"], ["user", "confirm_code_activity_workspace_thing"]], "one database call per confirmation, as the caller");
  assert.deepEqual([calls[0].args.p_list_id, calls[0].args.p_source_id, calls[0].args.p_idempotency_key, calls[0].args.p_reviewed_sha], [LIST, SOURCE, KEY_1, SHA("a")]);
  assert.deepEqual(githubCalls(), [], "confirming never reads GitHub");
});

test("XC-API-002: /api/code-activity/workspace-confirm is idempotent: the same confirmation replays the first Thing and creates no second one", async () => {
  const first = await send("workspace-confirm", { method: "POST", body: confirmBody() });
  const again = await send("workspace-confirm", { method: "POST", body: confirmBody() });
  assert.deepEqual([first.status, again.status], [200, 200]);
  assert.equal(again.body.thingId, first.body.thingId);
  assert.deepEqual([first.body.replayed, again.body.replayed], [false, true]);
  assert.equal(db.things.length, 1, "no duplicate Thing");
  const reused = await send("workspace-confirm", { method: "POST", body: confirmBody({ title: "Different words, same key" }) });
  assert.equal(reused.status, 409);
  assert.equal(reused.body.error, "conflict");
  assert.equal(db.things.length, 1);
  const stranger = await send("workspace-confirm", { method: "POST", body: confirmBody({ key: KEY_2 }), token: OTHER_TOKEN });
  assert.equal(stranger.status, 403);
  assert.equal(db.things.length, 1);
});

// ═══ XC-API-003 ═══════════════════════════════════════════════════════════════════════════════════════════════

const { randomToken, sha256Bytea } = await import("../../src/features/code-activity/server/crypto.server.ts");
const NONCE = randomToken();

const ROUTES_003 = [
  { path: "assignee-candidates", method: "GET", expect: (r) => assert.deepEqual(Object.keys(r.body), ["candidates"]), github: false },
  { path: "capabilities", method: "GET", expect: (r) => assert.deepEqual(r.body, { enabled: true, configured: true, ai: { available: true, consent: true } }), github: false },
  { path: "changes/detail", method: "GET", query: `changeId=${CHANGE}`, expect: (r) => assert.equal(r.body.change.id, CHANGE), github: true },
  { path: "consent", method: "PUT", body: { listId: LIST, enabled: true }, expect: (r) => assert.deepEqual(r.body, { consent: true }), github: false },
  {
    path: "feed",
    method: "GET",
    expect: (r) => {
      assert.equal(r.body.repositoryFullName, REPO, "the List's own repository");
      assert.deepEqual(r.body.changes.map((c) => c.id), [CHANGE]);
      for (const c of r.body.changes) assert.ok(String(c.sourceUrl ?? c.commitUrl).startsWith(`https://github.com/${REPO}/`));
    },
    github: false,
  },
  {
    path: "refresh",
    method: "POST",
    body: { listId: LIST },
    expect: (r) => {
      assert.equal(r.body.syncStatus, "ok");
      assert.equal(db.finished.length, 1);
      assert.equal(db.finished[0].p_full_name, REPO, "rows are saved for the List's repository only");
      for (const item of db.finished[0].p_items) assert.ok(item.source_url.startsWith(`https://github.com/${REPO}/`), item.source_url);
    },
    github: true,
  },
  {
    path: "github/repositories",
    method: "GET",
    headers: { cookie: `ca_connect_nonce=${NONCE}` },
    expect: (r) => {
      assert.deepEqual(r.body.items.map((i) => i.fullName), [REPO], "only the selections bound to this List");
      const asked = world.log.find((e) => e.kind === "rpc" && e.name === "code_activity_list_selection_proofs");
      assert.deepEqual([asked.role, asked.args.p_list_id, asked.args.p_nonce_hash], ["user", LIST, sha256Bytea(NONCE)]);
    },
    github: false,
  },
];

for (const r of ROUTES_003) {
  const opts = { method: r.method, query: r.query ?? "", body: r.body, headers: r.headers ?? {} };

  test(`XC-API-003: /api/code-activity/${r.path} returns 401 without a session`, async () => {
    await assertUnauthorized(r.path, opts);
  });

  test(`XC-API-003: /api/code-activity/${r.path} responds with only the repository the List has selected`, async () => {
    const res = await send(r.path, opts);
    assert.equal(res.status, 200, res.text);
    r.expect(res);
    assert.ok(!res.text.includes(OTHER_REPO), "a repository the List did not select never appears");
    assert.ok(!res.text.includes("ghs_"), "no installation token in the response");
    if (r.github) {
      assert.ok(githubCalls().length > 0);
      for (const mint of mintRequests()) assert.deepEqual(mint.repository_ids, [REPO_ID], "the token is narrowed to the selected repository");
      for (const p of repoUrls()) assert.ok(p === `/repos/${REPO}` || p.startsWith(`/repos/${REPO}/`), `GitHub read outside the selected repository: ${p}`);
    } else {
      assert.deepEqual(githubCalls(), [], "answered from the database without contacting GitHub");
    }
  });
}

test("XC-API-003: /api/code-activity/github/repositories gives a stranger and a browser without the selection cookie no repositories", async () => {
  const stranger = await send("github/repositories", { headers: { cookie: `ca_connect_nonce=${NONCE}` }, token: OTHER_TOKEN });
  assert.equal(stranger.status, 200);
  assert.deepEqual(stranger.body.items, []);
  world.reset();
  resetDb();
  const noCookie = await send("github/repositories");
  assert.deepEqual([noCookie.status, noCookie.body.items], [200, []]);
  assert.deepEqual(world.dataCalls(), [], "without the cookie nothing is read");
  assert.deepEqual(githubCalls(), []);
});
