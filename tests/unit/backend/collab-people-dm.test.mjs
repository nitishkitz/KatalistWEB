// Catalogue 03 (Team, people privacy, DMs and groups) backend-sql rows, run against the migrated PGlite harness.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness, randomUuid } from "../../support/supabase-rls-harness.mjs";
import { addMember, block, connect, createList, errorOf } from "../../support/collab-seed.mjs";

let h, asha, bala, chitra, dev, eli, farah;

before(async () => {
  h = await createHarness();
  asha = await h.createUser("Asha People", { phone: "+919000000301" });
  bala = await h.createUser("Bala People", { phone: "+919000000302" });
  chitra = await h.createUser("Chitra People", { phone: "+919000000303" });
  dev = await h.createUser("Dev People", { phone: "+919000000304" });
  eli = await h.createUser("Eli People", { phone: "+919000000305" });
  farah = await h.createUser("Farah People", { phone: "+919000000306" });
  await connect(h, asha, bala);
  await connect(h, asha, chitra);
  await connect(h, asha, eli);
  await connect(h, bala, chitra);
});
after(async () => {
  await h?.close();
});

const dmWith = (me, other, mode = "work") => h.asUser(me.id, (s) => s.value("SELECT (get_or_create_dm($1, $2::context_kind)).id", [other.id, mode]));
const post = (s, listId, body = "hi") => s.run("INSERT INTO public.list_messages (list_id, author_profile_id, body) VALUES ($1, auth.uid(), $2)", [listId, body]);

// ── DMs ─────────────────────────────────────────────────────────────────────
test("DM-001: get_or_create_dm returns the same DM for the pair and mode, from either side", async () => {
  const first = await dmWith(asha, bala);
  const again = await dmWith(asha, bala);
  const fromBala = await dmWith(bala, asha);
  assert.equal(again, first);
  assert.equal(fromBala, first);
  const home = await dmWith(asha, bala, "home");
  assert.notEqual(home, first, "each mode has its own DM");
});

test("DM-001: when two DMs exist for a pair and mode, the oldest non-archived one is returned", async () => {
  const existing = await dmWith(asha, chitra);
  const r = await h.probe({ user: chitra.id }, (s) => s.value("SELECT (get_or_create_dm($1, 'work')).id", [asha.id]), {
    seed: async (s) => {
      await s.query("UPDATE public.lists SET created_at = now() - interval '1 day' WHERE id = $1", [existing]);
      const newer = await s.value("INSERT INTO public.lists (name, owner_profile_id, context, kind) VALUES ('dup', $1, 'work', 'dm') RETURNING id", [chitra.id]);
      await s.query("INSERT INTO public.list_members (list_id, profile_id, role) VALUES ($1, $2, 'collaborator')", [newer, asha.id]);
    },
  });
  assert.equal(r.result, existing, errorOf(r));
});

test("DM-001: a DM with someone you are not connected to is refused", async () => {
  const r = await h.probe({ user: asha.id }, (s) => s.value("SELECT (get_or_create_dm($1, 'work')).id", [dev.id]));
  assert.match(errorOf(r), /connect with this person before messaging them/);
});

test("DM-003: get_or_create_dm refuses no mode (22023), oneself and an unknown id", async () => {
  const noMode = await h.probe({ user: asha.id }, (s) => s.value("SELECT (get_or_create_dm($1, NULL::context_kind)).id", [bala.id]));
  assert.match(errorOf(noMode), /a direct message needs a mode/);
  assert.equal(noMode.error.code, "22023");
  const self = await h.probe({ user: asha.id }, (s) => s.value("SELECT (get_or_create_dm($1, 'work')).id", [asha.id]));
  assert.match(errorOf(self), /a direct message needs another person/);
  const unknown = await h.probe({ user: asha.id }, (s) => s.value("SELECT (get_or_create_dm($1, 'work')).id", [randomUuid()]));
  assert.match(errorOf(unknown), /unknown person|needs another person/);
});

