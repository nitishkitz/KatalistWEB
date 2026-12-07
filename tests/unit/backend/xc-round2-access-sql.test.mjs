// Catalogue 07, round 2 (backend-sql): Code Activity server-only grants (XC-SQL-013), katalist_priv helper grants
// (XC-SQL-015, local part), access and bridge helpers (XC-SQL-016) and owner-only storage policies (XC-STO-001/002).
// In-memory PGlite only (tests/support/supabase-rls-harness.mjs).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { connect, createHarness, makeList, userWithoutActor } from "./_fixtures.mjs";
import { randomUuid } from "../../support/supabase-rls-harness.mjs";

let h, owner, collab, viewer, outsider, deva, ravi, priya;
let L;
const errorOf = (r) => (r.ok ? "" : String(r.error?.message ?? r.error));
/** Internal helpers are not executable by authenticated; call them as postgres carrying the caller's JWT. */
const asPostgres = (who, fn) => h.as(who ? { user: who.id, role: "postgres" } : "admin", fn);
const canExecute = (role, signature) => h.asAdmin((s) => s.value("SELECT has_function_privilege($1, $2::regprocedure, 'EXECUTE')", [role, signature]));

before(async () => {
  h = await createHarness();
  owner = await h.createUser("Olive Owner", { phone: "+919000001001" });
  collab = await h.createUser("Cyrus Collab", { phone: "+919000001002" });
  viewer = await h.createUser("Vera Viewer", { phone: "+919000001003" });
  outsider = await h.createUser("Otto Outsider", { phone: "+919000001004" });
  deva = await h.createUser("Deva Sender", { phone: "+919000001005" });
  ravi = await h.createUser("Ravi Holder", { phone: "+919000001006" });
  priya = await h.createUser("Priya Next", { phone: "+919000001007" });
  L = await makeList(h, owner, [[collab, "collaborator"], [viewer, "view_only"]], { name: "Access Round 2" });
  await connect(h, deva, ravi);
  await connect(h, deva, priya);
});
after(async () => {
  await h?.close();
});

// ── XC-SQL-013: Code Activity ──────────────────────────────────────────────
const SERVER_ONLY = [
  "code_activity_server_apply_items", "code_activity_server_begin_reconcile", "code_activity_server_block_installation",
  "code_activity_server_claim_deliveries", "code_activity_server_connection_for_provider", "code_activity_server_connections_for_event",
  "code_activity_server_consume_auth_state", "code_activity_server_finish_delivery", "code_activity_server_finish_refresh",
  "code_activity_server_get_proof", "code_activity_server_mark_proof_verified", "code_activity_server_prune_deliveries",
  "code_activity_server_queue_health", "code_activity_server_record_delivery", "code_activity_server_record_removal",
  "code_activity_server_record_workspace_source", "code_activity_server_set_check_state", "code_activity_server_write_selection_proofs",
];
const grantsFor = (names, schema) =>
  h.asAdmin((s) =>
    s.query(
      `SELECT p.proname, p.oid::regprocedure::text AS sig,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authd,
              has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
              has_function_privilege('service_role', p.oid, 'EXECUTE') AS service
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = $2 AND p.proname = ANY($1) ORDER BY 1`,
      [names, schema],
    ),
  );

for (const name of SERVER_ONLY) {
  test(`XC-SQL-013: ${name} is refused to authenticated and anon and executable by service_role`, async () => {
    const rows = (await grantsFor(SERVER_ONLY, "public")).filter((r) => r.proname === name);
    assert.ok(rows.length >= 1, `${name} exists`);
    for (const r of rows) {
      assert.equal(r.authd, false, `${r.sig}: authenticated`);
      assert.equal(r.anon, false, `${r.sig}: anon`);
      assert.equal(r.service, true, `${r.sig}: service_role`);
    }
  });
}

test("XC-SQL-013: a signed-in member calling a server-only function gets permission denied; the server can call it", async () => {
  const member = await h.probe({ user: collab.id }, (s) => s.query("SELECT * FROM public.code_activity_server_queue_health()"));
  assert.equal(member.ok, false);
  assert.match(errorOf(member), /permission denied/);
  const anon = await h.probe("anon", (s) => s.query("SELECT * FROM public.code_activity_server_prune_deliveries()"));
  assert.equal(anon.ok, false);
  const server = await h.probe("service", (s) => s.query("SELECT * FROM public.code_activity_server_queue_health()"));
  assert.equal(server.ok, true, errorOf(server));
});

