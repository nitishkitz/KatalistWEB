// Catalogue 05, section A1: global database properties (final state after all migrations).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "./_fixtures.mjs";

let h;
before(async () => {
  h = await createHarness();
});
after(async () => h?.close());

test("SEC-001: every ordinary table in public has row-level security enabled", async () => {
  const off = await h.asAdmin((s) =>
    s.query("SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity"),
  );
  assert.deepEqual(off.map((r) => r.relname), []);
});

test("SEC-002: anon cannot execute any function in public or katalist_priv", async () => {
  const fns = await h.asAdmin((s) =>
    s.query(
      "SELECT p.oid::regprocedure::text AS f FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('public','katalist_priv') AND p.prokind = 'f' AND has_function_privilege('anon', p.oid, 'EXECUTE')",
    ),
  );
  assert.deepEqual(fns.map((r) => r.f), []);
});

test("SEC-003: every SECURITY DEFINER function in public and katalist_priv pins search_path", async () => {
  const fns = await h.asAdmin((s) =>
    s.query(
      "SELECT p.oid::regprocedure::text AS f FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('public','katalist_priv') AND p.prosecdef AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig, '{}')) c WHERE c LIKE 'search_path=%')",
    ),
  );
  assert.deepEqual(fns.map((r) => r.f), []);
});

const SERVER_ONLY = [
  "run_nudge_escalation", "run_daily_maintenance", "bridge_redeem_token", "bridge_get_thing", "bridge_act", "bridge_comment",
  "assign_outside_katalist", "qa_finalize_evidence", "qa_stale_pending_evidence", "claim_list_message_push",
  "register_push_subscription", "revoke_push_subscription", "claim_notification_deliveries", "finish_notification_delivery",
  "claim_coey_pushes", "finish_coey_push", "coey_apply_followups", "call_ring_recipients", "consume_magic_box_ai_budget",
  "phone_login_attempt", "consume_uat_auth_rate_limit", "list_stale_pending_attachments", "create_list_invitation_server",
  "replace_list_invitation_server", "accept_list_invitation_server", "create_team_invitation_server", "accept_team_invitation_server",
];

test("SEC-004: server-only RPCs are not executable by authenticated (every overload, plus all code_activity_server_*)", async () => {
  const rows = await h.asAdmin((s) =>
    s.query(
      "SELECT p.oid::regprocedure::text AS f, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND (p.proname = ANY($1) OR p.proname LIKE 'code_activity_server\\_%')",
      [SERVER_ONLY],
    ),
  );
  const found = new Set(rows.map((r) => r.f.split("(")[0].replace(/^public\./, "")));
  for (const name of SERVER_ONLY) assert.ok(found.has(name), `${name} exists`);
  assert.deepEqual(rows.filter((r) => r.auth).map((r) => r.f), [], "no server-only function is executable by authenticated");
});

test("SEC-005: auth.role() server-only guards raise for an authenticated caller even when executed directly", async () => {
  const u = await h.createUser("Guard Probe");
  // phone_login_attempt (20261013200000:25) guards with auth.role(); call it as postgres with authenticated claims (bypasses GRANT, tests the guard).
  const r = await h.probe("admin", async (s) => {
    await s.query("SELECT set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', $2, true)", [JSON.stringify({ sub: u.id, role: "authenticated" }), u.id]);
    return s.query("SELECT public.phone_login_attempt('phone-key', 'ip-key')");
  });
  assert.equal(r.ok, false);
  assert.match(r.error.message, /server only/i);
});

test("SEC-006: anon cannot use schema katalist_priv", async () => {
  const r = await h.probe("anon", (s) => s.query("SELECT katalist_priv.current_actor_id()"));
  assert.equal(r.ok, false);
  assert.match(r.error.message, /permission denied/);
});

test("SEC-007: authenticated cannot read katalist_priv team_connections, team_requests, list_invitations or team_invitations", async () => {
  const u = await h.createUser("Priv Reader");
  for (const t of ["team_connections", "team_requests", "list_invitations", "team_invitations"]) {
    const r = await h.probe({ user: u.id }, (s) => s.query(`SELECT 1 FROM katalist_priv.${t} LIMIT 1`));
    assert.equal(r.ok, false, `${t} must be denied`);
    assert.match(r.error.message, /permission denied/);
  }
});

