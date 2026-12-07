// Catalogue 05, sections A8 (storage), A9/A14 (code activity, QA, Bridge tables and RPCs) and H (mobile wire contract).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { createHarness, errorOf, makeList, makeThing } from "./_fixtures.mjs";
import { randomUuid } from "../../support/supabase-rls-harness.mjs";

const inventory = JSON.parse(readFileSync(new URL("../../support/mobile-call-inventory.json", import.meta.url), "utf8"));

let h;
before(async () => {
  h = await createHarness();
});
after(async () => h?.close());

const codeOf = (r) => (r.ok ? null : r.error.code);
// 32 fresh bytes per call (state hashes are UNIQUE).
const hash = "decode(md5(random()::text) || md5(random()::text), 'hex')";

// ---------------- A8 storage ----------------

test("RLS-140: the replay provisions the seven known buckets with their limits", async () => {
  const rows = await h.asAdmin((s) => s.query("SELECT id, public, file_size_limit::bigint AS size, allowed_mime_types::text AS mimes FROM storage.buckets ORDER BY id"));
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  for (const id of ["avatars", "list-chat", "hub-files", "bucket-note-files", "design-covers", "qa-evidence", "profile-covers"]) assert.ok(byId[id], id);
  assert.equal(byId.avatars.public, true);
  assert.equal(byId["profile-covers"].public, true);
  assert.equal(Number(byId["profile-covers"].size), 2 * 1024 * 1024);
  assert.equal(byId["profile-covers"].mimes, "{image/jpeg,image/png,image/webp}");
  assert.equal(Number(byId["design-covers"].size), 5 * 1024 * 1024);
  assert.equal(byId["design-covers"].mimes, "{image/png,image/jpeg,image/webp}");
  assert.equal(Number(byId["qa-evidence"].size), 25 * 1024 * 1024);
  for (const id of ["list-chat", "hub-files", "bucket-note-files", "design-covers", "qa-evidence"]) assert.equal(byId[id].public, false, `${id} is private`);
});

test("RLS-140: thing-attachments and list-covers buckets are created by a migration, so a fresh project works (B-17)", async () => {
  const ids = (await h.asAdmin((s) => s.query("SELECT id FROM storage.buckets"))).map((r) => r.id);
  assert.ok(ids.includes("thing-attachments"), "thing-attachments bucket missing from the migrations");
  assert.ok(ids.includes("list-covers"), "list-covers bucket missing from the migrations");
});

test("RLS-141: avatars and profile-covers are public to read and writable only in the caller's own folder", async () => {
  const a = await h.createUser("S141 A");
  const b = await h.createUser("S141 B");
  for (const [bucket, file] of [["avatars", "avatar.png"], ["profile-covers", "cover.jpg"]]) {
    assert.equal((await h.storage.access("anon", bucket, `${b.id}/${file}`, { owner: b.id })).read, true, `${bucket} anon read`);
    const foreign = await h.storage.access({ user: a.id }, bucket, `${b.id}/${file}`, { owner: b.id });
    assert.deepEqual({ insert: foreign.insert, update: foreign.update, delete: foreign.delete }, { insert: false, update: false, delete: false }, `${bucket} under B`);
    const own = await h.storage.access({ user: a.id }, bucket, `${a.id}/${file}`);
    assert.equal(own.insert, true, `${bucket} own insert`);
  }
});

test("RLS-142: a list-chat file is not readable by someone outside the List (B-03)", async () => {
  const o = await h.createUser("S142 Owner");
  const m = await h.createUser("S142 Member");
  const c = await h.createUser("S142 Outsider");
  const list = await makeList(h, o, [[m, "view_only"]]);
  const path = `${list}/${o.id}/${randomUuid()}-minutes.pdf`;
  assert.equal((await h.storage.access({ user: m.id }, "list-chat", path, { owner: o.id })).read, true, "a member can read");
  assert.equal((await h.storage.access({ user: c.id }, "list-chat", path, { owner: o.id })).read, false, "an outsider must not read");
});