test("XC-SQL-013: the helpers code_activity_flag, code_activity_flags_ok_for and code_activity_require_delivery_lease are not executable by clients", async () => {
  const rows = await grantsFor(["code_activity_flag", "code_activity_flags_ok_for", "code_activity_require_delivery_lease"], "katalist_priv");
  assert.equal(rows.length, 3);
  for (const r of rows) {
    assert.equal(r.authd, false, `${r.sig}: authenticated`);
    assert.equal(r.anon, false, `${r.sig}: anon`);
  }
  const call = await h.probe({ user: owner.id }, (s) => s.value("SELECT katalist_priv.code_activity_flag('master')"));
  assert.equal(call.ok, false);
});

async function enableCodeActivity(list) {
  await h.asAdmin(async (s) => {
    await s.query("INSERT INTO public.code_activity_settings (key, value) VALUES ('master', 'true'::jsonb) ON CONFLICT (key) DO UPDATE SET value = 'true'::jsonb");
    await s.query("INSERT INTO public.code_activity_list_allowlist (list_id) VALUES ($1) ON CONFLICT DO NOTHING", [list]);
  });
}

test("XC-SQL-013: code_activity_is_enabled answers true only for List viewers of an enabled List", async () => {
  await enableCodeActivity(L);
  const ask = (who) => h.asUser(who.id, (s) => s.value("SELECT public.code_activity_is_enabled($1)", [L]));
  assert.equal(await ask(owner), true);
  assert.equal(await ask(viewer), true, "a view-only member sees it is enabled");
  assert.equal(await ask(outsider), false, "an outsider gets false");
  const anon = await h.probe("anon", (s) => s.value("SELECT public.code_activity_is_enabled($1)", [L]));
  assert.equal(anon.ok, false, "anon cannot ask");
});

test("XC-SQL-013: code_activity_list_selection_proofs returns the owner's own live proofs only, and is empty for everyone else", async () => {
  await enableCodeActivity(L);
  const nonce = await h.asAdmin((s) => s.value("SELECT decode(md5('xc-sql-013') || md5('nonce'), 'hex')"));
  await h.asAdmin((s) =>
    s.query(
      "INSERT INTO public.code_activity_selection_proofs (list_id, profile_id, nonce_hash, installation_id, repository_id, repository_full_name, visibility, expires_at) VALUES ($1, $2, $3, 9001, 77, 'acme/app', 'private', now() + interval '10 minutes')",
      [L, owner.id, nonce],
    ),
  );
  const list = (who) => h.asUser(who.id, (s) => s.query("SELECT repository_full_name FROM public.code_activity_list_selection_proofs($1, $2)", [L, nonce]));
  assert.deepEqual((await list(owner)).map((r) => r.repository_full_name), ["acme/app"]);
  for (const who of [collab, viewer, outsider]) assert.deepEqual(await list(who), [], `${who.name} sees no proofs`);
  const wrongNonce = await h.asUser(owner.id, (s) => s.query("SELECT 1 FROM public.code_activity_list_selection_proofs($1, $2)", [L, Buffer.alloc(32, 7)]));
  assert.deepEqual(wrongNonce, [], "another nonce returns nothing");
});

test("XC-SQL-013: List members cannot read any Code Activity internal table directly", async () => {
  const tables = ["auth_states", "budget", "changes", "confirmations", "deliveries", "list_allowlist", "selection_proofs", "workspace_sources"];
  for (const t of tables) {
    for (const who of [owner, collab, viewer]) {
      const r = await h.probe({ user: who.id }, (s) => s.query(`SELECT 1 FROM public.code_activity_${t} LIMIT 1`));
      assert.ok(!r.ok || r.result.length === 0, `code_activity_${t} readable by ${who.name}`);
    }
    const anon = await h.probe("anon", (s) => s.query(`SELECT 1 FROM public.code_activity_${t} LIMIT 1`));
    assert.ok(!anon.ok || anon.result.length === 0, `code_activity_${t} readable by anon`);
  }
});

