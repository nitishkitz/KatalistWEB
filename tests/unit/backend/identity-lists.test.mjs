// Catalogue 05, sections A2/A3 and A11: profiles, identity, Lists, membership and connections.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { connect, createHarness, makeList, makeThing } from "./_fixtures.mjs";
import { randomUuid } from "../../support/supabase-rls-harness.mjs";

let h;
before(async () => {
  h = await createHarness();
});
after(async () => h?.close());

// ---------------- A2 profiles / identity ----------------

test("RLS-001: a user selects only their own profiles row", async () => {
  const a = await h.createUser("P1 A");
  await h.createUser("P1 B");
  const rows = await h.asUser(a.id, (s) => s.query("SELECT id FROM public.profiles"));
  assert.deepEqual(rows.map((r) => r.id), [a.id]);
});

test("RLS-002: inserting a profile row for another id fails WITH CHECK", async () => {
  const a = await h.createUser("P2 A");
  const r = await h.probe({ user: a.id }, (s) => s.query("INSERT INTO public.profiles (id, display_name) VALUES ($1, 'Imposter')", [randomUuid()]));
  assert.equal(r.ok, false);
  assert.match(r.error.message, /row-level security/);
});

test("RLS-003: updating another user's profile changes 0 rows", async () => {
  const a = await h.createUser("P3 A");
  const b = await h.createUser("P3 B");
  const res = await h.asUser(a.id, (s) => s.run("UPDATE public.profiles SET display_name = 'Hacked' WHERE id = $1", [b.id]));
  assert.equal(res.affectedRows, 0);
});

test("RLS-004: a user cannot set their own phone_e164 or email to an unverified value (B-02)", async () => {
  const a = await h.createUser("P4 A");
  const phone = await h.probe({ user: a.id }, (s) => s.run("UPDATE public.profiles SET phone_e164 = '+919811100001' WHERE id = $1", [a.id]));
  assert.ok(!phone.ok || phone.result.affectedRows === 0, "phone_e164 must not be client-writable");
  const email = await h.probe({ user: a.id }, (s) => s.run("UPDATE public.profiles SET email = 'someone.else@example.test' WHERE id = $1", [a.id]));
  assert.ok(!email.ok || email.result.affectedRows === 0, "email must not be client-writable");
});

test("RLS-005: taking another user's connect_handle is rejected by the unique index (23505)", async () => {
  const a = await h.createUser("P5 A");
  const b = await h.createUser("P5 B");
  const handle = await h.asUser(b.id, (s) => s.value("SELECT my_connect_handle()"));
  const r = await h.probe({ user: a.id }, (s) => s.run("UPDATE public.profiles SET connect_handle = $1 WHERE id = $2", [handle, a.id]));
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "23505");
});

test("RLS-006: profiles.tour_state must be a JSON object", async () => {
  const a = await h.createUser("P6 A");
  const r = await h.probe({ user: a.id }, (s) => s.run("UPDATE public.profiles SET tour_state = '[1,2]'::jsonb WHERE id = $1", [a.id]));
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "23514");
});

test("RLS-007: actors are readable only for the caller and cannot be inserted by clients", async () => {
  const a = await h.createUser("P7 A");
  await h.createUser("P7 B");
  const rows = await h.asUser(a.id, (s) => s.query("SELECT profile_id FROM public.actors"));
  assert.deepEqual(rows.map((r) => r.profile_id), [a.id]);
  const ins = await h.probe({ user: a.id }, (s) => s.query("INSERT INTO public.actors (kind, profile_id) VALUES ('external', null)"));
  assert.equal(ins.ok, false);
});

test("RLS-008: external_identities is unreadable to authenticated users", async () => {
  const a = await h.createUser("P8 A");
  await h.asUser(a.id, (s) => s.query("SELECT create_external_actor('Ext P8', '+919811100008', null)"));
  const r = await h.probe({ user: a.id }, (s) => s.query("SELECT * FROM public.external_identities"));
  assert.ok(!r.ok || r.result.length === 0);
});

test("RLS-009: contacts are visible and writable only for owner_profile_id = caller", async () => {
  const a = await h.createUser("P9 A");
  const b = await h.createUser("P9 B");
  await h.asUser(a.id, (s) => s.query("INSERT INTO public.contacts (owner_profile_id, alias) VALUES ($1, 'mine')", [a.id]));
  const forged = await h.probe({ user: a.id }, (s) => s.query("INSERT INTO public.contacts (owner_profile_id, alias) VALUES ($1, 'theirs')", [b.id]));
  assert.equal(forged.ok, false);
  assert.equal((await h.asUser(b.id, (s) => s.query("SELECT 1 FROM public.contacts"))).length, 0);
});