test("RLS-143: a hub-files object is not readable by someone outside the List (B-03)", async () => {
  const o = await h.createUser("S143 Owner");
  const c = await h.createUser("S143 Outsider");
  const list = await makeList(h, o);
  const path = `${list}/${randomUuid()}-plan.pdf`;
  assert.equal((await h.storage.access({ user: c.id }, "hub-files", path, { owner: o.id })).read, false);
});

test("RLS-144: a list-covers object is not readable by someone outside the List (B-03)", async () => {
  const o = await h.createUser("S144 Owner");
  const c = await h.createUser("S144 Outsider");
  const list = await makeList(h, o);
  const path = `${list}/${randomUuid()}.jpg`;
  assert.equal((await h.storage.access({ user: c.id }, "list-covers", path, { owner: o.id })).read, false);
});

test("RLS-145: someone outside a List cannot upload into its list-chat or list-covers prefix (B-03)", async () => {
  const o = await h.createUser("S145 Owner");
  const c = await h.createUser("S145 Outsider");
  const list = await makeList(h, o);
  assert.equal((await h.storage.access({ user: c.id }, "list-chat", `${list}/${c.id}/${randomUuid()}-x.pdf`)).insert, false, "list-chat");
  assert.equal((await h.storage.access({ user: c.id }, "list-covers", `${list}/${randomUuid()}.jpg`)).insert, false, "list-covers");
  assert.equal((await h.storage.access({ user: c.id }, "hub-files", `${list}/${randomUuid()}-x.pdf`)).insert, false, "hub-files");
});

test("RLS-146: thing-attachments staging is per user and final files follow Thing visibility", async () => {
  const a = await h.createUser("S146 A");
  const b = await h.createUser("S146 B");
  const t = await makeThing(h, a);
  assert.equal((await h.storage.access({ user: a.id }, "thing-attachments", `staging/${b.id}/${randomUuid()}/f.pdf`, { owner: b.id })).insert, false, "A cannot stage under B");
  assert.equal((await h.storage.access({ user: a.id }, "thing-attachments", `staging/${b.id}/${randomUuid()}/f.pdf`, { owner: b.id })).read, false, "A cannot read B's staging");
  const final = `things/${t}/${randomUuid()}/f.pdf`;
  assert.equal((await h.storage.access({ user: b.id }, "thing-attachments", final, { owner: a.id })).read, false, "B cannot read a Thing they cannot view");
  assert.equal((await h.storage.access({ user: a.id }, "thing-attachments", final, { owner: a.id })).read, true, "the owner can read");
});

test("RLS-147: bucket-note-files are private to their owner and cannot be overwritten in place", async () => {
  const a = await h.createUser("S147 A");
  const b = await h.createUser("S147 B");
  const path = `${a.id}/${randomUuid()}/sketch.png`;
  assert.equal((await h.storage.access({ user: b.id }, "bucket-note-files", path, { owner: a.id })).read, false, "B cannot read A's file");
  const own = await h.storage.access({ user: a.id }, "bucket-note-files", path, { owner: a.id });
  assert.equal(own.read, true);
  assert.equal(own.update, false, "no UPDATE policy, so an upsert overwrite fails");
});

test("RLS-149: no client role touches qa-evidence objects directly", async () => {
  const o = await h.createUser("S149 Owner");
  const list = await makeList(h, o);
  const path = `${list}/${randomUuid()}/evidence.png`;
  for (const actor of [{ user: o.id }, "anon"]) {
    assert.deepEqual(await h.storage.access(actor, "qa-evidence", path, { owner: o.id }), { read: false, insert: false, update: false, delete: false }, JSON.stringify(actor));
  }
});

test("CONTRACT-013: the mobile storage path conventions satisfy the folder checks", async () => {
  const o = await h.createUser("S013 Owner");
  const m = await h.createUser("S013 Member");
  const list = await makeList(h, o, [[m, "collaborator"]]);
  const cases = [
    [m, "thing-attachments", `staging/${m.id}/${randomUuid()}/file.pdf`],
    [m, "avatars", `${m.id}/avatar.png`],
    [m, "profile-covers", `${m.id}/cover.jpg`],
    [m, "list-chat", `${list}/${m.id}/${randomUuid()}-file.pdf`],
    [m, "hub-files", `${list}/${randomUuid()}-file.pdf`],
    [m, "bucket-note-files", `${m.id}/${randomUuid()}/file.png`],
    [o, "list-covers", `${list}/${randomUuid()}.jpg`],
  ];
  for (const [u, bucket, path] of cases) {
    const r = await h.storage.access({ user: u.id }, bucket, path);
    assert.equal(r.insert, true, `${bucket}: ${path}`);
    assert.equal(r.read, true, `${bucket} read back`);
  }
});