test("CTX-004: DMs and groups are created in the given mode; a group with no mode is refused (22023)", async () => {
  const dm = await h.probe({ user: asha.id }, (s) => s.value("SELECT (get_or_create_dm($1, 'home')).context::text", [eli.id]));
  assert.equal(dm.result, "home", errorOf(dm));
  const group = await h.probe({ user: asha.id }, (s) => s.value("SELECT (create_group('Family', ARRAY[$1]::uuid[], 'home')).context::text", [bala.id]));
  assert.equal(group.result, "home", errorOf(group));
  const noMode = await h.probe({ user: asha.id }, (s) => s.value("SELECT (create_group('Family', ARRAY[$1]::uuid[], NULL::context_kind)).id", [bala.id]));
  assert.match(errorOf(noMode), /a group needs a mode/);
  assert.equal(noMode.error.code, "22023");
});

test("DM-005: the 4-argument Hub page returns only conversations of the given mode and rejects a NULL mode", async () => {
  const work = await dmWith(asha, eli, "work");
  const home = await dmWith(asha, eli, "home");
  const page = await h.asUser(asha.id, (s) => s.query("SELECT id FROM get_hub_conversation_page(50, NULL, NULL, 'home')"));
  const ids = page.map((r) => r.id);
  assert.ok(ids.includes(home));
  assert.ok(!ids.includes(work));
  const bad = await h.probe({ user: asha.id }, (s) => s.query("SELECT * FROM get_hub_conversation_page(50, NULL, NULL, NULL::context_kind)"));
  assert.equal(bad.error?.code, "22023", errorOf(bad));
});

test("DM-015: a third person cannot be added to a two-person DM through either add RPC", async () => {
  const dm = await dmWith(asha, bala);
  for (const fn of ["add_list_member", "add_connected_list_member"]) {
    const r = await h.probe({ user: asha.id }, (s) => s.one(`SELECT * FROM ${fn}($1, $2, 'collaborator')`, [dm, chitra.id]));
    assert.equal(r.ok, false, `${fn} should keep a DM to two people`);
  }
});

// ── Blocks ──────────────────────────────────────────────────────────────────
test("DM-014: after a block neither side can post in the DM, and the history stays readable", async () => {
  const dm = await dmWith(asha, chitra);
  await h.asUser(asha.id, (s) => post(s, dm, "before the block"));
  const r = await h.probe({ user: chitra.id }, async (s) => {
    let error = null;
    try {
      await s.exec("SAVEPOINT p");
      await post(s, dm, "after the block");
    } catch (e) {
      error = e.message;
      await s.exec("ROLLBACK TO SAVEPOINT p");
    }
    const history = (await s.query("SELECT body FROM public.list_messages WHERE list_id = $1", [dm])).map((m) => m.body);
    return { error, history };
  }, { seed: (s) => s.query("INSERT INTO katalist_priv.connection_blocks (blocker_profile_id, blocked_profile_id) VALUES ($1, $2)", [asha.id, chitra.id]) });
  assert.equal(r.ok, true, errorOf(r));
  assert.match(r.result.error ?? "", /you can message this person again once you are connected/);
  assert.deepEqual(r.result.history, ["before the block"]);
  const blocker = await h.probe({ user: asha.id }, (s) => post(s, dm, "from the blocker"), {
    seed: (s) => s.query("INSERT INTO katalist_priv.connection_blocks (blocker_profile_id, blocked_profile_id) VALUES ($1, $2)", [asha.id, chitra.id]),
  });
  assert.match(errorOf(blocker), /you can message this person again once you are connected/);
});

test("DM-014: posting in a group that contains someone you blocked is refused", async () => {
  const group = await h.asUser(asha.id, (s) => s.value("SELECT (create_group('Trio', ARRAY[$1, $2]::uuid[], 'work')).id", [bala.id, chitra.id]));
  const r = await h.probe({ user: bala.id }, (s) => post(s, group, "hello trio"), {
    seed: (s) => s.query("INSERT INTO katalist_priv.connection_blocks (blocker_profile_id, blocked_profile_id) VALUES ($1, $2)", [chitra.id, bala.id]),
  });
  assert.match(errorOf(r), /this group includes someone you cannot message/);
});