test("RLS-010: app_config is readable by any signed-in user and holds no secret-looking keys", async () => {
  const a = await h.createUser("P10 A");
  const rows = await h.asUser(a.id, (s) => s.query("SELECT * FROM public.app_config"));
  for (const row of rows) {
    const text = JSON.stringify(row);
    assert.doesNotMatch(text, /secret|password|api[_-]?key|service_role|token/i, `app_config row ${text}`);
  }
});

test("RLS-011: profile_calendars rows are readable only by their owner", async () => {
  const a = await h.createUser("P11 A");
  const b = await h.createUser("P11 B");
  await h.asUser(a.id, (s) => s.query("SELECT set_my_calendar($1::jsonb)", [JSON.stringify({ timezone: "Asia/Kolkata" })]).catch(() => s.query("SELECT set_my_calendar('{}'::jsonb)")));
  const seen = await h.asUser(b.id, (s) => s.query("SELECT * FROM public.profile_calendars WHERE profile_id = $1", [a.id]));
  assert.equal(seen.length, 0);
});

test("RLS-012: signup creates exactly one profile and one user actor", async () => {
  const a = await h.createUser("P12 A");
  const counts = await h.asAdmin((s) => s.one("SELECT (SELECT count(*)::int FROM public.profiles WHERE id = $1) AS p, (SELECT count(*)::int FROM public.actors WHERE profile_id = $1 AND kind = 'user') AS a", [a.id]));
  assert.deepEqual(counts, { p: 1, a: 1 });
});

test("RLS-013: signup succeeds even when an existing profile carries the same (unverified) phone_e164 (B-02)", async () => {
  const squatter = await h.createUser("P13 Squatter");
  await h.asAdmin((s) => s.query("UPDATE public.profiles SET phone_e164 = '+919811100013' WHERE id = $1", [squatter.id]));
  const victim = await h.createUser("P13 Victim", { phone: "+919811100013" }).then(
    (u) => u,
    (e) => e,
  );
  assert.ok(!(victim instanceof Error), `victim signup must not fail: ${victim?.message}`);
});

// ---------------- A3 Lists / membership / connections ----------------

test("RLS-020: owner and members see a List and its members; outsiders see nothing", async () => {
  const o = await h.createUser("L20 Owner");
  const m = await h.createUser("L20 Member");
  const x = await h.createUser("L20 Outsider");
  const list = await makeList(h, o, [[m, "collaborator"]]);
  for (const u of [o, m]) {
    assert.equal((await h.asUser(u.id, (s) => s.query("SELECT id FROM public.lists WHERE id = $1", [list]))).length, 1);
    assert.ok((await h.asUser(u.id, (s) => s.query("SELECT 1 FROM public.list_members WHERE list_id = $1", [list]))).length >= 1);
  }
  assert.equal((await h.asUser(x.id, (s) => s.query("SELECT id FROM public.lists WHERE id = $1", [list]))).length, 0);
  assert.equal((await h.asUser(x.id, (s) => s.query("SELECT 1 FROM public.list_members WHERE list_id = $1", [list]))).length, 0);
});

test("RLS-021: a collaborator cannot rename the List directly", async () => {
  const o = await h.createUser("L21 Owner");
  const m = await h.createUser("L21 Member");
  const list = await makeList(h, o, [[m, "collaborator"]]);
  const res = await h.asUser(m.id, (s) => s.run("UPDATE public.lists SET name = 'Renamed' WHERE id = $1", [list]));
  assert.equal(res.affectedRows, 0);
});

test("RLS-022: the owner cannot transfer ownership or change a List's context", async () => {
  const o = await h.createUser("L22 Owner");
  const b = await h.createUser("L22 B");
  const list = await makeList(h, o);
  const owner = await h.probe({ user: o.id }, (s) => s.run("UPDATE public.lists SET owner_profile_id = $1 WHERE id = $2", [b.id, list]));
  assert.equal(owner.ok, false);
  const ctx = await h.probe({ user: o.id }, (s) => s.run("UPDATE public.lists SET context = 'home' WHERE id = $1", [list]));
  assert.equal(ctx.ok, false);
});