// ---------------- A9 / A14 code activity ----------------

async function codeActivityList(owner, members = [], { allow = true, connect = true } = {}) {
  const list = await makeList(h, owner, members);
  await h.asAdmin(async (s) => {
    await s.query("INSERT INTO public.code_activity_settings (key, value) VALUES ('master', 'true'::jsonb) ON CONFLICT (key) DO UPDATE SET value = 'true'::jsonb");
    if (allow) await s.query("INSERT INTO public.code_activity_list_allowlist (list_id) VALUES ($1)", [list]);
  });
  let connection = null;
  if (connect) {
    connection = await h.asAdmin((s) =>
      s.value("INSERT INTO public.code_activity_connections (list_id, status, installation_id, repository_id, repository_full_name, connected_by_profile_id) VALUES ($1, 'active', 9001, 77, 'acme/app', $2) RETURNING id", [list, owner.id]),
    );
    await h.asAdmin((s) =>
      s.query("INSERT INTO public.code_activity_changes (connection_id, kind, provider_key, pr_number, pr_state, title, provider_updated_at, last_activity_at) VALUES ($1, 'pull_request', '12', 12, 'open', 'Fix login', now(), now())", [connection]),
    );
  }
  return { list, connection };
}

test("RLS-120: List viewers read only the granted connection columns, and only for an enabled, verified connection", async () => {
  const o = await h.createUser("K120 Owner");
  const v = await h.createUser("K120 Viewer");
  const x = await h.createUser("K120 Outsider");
  const { list, connection } = await codeActivityList(o, [[v, "view_only"]]);
  assert.equal((await h.asUser(v.id, (s) => s.query("SELECT id, status, repository_full_name FROM public.code_activity_connections WHERE list_id = $1", [list]))).length, 1);
  const secret = await h.probe({ user: v.id }, (s) => s.query("SELECT sync_lease_token FROM public.code_activity_connections"));
  assert.match(errorOf(secret) ?? "", /permission denied/, "lease token is outside the column grant");
  const installation = await h.probe({ user: v.id }, (s) => s.query("SELECT installation_id FROM public.code_activity_connections"));
  assert.match(errorOf(installation) ?? "", /permission denied/);
  assert.equal((await h.asUser(x.id, (s) => s.query("SELECT id FROM public.code_activity_connections WHERE list_id = $1", [list]))).length, 0, "outsider");
  await h.asAdmin((s) => s.query("UPDATE public.code_activity_connections SET needs_reverification = true WHERE id = $1", [connection]));
  assert.equal((await h.asUser(v.id, (s) => s.query("SELECT id FROM public.code_activity_connections WHERE list_id = $1", [list]))).length, 0, "hidden while reverification is pending");
  await h.asAdmin(async (s) => {
    await s.query("UPDATE public.code_activity_connections SET needs_reverification = false WHERE id = $1", [connection]);
    await s.query("DELETE FROM public.code_activity_list_allowlist WHERE list_id = $1", [list]);
  });
  assert.equal((await h.asUser(v.id, (s) => s.query("SELECT id FROM public.code_activity_connections WHERE list_id = $1", [list]))).length, 0, "hidden when the List is not allowlisted");
});

test("RLS-121: code activity internals are not directly readable by authenticated or service_role", async () => {
  const o = await h.createUser("K121 Owner");
  const tables = ["settings", "list_allowlist", "auth_states", "selection_proofs", "changes", "deliveries", "budget", "confirmations", "workspace_sources"].map((t) => `public.code_activity_${t}`);
  for (const table of tables) {
    assert.ok(await h.asAdmin((s) => s.value("SELECT to_regclass($1) IS NOT NULL", [table])), `${table} exists`);
    for (const actor of [{ user: o.id }, "service"]) {
      const r = await h.probe(actor, (s) => s.query(`SELECT 1 FROM ${table} LIMIT 1`));
      assert.match(errorOf(r) ?? "", /permission denied/, `${table} as ${JSON.stringify(actor)}`);
    }
  }
});