test("DM-016: create_group with connected members creates the group; one unconnected member aborts it (42501)", async () => {
  const ok = await h.probe({ user: asha.id }, async (s) => {
    const g = await s.one("SELECT id, kind, name FROM create_group('  Launch  ', ARRAY[$1, $2]::uuid[], 'work')", [bala.id, chitra.id]);
    const members = await s.value("SELECT count(*)::int FROM public.list_members WHERE list_id = $1", [g.id]);
    return { kind: g.kind, name: g.name, members };
  });
  assert.deepEqual(ok.result, { kind: "group", name: "Launch", members: 2 }, errorOf(ok));
  const refused = await h.probe({ user: asha.id }, (s) => s.one("SELECT id FROM create_group('Mixed', ARRAY[$1, $2]::uuid[], 'work')", [bala.id, dev.id]));
  assert.equal(refused.error?.code, "42501", errorOf(refused));
  const left = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.lists WHERE name = 'Mixed'"));
  assert.equal(left, 0, "no half-created group remains");
});

test("DM-016: create_group without a name is refused", async () => {
  const r = await h.probe({ user: asha.id }, (s) => s.one("SELECT id FROM create_group('  ', ARRAY[$1]::uuid[], 'work')", [bala.id]));
  assert.match(errorOf(r), /a group needs a name/);
});

test("DM-012: a view-only member of a group cannot write hub_files; owners and collaborators can", async () => {
  const group = await h.asUser(asha.id, (s) => s.value("SELECT (create_group('Files', ARRAY[$1, $2]::uuid[], 'work')).id", [bala.id, chitra.id]));
  await h.asAdmin((s) => s.query("UPDATE public.list_members SET role = 'view_only' WHERE list_id = $1 AND profile_id = $2", [group, chitra.id]));
  const file = await h.asUser(bala.id, (s) => s.value("INSERT INTO public.hub_files (list_id, name, is_folder, created_by) VALUES ($1, 'Notes', true, auth.uid()) RETURNING id", [group]));
  const insert = await h.probe({ user: chitra.id }, (s) => s.run("INSERT INTO public.hub_files (list_id, name, is_folder, created_by) VALUES ($1, 'Mine', true, auth.uid())", [group]));
  assert.match(errorOf(insert), /row-level security/);
  const rename = await h.probe({ user: chitra.id }, (s) => s.run("UPDATE public.hub_files SET name = 'Renamed' WHERE id = $1", [file]));
  assert.equal(rename.result.affectedRows, 0);
  const del = await h.probe({ user: chitra.id }, (s) => s.run("DELETE FROM public.hub_files WHERE id = $1", [file]));
  assert.equal(del.result.affectedRows, 0);
  const ownerRename = await h.probe({ user: asha.id }, (s) => s.run("UPDATE public.hub_files SET name = 'Renamed' WHERE id = $1", [file]));
  assert.equal(ownerRename.result.affectedRows, 1);
  const seen = await h.asUser(chitra.id, (s) => s.query("SELECT 1 FROM public.hub_files WHERE id = $1", [file]));
  assert.equal(seen.length, 1, "view-only members can still read");
});