// ── XC-SQL-015: local part (grants) ────────────────────────────────────────
test("XC-SQL-015: the definer helpers used by policies are executable by authenticated (RLS needs them) and not by anon", async () => {
  const names = ["is_blocked_between", "are_connected", "resolve_profile_id", "actor_is_external", "list_context", "config_int"];
  const rows = await grantsFor(names, "katalist_priv");
  assert.deepEqual([...new Set(rows.map((r) => r.proname))].sort(), [...names].sort());
  for (const r of rows) {
    assert.equal(r.authd, true, `${r.sig}: authenticated`);
    assert.equal(r.anon, false, `${r.sig}: anon`);
  }
  const anon = await h.probe("anon", (s) => s.value("SELECT katalist_priv.are_connected($1, $2)", [deva.id, ravi.id]));
  assert.equal(anon.ok, false, "anon reached are_connected");
});

// ── XC-SQL-016: access helpers ─────────────────────────────────────────────
test("XC-SQL-016: is_list_member and is_list_owner answer for the caller only, with the role filter", async () => {
  const ask = (who, sql) => h.asUser(who.id, (s) => s.value(sql, [L]));
  const member = "SELECT katalist_priv.is_list_member($1)";
  const viewOnly = "SELECT katalist_priv.is_list_member($1, ARRAY['view_only']::list_role[])";
  const isOwner = "SELECT katalist_priv.is_list_owner($1)";
  assert.deepEqual(
    await Promise.all([owner, collab, viewer, outsider].map((w) => ask(w, member))),
    [false, true, true, false],
    "is_list_member: the Owner is not a member row; outsiders are not members",
  );
  assert.deepEqual(await Promise.all([collab, viewer].map((w) => ask(w, viewOnly))), [false, true], "role filter");
  assert.deepEqual(await Promise.all([owner, collab, viewer, outsider].map((w) => ask(w, isOwner))), [true, false, false, false]);
});

test("XC-SQL-016: is_list_participant and is_conversation_party take a profile id, so they are not executable by clients; they count the Owner and members", async () => {
  assert.equal(await canExecute("authenticated", "katalist_priv.is_list_participant(uuid,uuid)"), false);
  assert.equal(await canExecute("authenticated", "katalist_priv.is_conversation_party(uuid,uuid)"), false);
  for (const fn of ["is_list_participant", "is_conversation_party"]) {
    const answers = await asPostgres(null, async (s) =>
      Promise.all([owner, collab, viewer, outsider].map((w) => s.value(`SELECT katalist_priv.${fn}($1, $2)`, [L, w.id]))),
    );
    assert.deepEqual(answers, [true, true, true, false], fn);
  }
});

test("XC-SQL-016: is_thing_owner and current_actor_id answer for the caller", async () => {
  const thingId = await h.asUser(deva.id, (s) => s.value("SELECT (create_thing('Owned', $1, NULL, NULL, NULL, NULL, NULL, false, NULL)).id", [ravi.actorId]));
  const owns = (who) => h.asUser(who.id, (s) => s.value("SELECT katalist_priv.is_thing_owner($1)", [thingId]));
  assert.deepEqual([await owns(deva), await owns(ravi), await owns(outsider)], [true, false, false], "the assignee is not the owner");
  assert.equal(await h.asUser(deva.id, (s) => s.value("SELECT katalist_priv.current_actor_id()")), deva.actorId);
  assert.equal(await h.asUser(ravi.id, (s) => s.value("SELECT katalist_priv.current_actor_id()")), ravi.actorId);
  const anon = await h.probe("anon", (s) => s.value("SELECT katalist_priv.current_actor_id()"));
  assert.ok(!anon.ok || anon.result === null, "anon has no actor");
});

test("XC-SQL-016: user_actor_of and profile_of_actor map a person to their user actor and back, and are not executable by clients", async () => {
  assert.equal(await canExecute("authenticated", "katalist_priv.user_actor_of(uuid)"), false);
  assert.equal(await canExecute("authenticated", "katalist_priv.profile_of_actor(uuid)"), false);
  const r = await asPostgres(null, async (s) => ({
    actor: await s.value("SELECT katalist_priv.user_actor_of($1)", [ravi.id]),
    profile: await s.value("SELECT katalist_priv.profile_of_actor($1)", [ravi.actorId]),
    unknown: await s.value("SELECT katalist_priv.user_actor_of($1)", [randomUuid()]),
  }));
  assert.deepEqual(r, { actor: ravi.actorId, profile: ravi.id, unknown: null });
});