test("CODE-001: code_activity_start_authorization refuses non-owners, connected Lists and a sixth attempt in ten minutes", async () => {
  const o = await h.createUser("K001 Owner");
  const c = await h.createUser("K001 Collaborator");
  const fresh = await codeActivityList(o, [[c, "collaborator"]], { connect: false });
  const start = `SELECT code_activity_start_authorization($1, 'oauth', ${hash}, ${hash})`;
  assert.equal(codeOf(await h.probe({ user: c.id }, (s) => s.query(start, [fresh.list]))), "42501", "collaborator");
  for (let i = 0; i < 5; i++) await h.asUser(o.id, (s) => s.query(start, [fresh.list]));
  assert.equal(codeOf(await h.probe({ user: o.id }, (s) => s.query(start, [fresh.list]))), "54000", "rate limited");
  const connected = await codeActivityList(o);
  assert.equal(codeOf(await h.probe({ user: o.id }, (s) => s.query(start, [connected.list]))), "23505", "already connected");
});

test("CODE-002: code_activity_connect and code_activity_disconnect refuse non-owners and an unconfirmed disconnect", async () => {
  const o = await h.createUser("K002 Owner");
  const c = await h.createUser("K002 Collaborator");
  const { list } = await codeActivityList(o, [[c, "collaborator"]]);
  const connect = await h.probe({ user: c.id }, (s) => s.query(`SELECT code_activity_connect($1, $2, ${hash}, true)`, [list, randomUuid()]));
  assert.equal(codeOf(connect), "42501");
  assert.equal(codeOf(await h.probe({ user: c.id }, (s) => s.query("SELECT code_activity_disconnect($1, true)", [list]))), "42501", "collaborator disconnect");
  assert.equal(codeOf(await h.probe({ user: o.id }, (s) => s.query("SELECT code_activity_disconnect($1, false)", [list]))), "42501", "unconfirmed disconnect");
  assert.equal(await h.asAdmin((s) => s.value("SELECT status::text FROM public.code_activity_connections WHERE list_id = $1", [list])), "active");
});

test("CODE-003: the activity feed and change reader return nothing to non-viewers or while the List is not enabled", async () => {
  const o = await h.createUser("K003 Owner");
  const v = await h.createUser("K003 Viewer");
  const x = await h.createUser("K003 Outsider");
  const { list } = await codeActivityList(o, [[v, "view_only"]]);
  const change = await h.asAdmin((s) => s.value("SELECT ch.id FROM public.code_activity_changes ch JOIN public.code_activity_connections c ON c.id = ch.connection_id WHERE c.list_id = $1", [list]));
  const feed = (u) => h.asUser(u.id, (s) => s.query("SELECT id FROM code_activity_feed($1, NULL, NULL, 25)", [list]));
  const read = (u) => h.asUser(u.id, (s) => s.query("SELECT id FROM code_activity_change_for_read($1, $2)", [list, change]));
  assert.equal((await feed(v)).length, 1, "a viewer sees the change");
  assert.equal((await feed(x)).length, 0, "outsider feed");
  assert.equal((await read(x)).length, 0, "outsider change");
  await h.asAdmin((s) => s.query("UPDATE public.code_activity_settings SET value = 'false'::jsonb WHERE key = 'master'"));
  try {
    assert.equal((await feed(v)).length, 0, "flag off feed");
    assert.equal((await read(v)).length, 0, "flag off change");
  } finally {
    await h.asAdmin((s) => s.query("UPDATE public.code_activity_settings SET value = 'true'::jsonb WHERE key = 'master'"));
  }
});