test("RLS-023: clients cannot INSERT or DELETE lists directly", async () => {
  const o = await h.createUser("L23 Owner");
  const ins = await h.probe({ user: o.id }, (s) => s.run("INSERT INTO public.lists (name, owner_profile_id, context) VALUES ('Direct', $1, 'work')", [o.id]));
  assert.equal(ins.ok, false);
  const list = await makeList(h, o);
  const del = await h.probe({ user: o.id }, (s) => s.run("DELETE FROM public.lists WHERE id = $1", [list]));
  assert.ok(!del.ok || del.result.affectedRows === 0);
});

test("RLS-024: lists.kind and a non-private cover path are rejected by CHECK constraints", async () => {
  const o = await h.createUser("L24 Owner");
  const list = await makeList(h, o);
  const kind = await h.probe("admin", (s) => s.run("UPDATE public.lists SET kind = 'channel' WHERE id = $1", [list]));
  assert.equal(kind.ok, false);
  assert.equal(kind.error.code, "23514");
  const cover = await h.probe("admin", (s) => s.run("UPDATE public.lists SET cover_storage_path = 'https://example.com/x.png' WHERE id = $1", [list]));
  assert.equal(cover.ok, false);
});

test("RLS-025: list_read_state is private and not directly writable", async () => {
  const o = await h.createUser("L25 Owner");
  const list = await makeList(h, o);
  await h.asUser(o.id, (s) => s.query("SELECT mark_list_read($1)", [list]));
  const b = await h.createUser("L25 B");
  assert.equal((await h.asUser(b.id, (s) => s.query("SELECT 1 FROM public.list_read_state"))).length, 0);
  const ins = await h.probe({ user: o.id }, (s) => s.run("INSERT INTO public.list_read_state (profile_id, list_id, last_read_at) VALUES ($1, $2, now())", [o.id, list]));
  assert.equal(ins.ok, false);
});

test("RLS-026: an outsider cannot see a contact request between two others", async () => {
  const a = await h.createUser("L26 A");
  const b = await h.createUser("L26 B");
  const x = await h.createUser("L26 X");
  await h.asUser(a.id, (s) => s.query("SELECT send_contact_request($1)", [b.id]));
  assert.equal((await h.asUser(x.id, (s) => s.query("SELECT 1 FROM public.contact_requests"))).length, 0);
  assert.equal((await h.asUser(b.id, (s) => s.query("SELECT 1 FROM public.contact_requests"))).length, 1);
});

test("RLS-027: invitations are visible only to the inviter", async () => {
  const a = await h.createUser("L27 A");
  const b = await h.createUser("L27 B");
  await h.asUser(a.id, (s) => s.query("SELECT create_invitation('l27.invitee@example.test')"));
  assert.equal((await h.asUser(b.id, (s) => s.query("SELECT 1 FROM public.invitations"))).length, 0);
  assert.equal((await h.asUser(a.id, (s) => s.query("SELECT 1 FROM public.invitations"))).length, 1);
});

test("RLS-028: an unconnected user cannot be added to a DM or group List (42501), even by postgres", async () => {
  const a = await h.createUser("L28 A");
  const b = await h.createUser("L28 B");
  const dm = await h.asAdmin((s) => s.value("INSERT INTO public.lists (name, owner_profile_id, context, kind) VALUES ('dm', $1, 'work', 'dm') RETURNING id", [a.id]));
  const r = await h.probe("admin", (s) => s.query("INSERT INTO public.list_members (list_id, profile_id, role, added_by_profile_id) VALUES ($1, $2, 'collaborator', $3)", [dm, b.id, a.id]));
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "42501");
});

test("RLS-029: the owner cannot be inserted as a member of their own List", async () => {
  const o = await h.createUser("L29 Owner");
  const list = await makeList(h, o);
  const r = await h.probe("admin", (s) => s.query("INSERT INTO public.list_members (list_id, profile_id, role) VALUES ($1, $2, 'collaborator')", [list, o.id]));
  assert.equal(r.ok, false);
});

// ---------------- A11 RPCs ----------------