test("XC-SQL-016: claim_external_for_profile rebinds the guest actor to the claiming person once; another person cannot take it", async () => {
  assert.equal(await canExecute("authenticated", "katalist_priv.claim_external_for_profile(uuid,text,text)"), false);
  const phone = "+919000001099";
  const guestActor = await h.asAdmin(async (s) => {
    const ext = await s.value("INSERT INTO public.external_identities (phone_e164, display_name) VALUES ($1, 'Guest Gita') RETURNING id", [phone]);
    return s.value("INSERT INTO public.actors (kind, external_identity_id) VALUES ('external', $1) RETURNING id", [ext]);
  });
  const gita = await userWithoutActor(h, "Gita Claims");
  const mallory = await userWithoutActor(h, "Mallory Claims");
  const claim = (who) => asPostgres(null, (s) => s.value("SELECT katalist_priv.claim_external_for_profile($1, $2, NULL)", [who.id, phone]));
  assert.equal(await claim(gita), guestActor, "the same actor row is rebound");
  const actor = await h.asAdmin((s) => s.one("SELECT kind::text AS kind, profile_id FROM public.actors WHERE id = $1", [guestActor]));
  assert.deepEqual(actor, { kind: "user", profile_id: gita.id });
  assert.equal(await claim(gita), guestActor, "re-claim by the same person is idempotent");
  assert.equal(await claim(mallory), null, "someone else cannot claim it");
  assert.equal(await asPostgres(null, (s) => s.value("SELECT katalist_priv.claim_external_for_profile($1, NULL, NULL)", [mallory.id])), null, "no handle, no claim");
});

test("XC-SQL-016: valid_anchor accepts only well-formed time anchors", async () => {
  const ok = { at: "2026-12-10T09:00:00.000Z", precision: "date", source: "typed", accepted: true };
  const cases = [
    [null, true],
    [ok, true],
    [{ ...ok, precision: "time", source: "inferred", accepted: false }, true],
    [{ ...ok, at: "tomorrow" }, false],
    [{ ...ok, precision: "hour" }, false],
    [{ ...ok, source: "guessed" }, false],
    [{ at: ok.at, precision: "date", source: "typed" }, false],
    [{ ...ok, accepted: "yes" }, false],
    [["not", "an", "object"], false],
  ];
  for (const [anchor, expected] of cases) {
    const got = await h.asAdmin((s) => s.value("SELECT katalist_priv.valid_anchor($1::jsonb)", [anchor === null ? null : JSON.stringify(anchor)]));
    assert.equal(got, expected, JSON.stringify(anchor));
  }
});

test("XC-SQL-016: valid_description_node accepts the allowed rich-text tree and refuses unknown nodes, unsafe links and deep nesting", async () => {
  const text = (t, marks) => (marks ? { type: "text", text: t, marks } : { type: "text", text: t });
  const doc = (...content) => ({ type: "doc", content: [{ type: "paragraph", content }] });
  let deep = text("x");
  for (let i = 0; i < 25; i++) deep = { type: "paragraph", content: [deep] };
  const cases = [
    [doc(text("Hello"), text("bold", [{ type: "bold" }]), text("site", [{ type: "link", attrs: { href: "https://example.com" } }])), true],
    [{ type: "doc", content: [{ type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [{ type: "paragraph" }] }] }] }, true],
    [doc({ type: "image", attrs: { src: "x" } }), false],
    [doc(text("x", [{ type: "link", attrs: { href: "javascript:alert(1)" } }])), false],
    [doc(text("x", [{ type: "underline" }])), false],
    [{ type: "doc", content: [], onclick: "x" }, false],
    [{ type: "paragraph", text: "not allowed" }, false],
    [deep, false],
  ];
  for (const [node, expected] of cases) {
    const got = await h.asAdmin((s) => s.value("SELECT katalist_priv.valid_description_node($1::jsonb)", [JSON.stringify(node)]));
    assert.equal(got, expected, JSON.stringify(node).slice(0, 120));
  }
});

test("XC-SQL-016: new_connect_handle returns a fresh 10-character handle without 0 or 1", async () => {
  const handles = await h.asAdmin(async (s) => {
    const out = [];
    for (let i = 0; i < 20; i++) out.push(await s.value("SELECT katalist_priv.new_connect_handle()"));
    return out;
  });
  for (const x of handles) assert.match(x, /^[a-f2-9xy]{10}$/);
  assert.equal(new Set(handles).size, handles.length, "handles are not repeated");
});