test("CODE-004: code_activity_begin_refresh refuses view_only members, a held lease and a refresh within ten seconds", async () => {
  const o = await h.createUser("K004 Owner");
  const v = await h.createUser("K004 Viewer");
  const { list, connection } = await codeActivityList(o, [[v, "view_only"]]);
  assert.equal(codeOf(await h.probe({ user: v.id }, (s) => s.query("SELECT * FROM code_activity_begin_refresh($1)", [list]))), "42501");
  await h.asAdmin((s) => s.query("UPDATE public.code_activity_connections SET sync_lease_until = now() + interval '30 seconds' WHERE id = $1", [connection]));
  assert.equal(codeOf(await h.probe({ user: o.id }, (s) => s.query("SELECT * FROM code_activity_begin_refresh($1)", [list]))), "55006");
  await h.asAdmin((s) => s.query("UPDATE public.code_activity_connections SET sync_lease_until = NULL, last_refresh_started_at = now() WHERE id = $1", [connection]));
  assert.equal(codeOf(await h.probe({ user: o.id }, (s) => s.query("SELECT * FROM code_activity_begin_refresh($1)", [list]))), "54000");
});

test("CODE-006: the installation budget stops at 300 interactive and 700 background units per hour", async () => {
  const take = (cost, interactive) => h.asService((s) => s.value("SELECT code_activity_server_take_budget(4242, $1, $2)", [cost, interactive]));
  for (let i = 0; i < 3; i++) assert.equal(await take(100, true), true);
  assert.equal(await take(1, true), false, "interactive budget spent");
  for (let i = 0; i < 7; i++) assert.equal(await take(100, false), true);
  assert.equal(await take(1, false), false, "background budget spent");
  const o = await h.createUser("K006 Client");
  assert.equal((await h.probe({ user: o.id }, (s) => s.query("SELECT code_activity_server_take_budget(4242, 1, true)"))).ok, false, "clients cannot take budget");
});

test("CODE-007: an installation event with more than 200 removed repositories is refused with 22023", async () => {
  const ids = Array.from({ length: 201 }, (_, i) => i + 1);
  const r = await h.probe("service", (s) => s.query("SELECT code_activity_server_apply_installation_event(9001, 'removed', $1::bigint[], $2, $3)", [ids, randomUuid(), randomUuid()]));
  assert.equal(codeOf(r), "22023");
});

test("CODE-008: assignee candidates are returned only to members who can create Things in the List", async () => {
  const o = await h.createUser("K008 Owner");
  const c = await h.createUser("K008 Collaborator");
  const v = await h.createUser("K008 Viewer");
  const { list } = await codeActivityList(o, [[c, "collaborator"], [v, "view_only"]]);
  const names = await h.asUser(c.id, (s) => s.query("SELECT role FROM code_activity_assignee_candidates($1)", [list]));
  assert.deepEqual(names.map((r) => r.role).sort(), ["collaborator", "owner"]);
  const viewer = await h.probe({ user: v.id }, (s) => s.query("SELECT * FROM code_activity_assignee_candidates($1)", [list]));
  assert.ok(!viewer.ok || viewer.result.length === 0, "a view_only member gets nothing");
});

// ---------------- QA and Bridge RPCs ----------------