test("RPC-030: add_list_member refuses an unconnected profile and a blocking profile (B-01)", async () => {
  const o = await h.createUser("R30 Owner");
  const stranger = await h.createUser("R30 Stranger");
  const blocker = await h.createUser("R30 Blocker");
  await connect(h, o, blocker);
  await h.asUser(blocker.id, (s) => s.query("SELECT block_contact($1)", [o.id]));
  const list = await makeList(h, o);
  const r1 = await h.probe({ user: o.id }, (s) => s.query("SELECT add_list_member($1, $2, 'collaborator')", [list, stranger.id]));
  assert.equal(r1.ok, false, "unconnected stranger must be refused");
  const r2 = await h.probe({ user: o.id }, (s) => s.query("SELECT add_list_member($1, $2, 'collaborator')", [list, blocker.id]));
  assert.equal(r2.ok, false, "a user who blocked the owner must be refused");
});

test("RPC-031: only the owner adds, re-roles or removes members; a member may remove themself", async () => {
  const o = await h.createUser("R31 Owner");
  const m = await h.createUser("R31 Member");
  const n = await h.createUser("R31 Other");
  await connect(h, o, n);
  const list = await makeList(h, o, [[m, "collaborator"]]);
  for (const sql of ["SELECT add_list_member($1, $2, 'collaborator')", "SELECT change_list_role($1, $2, 'view_only')"]) {
    const r = await h.probe({ user: m.id }, (s) => s.query(sql, [list, n.id]));
    assert.equal(r.ok, false);
    assert.match(r.error.message, /owner/i);
  }
  const rm = await h.probe({ user: m.id }, (s) => s.query("SELECT remove_list_member($1, $2)", [list, o.id]));
  assert.equal(rm.ok, false, "a member cannot remove the owner");
  const self = await h.asUser(m.id, (s) => s.value("SELECT remove_list_member($1, $2)", [list, m.id]));
  assert.equal(self, true);
});

test("RPC-032: add_connected_list_member requires a connection", async () => {
  const o = await h.createUser("R32 Owner");
  const x = await h.createUser("R32 X");
  const list = await makeList(h, o);
  const r = await h.probe({ user: o.id }, (s) => s.query("SELECT add_connected_list_member($1, $2)", [list, x.id]));
  assert.equal(r.ok, false);
});

test("RPC-033: create_list needs a session, and the 2-argument overload is gone", async () => {
  const r = await h.probe("anon", (s) => s.query("SELECT create_list('x', 'work', null, null)"));
  assert.equal(r.ok, false);
  assert.equal(await h.asAdmin((s) => s.value("SELECT to_regprocedure('public.create_list(text, public.context_kind)')")), null);
});

test("RPC-034: set_list_cover and set_list_description by a non-owner change nothing", async () => {
  const o = await h.createUser("R34 Owner");
  const m = await h.createUser("R34 Member");
  const list = await makeList(h, o, [[m, "collaborator"]]);
  await h.probe({ user: m.id }, (s) => s.query("SELECT set_list_description($1, 'hijacked')", [list]));
  await h.probe({ user: m.id }, (s) => s.query("SELECT set_list_cover($1, $2)", [list, `${list}/x.png`]));
  const row = await h.asAdmin((s) => s.one("SELECT description, cover_storage_path FROM public.lists WHERE id = $1", [list]));
  assert.notEqual(row.description, "hijacked");
  assert.equal(row.cover_storage_path, null);
});

test("RPC-035: list_list_roster and resolve_list_names omit Lists the caller cannot view", async () => {
  const o = await h.createUser("R35 Owner");
  const x = await h.createUser("R35 X");
  const list = await makeList(h, o, [], { name: "Secret R35" });
  const roster = await h.probe({ user: x.id }, (s) => s.query("SELECT * FROM list_list_roster($1)", [list]));
  assert.ok(!roster.ok || roster.result.length === 0);
  const names = await h.asUser(x.id, (s) => s.query("SELECT * FROM resolve_list_names($1::uuid[])", [[list]]));
  assert.equal(names.length, 0);
});

test("RPC-041: find_person_for_connect is rate limited for a single caller", async () => {
  const a = await h.createUser("R41 A");
  let refused = false;
  for (let i = 0; i < 60 && !refused; i++) {
    const r = await h.probe({ user: a.id }, (s) => s.query("SELECT * FROM find_person_for_connect($1)", [`+9198111${String(i).padStart(5, "0")}`]));
    if (!r.ok) refused = true;
  }
  assert.equal(refused, true, "60 lookups in a row should be throttled");
});