test("XC-SQL-016: assert_forward_status refuses a move back to Not Started and allows forward moves", async () => {
  const run = (from, to) => h.probe({ user: deva.id }, (s) => s.query("SELECT katalist_priv.assert_forward_status($1::work_status, $2::work_status)", [from, to]));
  const back = await run("under_progress", "not_started");
  assert.equal(back.ok, false);
  assert.match(errorOf(back), /work can only move forward/);
  for (const [from, to] of [["not_started", "under_progress"], ["under_progress", "sorted"], ["not_started", "not_started"]]) {
    const r = await run(from, to);
    assert.equal(r.ok, true, `${from} -> ${to}: ${errorOf(r)}`);
  }
});

test("XC-SQL-016: log_activity, log_private and log_transition write their rows, are not executable by clients, and the rows reach only their audience", async () => {
  for (const sig of [
    "katalist_priv.log_activity(uuid,uuid,activity_event,jsonb)",
    "katalist_priv.log_private(uuid,private_activity_event,object_type,uuid,jsonb)",
    "katalist_priv.log_transition(uuid,text,uuid,jsonb,jsonb,text,jsonb)",
  ]) {
    assert.equal(await canExecute("authenticated", sig), false, sig);
  }
  const [thingId] = await h.asUser(deva.id, async (s) =>
    (await s.value("SELECT coey_create_things('xc-016-log-0001', $1::jsonb)", [JSON.stringify([{ title: "Logged", text_raw: "Ravi logged", mode: "work", holder_profile_id: ravi.id }])])).things.map((t) => t.thing_id),
  );
  await asPostgres(null, async (s) => {
    await s.query("SELECT katalist_priv.log_activity($1, $2, 'nudged', '{\"probe\":\"xc-016\"}'::jsonb)", [thingId, deva.actorId]);
    await s.query("SELECT katalist_priv.log_private($1, 'shredded', 'thing', $2, '{\"probe\":\"xc-016\"}'::jsonb)", [ravi.id, thingId]);
    await s.query("SELECT katalist_priv.log_transition($1, 'scheduler', NULL, NULL, '{\"probe\":true}'::jsonb, 'XCPROBE')", [thingId]);
  });
  const activity = (who) => h.asUser(who.id, (s) => s.value("SELECT count(*)::int FROM public.thing_activity WHERE thing_id = $1 AND detail->>'probe' = 'xc-016'", [thingId]));
  assert.deepEqual([await activity(deva), await activity(ravi), await activity(outsider)], [1, 1, 0], "thing activity follows Thing visibility");
  const priv = (who) => h.asUser(who.id, (s) => s.value("SELECT count(*)::int FROM public.private_activity WHERE object_id = $1 AND detail->>'probe' = 'xc-016'", [thingId]));
  assert.deepEqual([await priv(ravi), await priv(deva)], [1, 0], "private activity is its owner's only");
  const transition = (who) => h.asUser(who.id, (s) => s.value("SELECT count(*)::int FROM public.thing_transitions WHERE thing_id = $1 AND rule_id = 'XCPROBE'", [thingId]));
  assert.deepEqual([await transition(deva), await transition(ravi), await transition(outsider)], [1, 1, 0]);
});