test("SEC-008: authenticated cannot read the revoked katalist_priv tables", async () => {
  const u = await h.createUser("Priv Reader 2");
  for (const t of ["connection_blocks", "coey_submissions", "coey_followup_log", "phone_login_attempts", "uat_auth_rate_limits", "magic_box_ai_rate_limits"]) {
    const r = await h.probe({ user: u.id }, (s) => s.query(`SELECT 1 FROM katalist_priv.${t} LIMIT 1`));
    assert.equal(r.ok, false, `${t} must be denied`);
  }
});

test("SEC-009: no function in public or katalist_priv keeps EXECUTE for PUBLIC (defaults cannot be relied on)", async () => {
  const rows = await h.asAdmin((s) =>
    s.query(
      "SELECT p.oid::regprocedure::text AS f FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('public','katalist_priv') AND (p.proacl IS NULL OR EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE')) ORDER BY 1",
    ),
  );
  assert.deepEqual(rows.map((r) => r.f), []);
});

test("SEC-010: test-infrastructure functions are executable by service_role only", async () => {
  const rows = await h.asAdmin((s) =>
    s.query(
      "SELECT p.oid::regprocedure::text AS f, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth, has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('public','katalist_priv') AND (p.proname = 'run_backend_tests' OR p.proname LIKE 'test\\_%')",
    ),
  );
  assert.ok(rows.length >= 6, "test functions found");
  assert.deepEqual(rows.filter((r) => r.auth).map((r) => r.f), []);
});

test("SEC-011: public_identities exposes only id, display_name, avatar_url and occupation; anon is denied", async () => {
  const cols = await h.asAdmin((s) => s.query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'public_identities' ORDER BY ordinal_position"));
  assert.deepEqual(cols.map((c) => c.column_name).sort(), ["avatar_url", "display_name", "id", "occupation"]);
  const r = await h.probe("anon", (s) => s.query("SELECT * FROM public.public_identities"));
  assert.equal(r.ok, false);
  const a = await h.createUser("Ident A");
  const b = await h.createUser("Ident B");
  const seen = await h.asUser(a.id, (s) => s.query("SELECT id FROM public.public_identities WHERE id = $1", [b.id]));
  assert.equal(seen.length, 0, "a stranger is not visible");
});

test("SEC-012: a blocked pair cannot see each other in public_identities or list_visible_identities", async () => {
  const a = await h.createUser("Block A");
  const b = await h.createUser("Block B");
  const req = await h.asUser(a.id, (s) => s.one("SELECT (send_contact_request($1)).*", [b.id]));
  await h.asUser(b.id, (s) => s.query("SELECT respond_contact_request($1, true)", [req.id]));
  assert.equal((await h.asUser(a.id, (s) => s.query("SELECT id FROM public.public_identities WHERE id = $1", [b.id]))).length, 1, "connected: visible");
  await h.asUser(a.id, (s) => s.query("SELECT block_contact($1)", [b.id]));
  for (const [x, y] of [[a, b], [b, a]]) {
    assert.equal((await h.asUser(x.id, (s) => s.query("SELECT id FROM public.public_identities WHERE id = $1", [y.id]))).length, 0);
    const vis = await h.asUser(x.id, (s) => s.query("SELECT * FROM public.list_visible_identities()"));
    assert.ok(!vis.some((r) => Object.values(r).includes(y.id)), "not in list_visible_identities");
  }
});

test("SEC-013: supabase_realtime publishes exactly the watched tables", async () => {
  const rows = await h.asAdmin((s) => s.query("SELECT tablename FROM pg_publication_tables WHERE pubname = 'supabase_realtime' ORDER BY 1"));
  assert.deepEqual(
    rows.map((r) => r.tablename).sort(),
    ["bucket_items", "bucket_notes", "buckets", "call_rings", "call_signals", "list_meetings", "list_members", "list_message_reactions", "list_messages", "lists", "notifications", "nudges", "profile_object_state", "thing_activity", "thing_assignments", "thing_attachments", "thing_comments", "thing_court_placement", "things"].sort(),
  );
});