test("RPC-043: resolve_actor_identities, resolve_profile_identities and list_visible_profile_identities hide a blocked pair (B-09)", async () => {
  const o = await h.createUser("R43 Owner");
  const b = await h.createUser("R43 Blocked");
  await connect(h, o, b);
  const list = await makeList(h, o, [[b, "collaborator"]]);
  await makeThing(h, o, { listId: list });
  await h.asUser(b.id, (s) => s.query("SELECT block_contact($1)", [o.id]));
  const actors = await h.asUser(o.id, (s) => s.query("SELECT * FROM resolve_actor_identities($1::uuid[])", [[b.actorId]]));
  assert.equal(actors.length, 0, "resolve_actor_identities");
  const profiles = await h.asUser(o.id, (s) => s.query("SELECT * FROM resolve_profile_identities($1::uuid[])", [[b.id]]));
  assert.equal(profiles.length, 0, "resolve_profile_identities");
  const visible = await h.asUser(o.id, (s) => s.query("SELECT * FROM list_visible_profile_identities()"));
  assert.ok(!visible.some((r) => r.id === b.id), "list_visible_profile_identities");
});

test("RPC-044: list_team_directory exposes no phone_e164 (or is not executable) (B-09)", async () => {
  const result = await h.asAdmin((s) => s.value("SELECT pg_get_function_result('public.list_team_directory()'::regprocedure)"));
  const executable = await h.asAdmin((s) => s.value("SELECT has_function_privilege('authenticated', 'public.list_team_directory()', 'EXECUTE')"));
  assert.ok(!executable || !/phone_e164/.test(result), `executable=${executable}, returns ${result}`);
});

test("RPC-046: create_group with an unconnected member raises 42501", async () => {
  const a = await h.createUser("R46 A");
  const b = await h.createUser("R46 B");
  const r = await h.probe({ user: a.id }, (s) => s.query("SELECT create_group('G', $1::uuid[], 'work')", [[b.id]]));
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "42501");
});

test("RPC-047: only the inviter can revoke an invitation", async () => {
  const a = await h.createUser("R47 A");
  const b = await h.createUser("R47 B");
  const inv = await h.asUser(a.id, (s) => s.value("SELECT (create_invitation('r47@example.test')).id"));
  const r = await h.probe({ user: b.id }, (s) => s.value("SELECT revoke_invitation($1)", [inv]));
  assert.ok(!r.ok || r.result === false);
  assert.equal(await h.asUser(a.id, (s) => s.value("SELECT revoke_invitation($1)", [inv])), true);
});

test("RPC-049: rotate_connect_handle returns a new handle and the old one no longer resolves", async () => {
  const a = await h.createUser("R49 A");
  const b = await h.createUser("R49 B");
  const before = await h.asUser(a.id, (s) => s.value("SELECT my_connect_handle()"));
  const after = await h.asUser(a.id, (s) => s.value("SELECT rotate_connect_handle()"));
  assert.notEqual(after, before);
  const old = await h.asUser(b.id, (s) => s.query("SELECT * FROM find_person_for_connect($1)", [before]));
  assert.equal(old.filter((r) => r.profile_id === a.id).length, 0);
  const fresh = await h.asUser(b.id, (s) => s.query("SELECT * FROM find_person_for_connect($1)", [after]));
  assert.equal(fresh.filter((r) => r.profile_id === a.id).length, 1);
});

async function seedSessions(user, count) {
  const ids = [];
  for (let i = 0; i < count; i++) {
    ids.push(
      await h.asAdmin((s) =>
        s.value("INSERT INTO auth.sessions (user_id, created_at, updated_at) VALUES ($1, now() - ($2 || ' hours')::interval, now() - ($2 || ' hours')::interval) RETURNING id", [user.id, String(count - i)]),
      ),
    );
  }
  return ids; // oldest first
}