test("XC-SQL-016: hash_token is a one-way SHA-256 fingerprint and is not executable by clients", async () => {
  assert.equal(await canExecute("authenticated", "katalist_priv.hash_token(text)"), false);
  assert.equal(await h.asAdmin((s) => s.value("SELECT katalist_priv.hash_token('abc')")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("XC-SQL-016: mint_bridge_grant stores only the token hash and reissuing revokes the previous grant; bridge_session_grant accepts only a live hashed session", async () => {
  for (const sig of ["katalist_priv.mint_bridge_grant(uuid,uuid,uuid,uuid)", "katalist_priv.bridge_session_grant(text)"]) {
    assert.equal(await canExecute("authenticated", sig), false, sig);
  }
  const thingId = await h.asUser(deva.id, (s) => s.value("SELECT (create_thing('Bridged', $1, NULL, NULL, NULL, NULL, NULL, false, NULL)).id", [ravi.actorId]));
  const assignment = await h.asAdmin((s) => s.value("SELECT current_assignment_id FROM public.things WHERE id = $1", [thingId]));
  const mint = () => asPostgres(null, (s) => s.one("SELECT * FROM katalist_priv.mint_bridge_grant($1, $2, $3, $4)", [thingId, assignment, ravi.actorId, deva.actorId]));
  const first = await mint();
  assert.match(first.token, /^[0-9a-f]{64}$/);
  const stored = await h.asAdmin((s) => s.one("SELECT to_jsonb(g) AS row, token_hash = katalist_priv.hash_token($2) AS hashed FROM public.bridge_grants g WHERE id = $1", [first.grant_id, first.token]));
  assert.equal(stored.hashed, true, "token_hash is the hash of the token");
  assert.ok(!JSON.stringify(stored.row).includes(first.token), "the raw token is not stored anywhere in the row");
  const second = await mint();
  const prev = await h.asAdmin((s) => s.one("SELECT revoked_at IS NOT NULL AS revoked, revoked_reason FROM public.bridge_grants WHERE id = $1", [first.grant_id]));
  assert.deepEqual(prev, { revoked: true, revoked_reason: "reissued" });

  const session = `xc-016-session-${randomUuid()}`;
  await h.asAdmin((s) =>
    s.query("INSERT INTO public.bridge_sessions (grant_id, session_hash, expires_at) VALUES ($1, katalist_priv.hash_token($2), now() + interval '1 hour')", [second.grant_id, session]),
  );
  const live = await asPostgres(null, (s) => s.value("SELECT (katalist_priv.bridge_session_grant($1)).id", [session]));
  assert.equal(live, second.grant_id);
  const wrong = await h.probe("admin", (s) => s.value("SELECT (katalist_priv.bridge_session_grant($1)).id", ["not-a-session"]));
  assert.match(errorOf(wrong), /no longer active/);
  const rawHash = await h.probe("admin", (s) => s.value("SELECT (katalist_priv.bridge_session_grant(katalist_priv.hash_token($1))).id", [session]));
  assert.equal(rawHash.ok, false, "the stored hash itself is not a usable session token");
});

test("XC-SQL-016: move_assignment hands the Thing over and revoke_bridge_for_assignment revokes the old holder's bridge grants and sessions", async () => {
  for (const sig of ["katalist_priv.move_assignment(uuid,uuid,uuid,text)", "katalist_priv.revoke_bridge_for_assignment(uuid,text)"]) {
    assert.equal(await canExecute("authenticated", sig), false, sig);
  }
  const thingId = await h.asUser(deva.id, (s) => s.value("SELECT (create_thing('Handover', $1, NULL, NULL, NULL, NULL, NULL, false, NULL)).id", [ravi.actorId]));
  const oldAssignment = await h.asAdmin((s) => s.value("SELECT current_assignment_id FROM public.things WHERE id = $1", [thingId]));
  const grant = await asPostgres(null, (s) => s.one("SELECT * FROM katalist_priv.mint_bridge_grant($1, $2, $3, $4)", [thingId, oldAssignment, ravi.actorId, deva.actorId]));
  const session = `xc-016-move-${randomUuid()}`;
  await h.asAdmin((s) =>
    s.query("INSERT INTO public.bridge_sessions (grant_id, session_hash, expires_at) VALUES ($1, katalist_priv.hash_token($2), now() + interval '1 hour')", [grant.grant_id, session]),
  );
  await asPostgres(null, (s) => s.query("SELECT katalist_priv.move_assignment($1, $2, $3, 'xc-016')", [thingId, priya.id, deva.id]));
  const state = await h.asAdmin((s) =>
    s.one(
      `SELECT t.current_assignee_actor_id AS assignee, t.acknowledgement::text AS ack,
              (SELECT ended_reason FROM public.thing_assignments WHERE id = $2) AS ended,
              (SELECT revoked_reason FROM public.bridge_grants WHERE id = $3) AS grant_reason,
              (SELECT revoked_at IS NOT NULL FROM public.bridge_sessions WHERE grant_id = $3) AS session_revoked,
              (SELECT count(*)::int FROM public.thing_activity WHERE thing_id = $1 AND event = 'reassigned') AS logged
         FROM public.things t WHERE t.id = $1`,
      [thingId, oldAssignment, grant.grant_id],
    ),
  );
  assert.deepEqual(state, { assignee: priya.actorId, ack: "waiting_for_catch", ended: "reassigned", grant_reason: "reassigned", session_revoked: true, logged: 1 });
  const dead = await h.probe("admin", (s) => s.value("SELECT (katalist_priv.bridge_session_grant($1)).id", [session]));
  assert.match(errorOf(dead), /no longer active/, "the old holder's link stops working");
  const noop = await asPostgres(null, (s) => s.query("SELECT katalist_priv.revoke_bridge_for_assignment(NULL, 'x')"));
  assert.ok(Array.isArray(noop), "a NULL assignment is a no-op");
});

// ── XC-STO-001: owner-only overwrite and removal ───────────────────────────
test("XC-STO-001: \"avatars own update\" and \"avatars own delete\" let only the owner replace or remove avatars/<own id>/…", async () => {
  const path = `${owner.id}/avatar.png`;
  const own = await h.storage.access({ user: owner.id }, "avatars", path);
  assert.deepEqual([own.update, own.delete], [true, true]);
  for (const actor of [{ user: collab.id }, { user: outsider.id }, "anon"]) {
    const a = await h.storage.access(actor, "avatars", path, { owner: owner.id });
    assert.deepEqual([a.update, a.delete], [false, false], JSON.stringify(actor));
  }
});

test("XC-STO-001: \"list covers updatable by owner\": the List owner can replace the cover; members, outsiders and anon cannot", async () => {
  const path = `${L}/cover-${randomUuid()}.png`;
  assert.equal((await h.storage.access({ user: owner.id }, "list-covers", path)).update, true);
  for (const actor of [{ user: collab.id }, { user: viewer.id }, { user: outsider.id }, "anon"]) {
    const a = await h.storage.access(actor, "list-covers", path, { owner: owner.id });
    assert.equal(a.update, false, JSON.stringify(actor));
  }
});

test("XC-STO-001: \"list covers updatable by owner\": someone who is not the List owner cannot replace an object under list-covers/<list>/ even if they uploaded it", async () => {
  for (const who of [collab, outsider]) {
    const a = await h.storage.access({ user: who.id }, "list-covers", `${L}/cover-${randomUuid()}.png`, { owner: who.id });
    assert.equal(a.update, false, `${who.name} replaced a cover of a List they do not own`);
  }
});

test("XC-STO-001: \"hub files updatable by owner\": only the uploader can replace a hub file", async () => {
  const path = `${L}/${randomUuid()}-plan.pdf`;
  assert.equal((await h.storage.access({ user: collab.id }, "hub-files", path)).update, true, "the uploader");
  for (const actor of [{ user: owner.id }, { user: viewer.id }, { user: outsider.id }, "anon"]) {
    const a = await h.storage.access(actor, "hub-files", path, { owner: collab.id });
    assert.equal(a.update, false, JSON.stringify(actor));
  }
});

test("XC-STO-001: \"list chat updatable by uploader\": only the uploader can replace their chat attachment", async () => {
  const path = `${L}/${collab.id}/${randomUuid()}-brief.pdf`;
  assert.equal((await h.storage.access({ user: collab.id }, "list-chat", path)).update, true, "the uploader");
  for (const actor of [{ user: owner.id }, { user: viewer.id }, { user: outsider.id }, "anon"]) {
    const a = await h.storage.access(actor, "list-chat", path, { owner: collab.id });
    assert.equal(a.update, false, JSON.stringify(actor));
  }
});

// ── XC-STO-002: design covers deletable by list managers ───────────────────
test("XC-STO-002: \"design covers deletable by list managers\": the List owner and collaborators can delete a design cover; view-only, outsiders and anon cannot", async () => {
  const design = await h.asUser(owner.id, (s) =>
    s.value("SELECT (public.add_design_resource($1, 'https://www.figma.com/design/AbCdEf1234567890xyZ123/N?node-id=1-2', 'Checkout')).id", [L]),
  );
  const path = `${L}/${design}/cover1.png`;
  const del = async (actor) => (await h.storage.access(actor, "design-covers", path, { owner: owner.id })).delete;
  assert.equal(await del({ user: owner.id }), true, "owner");
  assert.equal(await del({ user: collab.id }), true, "collaborator");
  assert.equal(await del({ user: viewer.id }), false, "view-only member");
  assert.equal(await del({ user: outsider.id }), false, "outsider");
  assert.equal(await del("anon"), false, "anon");
});