test("TEAM-020: block_contact disconnects, records the block, clears rings and hangs up live calls", async () => {
  const dm = await dmWith(asha, eli);
  await h.asUser(asha.id, (s) => s.query("SELECT ring_call($1, ARRAY[$2]::uuid[], 'audio')", [dm, eli.id]));
  const r = await h.probe({ user: eli.id }, async (s) => {
    await s.query("SELECT block_contact($1)", [asha.id]);
    const blocks = await s.query("SELECT * FROM list_my_blocks()");
    await s.exec("RESET ROLE");
    return {
      connected: await s.value("SELECT katalist_priv.are_connected($1, $2)", [asha.id, eli.id]),
      blocks: blocks.length,
      rings: await s.value("SELECT count(*)::int FROM public.call_rings WHERE (caller_profile_id = $1 AND recipient_profile_id = $2) OR (caller_profile_id = $2 AND recipient_profile_id = $1)", [asha.id, eli.id]),
      byes: await s.value("SELECT count(*)::int FROM public.call_signals WHERE kind = 'bye' AND list_id IS NULL AND from_profile IN ($1, $2) AND to_profile IN ($1, $2)", [asha.id, eli.id]),
    };
  });
  assert.deepEqual(r.result, { connected: false, blocks: 1, rings: 0, byes: 2 }, errorOf(r));
});

test("TEAM-020: a blocked person cannot send a request, ring or message the blocker", async () => {
  const dm = await dmWith(asha, eli);
  const seed = (s) => s.query("INSERT INTO katalist_priv.connection_blocks (blocker_profile_id, blocked_profile_id) VALUES ($1, $2)", [eli.id, asha.id]);
  const request = await h.probe({ user: asha.id }, (s) => s.one("SELECT * FROM send_contact_request($1)", [eli.id]), { seed });
  assert.match(errorOf(request), /this person cannot be added right now/);
  const ring = await h.probe({ user: asha.id }, (s) => s.value("SELECT ring_call($1, ARRAY[$2]::uuid[], 'audio')", [dm, eli.id]), { seed });
  assert.deepEqual(ring.result, [], errorOf(ring));
  const message = await h.probe({ user: asha.id }, (s) => post(s, dm, "still there?"), { seed });
  assert.equal(message.ok, false);
});

test("TEAM-020: unblock_contact removes the block from list_my_blocks", async () => {
  const r = await h.probe({ user: eli.id }, async (s) => {
    await s.query("SELECT unblock_contact($1)", [farah.id]);
    return s.query("SELECT * FROM list_my_blocks()");
  }, { seed: (s) => s.query("INSERT INTO katalist_priv.connection_blocks (blocker_profile_id, blocked_profile_id) VALUES ($1, $2)", [eli.id, farah.id]) });
  assert.equal(r.ok, true, errorOf(r));
  assert.equal(r.result.length, 0);
});

// ── Identity privacy ────────────────────────────────────────────────────────
test("TEAM-029: a person never reads another person's email or phone from profiles", async () => {
  const rows = await h.asUser(asha.id, (s) => s.query("SELECT id, email, phone_e164 FROM public.profiles WHERE id <> auth.uid()"));
  assert.equal(rows.length, 0);
  const view = await h.asUser(asha.id, (s) => s.query("SELECT * FROM public.public_identities WHERE id = $1", [bala.id]));
  assert.ok(view.every((r) => !("email" in r) && !("phone_e164" in r)));
});

test("TEAM-029: list_team_directory is not callable by a signed-in user, so connections' phone numbers are not exposed", async () => {
  const r = await h.probe({ user: asha.id }, (s) => s.query("SELECT profile_id, phone_e164 FROM list_team_directory()"));
  assert.equal(r.ok, false, "a signed-in user could still call list_team_directory()");
  assert.match(errorOf(r), /permission denied/i);
});

test("TEAM-029: identity RPCs leave out a person on the other side of a block", async () => {
  const list = await createList(h, farah, "Shared with Dev");
  await addMember(h, list, dev, "collaborator", farah.id);
  await block(h, farah, dev);
  const resolved = await h.asUser(dev.id, (s) => s.query("SELECT id FROM resolve_profile_identities(ARRAY[$1]::uuid[])", [farah.id]));
  assert.equal(resolved.length, 0, "resolve_profile_identities should exclude blocked pairs");
  const visible = await h.asUser(dev.id, (s) => s.query("SELECT profile_id FROM list_visible_identities() WHERE profile_id = $1", [farah.id]));
  assert.equal(visible.length, 0);
});