async function asUserWithSession(user, sessionId, fn) {
  return h.asUser(user.id, async (s) => {
    await s.query("SELECT set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: user.id, role: "authenticated", session_id: sessionId })]);
    return fn(s);
  });
}

test("RPC-050: list_my_sessions lists only the caller's sessions; revoking another user's session revokes nothing", async () => {
  const a = await h.createUser("R50 A");
  const b = await h.createUser("R50 B");
  const [aCurrent] = await seedSessions(a, 1);
  const [bSession] = await seedSessions(b, 1);
  const mine = await asUserWithSession(a, aCurrent, (s) => s.query("SELECT id FROM list_my_sessions()"));
  assert.deepEqual(mine.map((r) => r.id), [aCurrent]);
  const r = await h.probe({ user: a.id }, (s) => s.value("SELECT revoke_my_session($1)", [bSession]));
  assert.ok(!r.ok || r.result === false);
  assert.equal(await h.asAdmin((s) => s.value("SELECT count(*)::int FROM auth.sessions WHERE id = $1", [bSession])), 1);
});

test("RPC-051: enforce_device_limit(3) with 4 sessions removes only the oldest non-current session", async () => {
  const a = await h.createUser("R51 A");
  const ids = await seedSessions(a, 4); // ids[0] oldest
  const current = ids[0]; // even the oldest survives when it is the current one
  const removed = await asUserWithSession(a, current, (s) => s.value("SELECT enforce_device_limit(3)"));
  assert.equal(removed, 1);
  const left = (await h.asAdmin((s) => s.query("SELECT id FROM auth.sessions WHERE user_id = $1", [a.id]))).map((r) => r.id).sort();
  assert.deepEqual(left, [ids[0], ids[2], ids[3]].sort());
});

test("RPC-052: claim_external_identity refuses an unconfirmed phone (B-10)", async () => {
  const a = await h.createUser("R52 A");
  const inviter = await h.createUser("R52 Inviter");
  await h.asAdmin((s) => s.query("UPDATE auth.users SET phone = '919811100052', phone_confirmed_at = NULL WHERE id = $1", [a.id]));
  await h.asUser(inviter.id, (s) => s.query("SELECT create_external_actor('Ext R52', '+919811100052', null)"));
  const r = await h.probe({ user: a.id }, (s) => s.value("SELECT claim_external_identity('+919811100052')"));
  assert.equal(r.ok, false);
  assert.match(r.error.message, /confirm|verif/i);
});

test("RPC-053: create_external_actor is rate limited or no longer executable (B-10)", async () => {
  const a = await h.createUser("R53 A");
  const executable = await h.asAdmin((s) => s.value("SELECT has_function_privilege('authenticated', 'public.create_external_actor(text,text,text)', 'EXECUTE')"));
  if (!executable) return;
  let refused = false;
  for (let i = 0; i < 30 && !refused; i++) {
    const r = await h.probe({ user: a.id }, (s) => s.query("SELECT create_external_actor($1, $2, null)", [`Ext ${i}`, `+9198112${String(i).padStart(5, "0")}`]));
    if (!r.ok) refused = true;
  }
  assert.equal(refused, true, "30 external actors in a row should be refused");
});

test("RPC-054: promote_thing_person_to_list refuses a non-owner and a Thing outside the List", async () => {
  const o = await h.createUser("R54 Owner");
  const m = await h.createUser("R54 Member");
  const list = await makeList(h, o, [[m, "collaborator"]]);
  const other = await makeList(h, o, [], { name: "Other" });
  const thing = await makeThing(h, o, { listId: other });
  const r1 = await h.probe({ user: m.id }, (s) => s.query("SELECT promote_thing_person_to_list($1, $2)", [thing, list]));
  assert.equal(r1.ok, false);
  const r2 = await h.probe({ user: o.id }, (s) => s.query("SELECT promote_thing_person_to_list($1, $2)", [thing, list]));
  assert.equal(r2.ok, false, "the Thing is not in that List");
});

test("NAV-011: a connect link for an unknown handle and for a blocked person look the same (empty result)", async () => {
  const a = await h.createUser("V011 A");
  const b = await h.createUser("V011 B");
  const handle = await h.asUser(a.id, (s) => s.value("SELECT my_connect_handle()"));
  assert.ok(handle, "A has a connect handle");
  const look = (u, q) => h.asUser(u.id, (s) => s.query("SELECT profile_id, state FROM find_person_for_connect($1)", [q]));
  assert.equal((await look(b, handle)).length, 1, "before blocking, B finds A");
  assert.deepEqual(await look(b, "zzzzzzunknown1"), [], "unknown handle");
  await h.asUser(a.id, (s) => s.query("SELECT block_contact($1)", [b.id]));
  assert.deepEqual(await look(b, handle), [], "blocked looks like not found");
  assert.deepEqual(await look(b, `https://katalist.app/connect/${handle}`), [], "the full link behaves the same");
});