test("QA-010: QA archive RPCs refuse non-managers and qa_delete_view cannot delete another person's view", async () => {
  const o = await h.createUser("Q010 Owner");
  const v = await h.createUser("Q010 Viewer");
  const x = await h.createUser("Q010 Outsider");
  const list = await makeList(h, o, [[v, "view_only"]]);
  const seeded = await h.asUser(o.id, async (s) => {
    const app = await s.one("SELECT * FROM qa_upsert_application($1, NULL, 'Web application', 'web', NULL)", [list]);
    const env = await s.one("SELECT * FROM qa_upsert_environment($1, NULL, 'QA')", [list]);
    const account = await s.one(
      "SELECT * FROM qa_save_account($1, NULL, $2, $3, 'QA Dispatcher', 'Dispatcher', 'qa@example.test', NULL, ARRAY['collaborator'], ARRAY[]::text[], ARRAY[]::uuid[], ARRAY[]::uuid[])",
      [list, app.id, env.id],
    );
    const kase = await s.value("SELECT qa_save_case($1, NULL, 'Login works', 'pre', '[{\"action\":\"Open\",\"expected\":\"Opens\"}]'::jsonb, 'high', 'Auth', ARRAY['web'])", [list]);
    const view = await s.one("SELECT * FROM qa_save_view($1, 'library', 'Mine', '{}'::jsonb)", [list]);
    // Run fixture for qa_unlink_thing: build -> run with the case -> link a Thing to the run case.
    const build = await s.one("SELECT * FROM qa_register_build($1, $2, $3, 'web.1')", [list, app.id, env.id]);
    const run = await s.one("SELECT * FROM qa_create_run($1, 'Release run', $2, $3, $4, '{}'::jsonb, ARRAY[$5]::uuid[], '{}'::jsonb, 'q010-run')", [list, app.id, env.id, build.id, kase.case_id]);
    const runCase = await s.value("SELECT id FROM public.qa_run_cases WHERE run_id = $1", [run.id]);
    const thing = await s.value("SELECT (create_thing('QA bug', NULL, NULL, NULL, NULL, 'now', NULL, false, $1)).id", [list]);
    const link = await s.one("SELECT * FROM qa_link_thing($1, NULL, $2)", [runCase, thing]);
    return { account: account.id, caseId: kase.case_id, view: view.id, link: link.id };
  });
  for (const u of [v, x]) {
    assert.equal((await h.probe({ user: u.id }, (s) => s.query("SELECT qa_archive_account($1, true)", [seeded.account]))).ok, false, `${u.name} archive account`);
    assert.equal((await h.probe({ user: u.id }, (s) => s.query("SELECT qa_archive_case($1, true)", [seeded.caseId]))).ok, false, `${u.name} archive case`);
    await h.probe({ user: u.id }, (s) => s.query("SELECT qa_delete_view($1)", [seeded.view]));
    assert.equal((await h.probe({ user: u.id }, (s) => s.query("SELECT qa_unlink_thing($1)", [seeded.link]))).ok, false, `${u.name} unlink`);
  }
  assert.equal(await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.qa_thing_links WHERE id = $1", [seeded.link])), 1, "the link survives");
  await h.asUser(o.id, (s) => s.query("SELECT qa_unlink_thing($1)", [seeded.link]));
  assert.equal(await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.qa_thing_links WHERE id = $1", [seeded.link])), 0, "the manager can unlink");
  const state = await h.asAdmin((s) =>
    s.one("SELECT (SELECT archived_at FROM public.qa_accounts WHERE id = $1) AS account, (SELECT archived_at FROM public.qa_cases WHERE id = $2) AS kase, (SELECT count(*)::int FROM public.qa_saved_views WHERE id = $3) AS views", [seeded.account, seeded.caseId, seeded.view]),
  );
  assert.deepEqual(state, { account: null, kase: null, views: 1 });
});

test("RLS-128: Bridge grants and sessions are invisible to authenticated and anon clients", async () => {
  const o = await h.createUser("B128 Owner");
  for (const table of ["bridge_grants", "bridge_sessions"]) {
    for (const actor of [{ user: o.id }, "anon"]) {
      const r = await h.probe(actor, (s) => s.query(`SELECT 1 FROM public.${table}`));
      assert.ok(!r.ok || r.result.length === 0, `${table} as ${JSON.stringify(actor)}`);
    }
  }
});

test("RPC-110: only the Thing Owner can issue, list or revoke Bridge grants", async () => {
  const o = await h.createUser("B110 Owner");
  const x = await h.createUser("B110 Other");
  const guest = await h.asUser(o.id, (s) => s.value("SELECT (create_external_actor('Guest Plumber', NULL, 'guest@example.test')).id"));
  const t = await makeThing(h, o, { title: "Fix the tap" });
  // Explicit connections (20261013120000) block new hand-offs to external actors; model a legacy Bridge-held Thing.
  await h.asAdmin((s) => s.exec("ALTER TABLE public.thing_assignments DISABLE TRIGGER trg_assignments_require_connection"));
  try {
    await h.asUser(o.id, (s) => s.query("SELECT reassign_thing($1, $2)", [t, guest]));
  } finally {
    await h.asAdmin((s) => s.exec("ALTER TABLE public.thing_assignments ENABLE TRIGGER trg_assignments_require_connection"));
  }
  // D23 retires the Bridge entry point: a signed-in user, the owner included, can no longer issue a grant (T-14).
  assert.match(errorOf(await h.probe({ user: o.id }, (s) => s.query("SELECT * FROM issue_bridge_grant($1)", [t]))) ?? "", /permission denied/, "the owner is refused");
  assert.match(errorOf(await h.probe({ user: x.id }, (s) => s.query("SELECT * FROM issue_bridge_grant($1)", [t]))) ?? "", /permission denied/, "non-owner issue");
  // Later steps need a grant, so it is seeded server-side (old links still answer through the bridge_* functions).
  // katalist_priv.mint_bridge_grant is not executable by service_role either, so the seed runs as the database owner.
  const held = await h.asAdmin((s) => s.one("SELECT current_assignment_id AS assignment, current_assignee_actor_id AS assignee FROM public.things WHERE id = $1", [t]));
  const grant = await h.asAdmin((s) => s.value("SELECT grant_id FROM katalist_priv.mint_bridge_grant($1, $2, $3, $4)", [t, held.assignment, held.assignee, o.actorId]));
  assert.ok(grant, "the grant is seeded server-side");
  const listed = await h.probe({ user: x.id }, (s) => s.query("SELECT * FROM list_bridge_grants($1)", [t]));
  assert.ok(!listed.ok || listed.result.length === 0, "non-owner list");
  assert.match(errorOf(await h.probe({ user: x.id }, (s) => s.query("SELECT revoke_bridge_grant($1)", [grant]))) ?? "", /not found/);
  assert.equal((await h.asUser(o.id, (s) => s.query("SELECT * FROM list_bridge_grants($1)", [t]))).length, 1);
});

// ---------------- H mobile wire contract ----------------

test("CONTRACT-002: every RPC the mobile app calls exists with its named parameters and is executable by authenticated", async () => {
  const problems = [];
  for (const [name, { params, sites }] of Object.entries(inventory.rpcs)) {
    const fns = await h.asAdmin((s) =>
      s.query(
        "SELECT p.oid::regprocedure::text AS sig, coalesce(p.proargnames, '{}') AS names, coalesce(array_length(p.proargtypes, 1), 0) AS nin, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS can FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = $1",
        [name],
      ),
    );
    if (fns.length === 0) {
      problems.push(`${name}: missing (${sites[0]})`);
      continue;
    }
    const fit = fns.find((f) => params.every((p) => f.names.slice(0, f.nin).includes(p)));
    if (!fit) problems.push(`${name}: no overload takes ${params.join(", ")} (${sites[0]})`);
    else if (!fit.can) problems.push(`${name}: authenticated cannot execute ${fit.sig}`);
  }
  assert.ok(Object.keys(inventory.rpcs).length >= 80, "the inventory covers the mobile RPC surface");
  assert.deepEqual(problems, []);
});

test("CONTRACT-003: every table and column the mobile app reads or writes exists", async () => {
  const problems = [];
  for (const [table, { columns, sites }] of Object.entries(inventory.tables)) {
    const have = new Set((await h.asAdmin((s) => s.query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1", [table]))).map((r) => r.column_name));
    if (have.size === 0) {
      problems.push(`${table}: missing (${sites[0]})`);
      continue;
    }
    for (const c of columns) if (!have.has(c)) problems.push(`${table}.${c}: missing (${sites.join(", ")})`);
  }
  assert.deepEqual(problems, []);
});

test("CONTRACT-004: list_assignable_people returns the profile_id the mobile app reads (B-34)", async () => {
  const cols = await h.asAdmin((s) =>
    s.value("SELECT array_agg(name ORDER BY ord) FROM pg_proc p, unnest(p.proargnames, p.proargmodes) WITH ORDINALITY AS a(name, mode, ord) WHERE p.proname = 'list_assignable_people' AND a.mode = 't'"),
  );
  assert.ok(cols.includes("actor_id"));
  assert.ok(cols.includes("profile_id"), `returned columns: ${cols.join(", ")}`);
});

test("CONTRACT-011: every table on the mobile katalist-movement channel is in the supabase_realtime publication", async () => {
  const published = new Set((await h.asAdmin((s) => s.query("SELECT tablename FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public'"))).map((r) => r.tablename));
  assert.equal(inventory.realtime_tables.length, 16);
  assert.deepEqual(inventory.realtime_tables.filter((t) => !published.has(t)), []);
});
