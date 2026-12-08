// Catalogue 03 (Lists, membership, invitations) backend-sql rows, run against the migrated PGlite harness.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";
import { addMember, connect, createList, errorOf, seedMessage, seedThing } from "../../support/collab-seed.mjs";

let h, owner, collab, viewer, outsider, stranger;
let L; // a plain List: owner + collaborator + view-only member

before(async () => {
  h = await createHarness();
  owner = await h.createUser("Olga Owner");
  collab = await h.createUser("Cyrus Collab");
  viewer = await h.createUser("Vera Viewer");
  outsider = await h.createUser("Otto Outsider");
  stranger = await h.createUser("Sana Stranger");
  await connect(h, owner, collab);
  await connect(h, owner, viewer);
  L = await createList(h, owner, "Clinic rollout");
  await addMember(h, L, collab, "collaborator", owner.id);
  await addMember(h, L, viewer, "view_only", owner.id);
});
after(async () => {
  await h?.close();
});

// ── create_list ─────────────────────────────────────────────────────────────
test("LIST-021: create_list refuses a blank name with 'a List needs a name'", async () => {
  const r = await h.probe({ user: owner.id }, (s) => s.value("SELECT (create_list('   ', 'work', NULL, NULL)).id"));
  assert.match(errorOf(r), /a List needs a name/);
});

test("LIST-021: create_list without a session raises 'not authenticated'", async () => {
  const r = await h.probe("admin", async (s) => {
    await s.exec("SET LOCAL ROLE authenticated");
    return s.value("SELECT (create_list('No session', 'work', NULL, NULL)).id");
  });
  assert.match(errorOf(r), /not authenticated/);
});

test("LIST-021: create_list with a NULL mode takes the caller's active mode", async () => {
  const r = await h.probe(
    { user: owner.id },
    (s) => s.value("SELECT (create_list('Home things', NULL, NULL, NULL)).context::text"),
    { seed: (s) => s.query("UPDATE public.profiles SET active_context = 'home' WHERE id = $1", [owner.id]) },
  );
  assert.equal(r.ok, true, errorOf(r));
  assert.equal(r.result, "home");
});

test("CTX-004: create_list in an explicit mode creates the List in that mode", async () => {
  const r = await h.probe({ user: owner.id }, (s) => s.value("SELECT (create_list('Groceries', 'home', NULL, NULL)).context::text"));
  assert.equal(r.result, "home");
});

test("LIST-022: the server enforces one shared maximum for List names (a 1,000-character name is refused)", async () => {
  const r = await h.probe({ user: owner.id }, (s) => s.value("SELECT (create_list($1, 'work', NULL, NULL)).id", ["n".repeat(1000)]));
  assert.equal(r.ok, false, "a 1,000-character List name should be refused by the server");
});

test("LIST-023: a description over 500 characters is refused by lists_description_length (23514)", async () => {
  const r = await h.probe({ user: owner.id }, (s) => s.value("SELECT (create_list('Long', 'work', $1, NULL)).id", ["d".repeat(501)]));
  assert.equal(r.ok, false);
  assert.match(errorOf(r), /lists_description_length/);
  assert.equal(r.error.code, "23514");
});

// ── Editing ─────────────────────────────────────────────────────────────────
for (const [label, who] of [["collaborator", () => collab], ["view-only member", () => viewer]]) {
  test(`LIST-030: a ${label} cannot set the description or cover (List not found) or UPDATE lists directly`, async () => {
    const desc = await h.probe({ user: who().id }, (s) => s.value("SELECT (set_list_description($1, 'hijack')).id", [L]));
    assert.match(errorOf(desc), /List not found/);
    const cover = await h.probe({ user: who().id }, (s) => s.value("SELECT (set_list_cover($1, $2)).id", [L, `${L}/x.png`]));
    assert.match(errorOf(cover), /List not found/);
    const direct = await h.probe({ user: who().id }, (s) => s.run("UPDATE public.lists SET description = 'hijack' WHERE id = $1", [L]));
    assert.equal(direct.ok, true, errorOf(direct));
    assert.equal(direct.result.affectedRows, 0, "RLS 'lists updated by owner' hides the row");
  });
}

test("LIST-031: update_list_metadata by a non-owner raises 'only the List Owner can edit it'", async () => {
  const r = await h.probe({ user: collab.id }, (s) => s.value("SELECT (update_list_metadata($1, 'Renamed')).id", [L]));
  assert.match(errorOf(r), /only the List Owner can edit it/);
});

test("LIST-031: update_list_metadata without description or cover arguments keeps both", async () => {
  const r = await h.probe(
    { user: owner.id },
    (s) => s.one("SELECT description, cover_storage_path FROM update_list_metadata($1, 'Renamed')", [L]),
    { seed: (s) => s.query("UPDATE public.lists SET description = 'Keep me', cover_storage_path = $2 WHERE id = $1", [L, `${L}/cover.png`]) },
  );
  assert.equal(r.ok, true, errorOf(r));
  assert.deepEqual(r.result, { description: "Keep me", cover_storage_path: `${L}/cover.png` });
});

test("LIST-032: the owner cannot transfer ownership, change the id or change the mode", async () => {
  const transfer = await h.probe({ user: owner.id }, (s) => s.run("UPDATE public.lists SET owner_profile_id = $2 WHERE id = $1", [L, collab.id]));
  assert.match(errorOf(transfer), /List ownership cannot be transferred|row-level security/);
  const id = await h.probe({ user: owner.id }, (s) => s.run("UPDATE public.lists SET id = gen_random_uuid() WHERE id = $1", [L]));
  assert.match(errorOf(id), /lists\.id is immutable/);
  const mode = await h.probe({ user: owner.id }, (s) => s.run("UPDATE public.lists SET context = 'home' WHERE id = $1", [L]));
  assert.match(errorOf(mode), /a List's context cannot change/);
});

test("LIST-032: the immutability trigger itself refuses an ownership transfer (as postgres)", async () => {
  const r = await h.probe("admin", (s) => s.run("UPDATE public.lists SET owner_profile_id = $2 WHERE id = $1", [L, collab.id]));
  assert.match(errorOf(r), /List ownership cannot be transferred/);
});

test("LIST-033: the owner cannot change lists.kind directly (a plain List cannot become a DM or group)", async () => {
  for (const kind of ["dm", "group"]) {
    const r = await h.probe({ user: owner.id }, (s) => s.run("UPDATE public.lists SET kind = $2 WHERE id = $1", [L, kind]));
    assert.ok(!r.ok || r.result.affectedRows === 0, `changing kind to ${kind} should be refused`);
  }
});

// ── Leaving and removal ─────────────────────────────────────────────────────
test("LIST-034: a member can leave with remove_list_member(list, self) and then no longer sees the List", async () => {
  const r = await h.probe({ user: collab.id }, async (s) => {
    const removed = await s.value("SELECT remove_list_member($1, auth.uid())", [L]);
    const visible = await s.query("SELECT id FROM public.lists WHERE id = $1", [L]);
    return { removed, visible: visible.length };
  });
  assert.equal(r.ok, true, errorOf(r));
  assert.deepEqual(r.result, { removed: true, visible: 0 });
});

test("LIST-034: the owner calling remove_list_member on themselves gets 'Owner is not a member row'", async () => {
  const r = await h.probe({ user: owner.id }, (s) => s.value("SELECT remove_list_member($1, auth.uid())", [L]));
  assert.match(errorOf(r), /Owner is not a member row/);
});

test("MEM-015: after removal the person cannot read the List, members, messages, meetings or reactions, and is notified", async () => {
  const L2 = await createList(h, owner, "Removal check");
  await addMember(h, L2, collab, "collaborator", owner.id);
  const msg2 = await seedMessage(h, L2, owner, "before removal");
  await h.asAdmin(async (s) => {
    await s.query("INSERT INTO public.list_meetings (list_id, title, starts_at, ends_at, created_by) VALUES ($1, 'Standup', now() + interval '1 hour', now() + interval '2 hours', $2)", [L2, owner.id]);
    await s.query("INSERT INTO public.list_message_reactions (message_id, profile_id, list_id, emoji) VALUES ($1, $2, $3, '👍')", [msg2, owner.id, L2]);
  });
  const removed = await h.asUser(owner.id, (s) => s.value("SELECT remove_list_member($1, $2)", [L2, collab.id]));
  assert.equal(removed, true);
  const seen = await h.asUser(collab.id, async (s) => ({
    lists: (await s.query("SELECT 1 FROM public.lists WHERE id = $1", [L2])).length,
    members: (await s.query("SELECT 1 FROM public.list_members WHERE list_id = $1", [L2])).length,
    messages: (await s.query("SELECT 1 FROM public.list_messages WHERE list_id = $1", [L2])).length,
    meetings: (await s.query("SELECT 1 FROM public.list_meetings WHERE list_id = $1", [L2])).length,
    reactions: (await s.query("SELECT 1 FROM public.list_message_reactions WHERE list_id = $1", [L2])).length,
    notified: (await s.query("SELECT 1 FROM public.notifications WHERE kind = 'list_member_removed' AND list_id = $1", [L2])).length,
  }));
  assert.deepEqual(seen, { lists: 0, members: 0, messages: 0, meetings: 0, reactions: 0, notified: 1 });
});

// ── Adding members ──────────────────────────────────────────────────────────
test("MEM-009: adding a person the owner is not connected with to a plain List is refused (connect in Team first)", async () => {
  const r = await h.probe({ user: owner.id }, (s) => s.one("SELECT * FROM add_list_member($1, $2, 'collaborator')", [L, stranger.id]));
  assert.match(errorOf(r), /connect in Team before adding this member/, "the legacy add path should apply the connection rule");
});

test("MEM-009: add_connected_list_member refuses an unconnected person and accepts a connected one", async () => {
  const refused = await h.probe({ user: owner.id }, (s) => s.one("SELECT * FROM add_connected_list_member($1, $2, 'collaborator')", [L, stranger.id]));
  assert.match(errorOf(refused), /connect in Team before adding this member/);
  const L3 = await createList(h, owner, "Connected add");
  const ok = await h.probe({ user: owner.id }, (s) => s.value("SELECT (add_connected_list_member($1, $2, 'view_only')).role::text", [L3, viewer.id]));
  assert.equal(ok.result, "view_only", errorOf(ok));
});

test("MEM-019: add, role change and removal through the newer RPCs notify the target and the other participants", async () => {
  const L4 = await createList(h, owner, "Roster notices");
  await addMember(h, L4, collab, "collaborator", owner.id);
  await h.asUser(owner.id, async (s) => {
    await s.query("SELECT add_connected_list_member($1, $2, 'collaborator')", [L4, viewer.id]);
    await s.query("SELECT change_list_role($1, $2, 'view_only')", [L4, viewer.id]);
    await s.query("SELECT remove_list_member($1, $2)", [L4, viewer.id]);
  });
  const targetKinds = await h.asUser(viewer.id, (s) => s.query("SELECT kind FROM public.notifications WHERE list_id = $1 ORDER BY created_at, kind", [L4]));
  assert.deepEqual(new Set(targetKinds.map((r) => r.kind)), new Set(["list_member_added", "list_role_changed", "list_member_removed"]));
  const otherKinds = await h.asUser(collab.id, (s) => s.query("SELECT kind FROM public.notifications WHERE list_id = $1", [L4]));
  assert.ok(otherKinds.length >= 3 && otherKinds.every((r) => r.kind === "list_roster_changed"), JSON.stringify(otherKinds));
});

// ── Roles ───────────────────────────────────────────────────────────────────
test("MEM-013: change_list_role refuses a non-owner, the owner as target and a non-member target", async () => {
  const nonOwner = await h.probe({ user: collab.id }, (s) => s.one("SELECT * FROM change_list_role($1, $2, 'view_only')", [L, viewer.id]));
  assert.match(errorOf(nonOwner), /only the List Owner can change roles/);
  const ownerTarget = await h.probe({ user: owner.id }, (s) => s.one("SELECT * FROM change_list_role($1, $2, 'view_only')", [L, owner.id]));
  assert.match(errorOf(ownerTarget), /Owner is not a member row/);
  const nonMember = await h.probe({ user: owner.id }, (s) => s.one("SELECT * FROM change_list_role($1, $2, 'view_only')", [L, outsider.id]));
  assert.match(errorOf(nonMember), /that person is not a member of this List/);
});

test("MEM-013: a NULL role gives a readable error, not a raw not-null violation", async () => {
  const r = await h.probe({ user: owner.id }, (s) => s.one("SELECT * FROM change_list_role($1, $2, NULL)", [L, viewer.id]));
  assert.equal(r.ok, false);
  assert.notEqual(r.error.code, "23502", errorOf(r));
  assert.doesNotMatch(errorOf(r), /null value in column/);
});

// ── Invitations ─────────────────────────────────────────────────────────────
const hash = (hex) => Buffer.from(hex, "hex");

test("MEM-020: the invitation server RPCs refuse a signed-in caller (server only / no EXECUTE)", async () => {
  const create = await h.probe({ user: owner.id }, (s) =>
    s.value("SELECT create_list_invitation_server($1, $2, NULL, $3, '0101', $4, 'collaborator', now() + interval '1 day')", [owner.id, L, hash("aa01"), hash("bb01")]),
  );
  assert.match(errorOf(create), /server only|permission denied/);
  const accept = await h.probe({ user: owner.id }, (s) => s.value("SELECT accept_list_invitation_server($1, $2)", [hash("bb01"), owner.id]));
  assert.match(errorOf(accept), /server only|permission denied/);
  const replace = await h.probe({ user: owner.id }, (s) =>
    s.value("SELECT replace_list_invitation_server($1, $2, gen_random_uuid(), $3, now() + interval '1 day')", [owner.id, L, hash("bb02")]),
  );
  assert.match(errorOf(replace), /server only|permission denied/);
});

test("MEM-020: only the owner can list or revoke pending invitations", async () => {
  const pending = await h.probe({ user: collab.id }, (s) => s.query("SELECT * FROM list_pending_list_invitations($1)", [L]));
  assert.match(errorOf(pending), /only the List Owner can view invitations/);
  const revoke = await h.probe({ user: collab.id }, (s) => s.value("SELECT revoke_list_invitation($1, gen_random_uuid())", [L]));
  assert.match(errorOf(revoke), /only the List Owner can revoke invitations/);
  const own = await h.probe({ user: owner.id }, (s) => s.query("SELECT * FROM list_pending_list_invitations($1)", [L]));
  assert.equal(own.ok, true, errorOf(own));
});

test("MEM-020: accepting twice is idempotent; accepting someone else's invite is refused", async () => {
  const L5 = await createList(h, owner, "Invite flow");
  await h.asService((s) =>
    s.value("SELECT create_list_invitation_server($1, $2, $3, $4, '0102', $5, 'collaborator', now() + interval '1 day')", [owner.id, L5, outsider.id, hash("aa05"), hash("cc05")]),
  );
  const wrong = await h.probe("service", (s) => s.value("SELECT accept_list_invitation_server($1, $2)", [hash("cc05"), stranger.id]));
  assert.match(errorOf(wrong), /invite belongs to another person/);
  const first = await h.asService((s) => s.value("SELECT accept_list_invitation_server($1, $2)", [hash("cc05"), outsider.id]));
  const second = await h.asService((s) => s.value("SELECT accept_list_invitation_server($1, $2)", [hash("cc05"), outsider.id]));
  assert.equal(first, L5);
  assert.equal(second, L5);
  const rows = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.list_members WHERE list_id = $1 AND profile_id = $2", [L5, outsider.id]));
  assert.equal(rows, 1);
});

// ── Roster ──────────────────────────────────────────────────────────────────
test("MEM-021: list_list_roster refuses a non-viewer and lists the owner first for a viewer", async () => {
  const refused = await h.probe({ user: outsider.id }, (s) => s.query("SELECT * FROM list_list_roster($1)", [L]));
  assert.match(errorOf(refused), /List not found/);
  const roster = await h.asUser(viewer.id, (s) => s.query("SELECT profile_id, role, is_owner FROM list_list_roster($1)", [L]));
  assert.equal(roster[0].profile_id, owner.id);
  assert.equal(roster[0].is_owner, true);
  assert.equal(roster[0].role, "owner");
  assert.ok(roster.some((r) => r.profile_id === viewer.id && r.role === "view_only"));
});

// ── Promote a Thing person ──────────────────────────────────────────────────
test("MEM-025: promote_thing_person_to_list refuses a non-owner, a Thing from another List, and the List owner", async () => {
  const other = await createList(h, owner, "Other List");
  const thingHere = await seedThing(h, owner, { listId: L, assignee: stranger });
  const thingElsewhere = await seedThing(h, owner, { listId: other, assignee: stranger });
  const thingOwnerHeld = await seedThing(h, owner, { listId: L });
  const nonOwner = await h.probe({ user: collab.id }, (s) => s.one("SELECT * FROM promote_thing_person_to_list($1, $2, 'collaborator')", [thingHere, L]));
  assert.match(errorOf(nonOwner), /only the List Owner can promote/);
  const elsewhere = await h.probe({ user: owner.id }, (s) => s.one("SELECT * FROM promote_thing_person_to_list($1, $2, 'collaborator')", [thingElsewhere, L]));
  assert.match(errorOf(elsewhere), /that Thing does not belong to this List/);
  const self = await h.probe({ user: owner.id }, (s) => s.one("SELECT * FROM promote_thing_person_to_list($1, $2, 'collaborator')", [thingOwnerHeld, L]));
  assert.match(errorOf(self), /this person already owns the List/);
});

// ── Covers and archived Lists ───────────────────────────────────────────────
test("STOR-003: set_list_cover refuses a path outside '<listId>/' or with other characters (lists_cover_private_path)", async () => {
  for (const bad of [`${randomOther()}/c.png`, `${L}/a b.png`, `${L}/../x.png`, `${L}/sub/c.png`]) {
    const r = await h.probe({ user: owner.id }, (s) => s.value("SELECT (set_list_cover($1, $2)).id", [L, bad]));
    // T-30: every bad path is refused; one outside the List is refused before the CHECK runs, without naming the other List.
    assert.notEqual(errorOf(r) ?? "", "", bad);
  }
  // B1.1(h): the cover must be uploaded before it is set.
  await h.asAdmin((s) => s.query("INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('list-covers', $1, $2)", [`${L}/cover-1.png`, owner.id]));
  const good = await h.probe({ user: owner.id }, (s) => s.value("SELECT (set_list_cover($1, $2)).cover_storage_path", [L, `${L}/cover-1.png`]));
  assert.equal(good.result, `${L}/cover-1.png`, errorOf(good));
});
function randomOther() {
  return "00000000-0000-4000-8000-000000000000";
}

const archive = (s) => s.query("UPDATE public.lists SET archived_at = now() WHERE id = $1", [L]);

test("STOR-009: an archived List refuses new messages", async () => {
  const r = await h.probe({ user: collab.id }, (s) => s.run("INSERT INTO public.list_messages (list_id, author_profile_id, body) VALUES ($1, auth.uid(), 'after archive')", [L]), { seed: archive });
  assert.equal(r.ok, false, "posting into an archived List should be refused");
});

test("STOR-009: an archived List refuses new reactions", async () => {
  const msg = await seedMessage(h, L, owner, "pre-archive");
  const r = await h.probe({ user: collab.id }, (s) => s.run("INSERT INTO public.list_message_reactions (message_id, profile_id, list_id, emoji) VALUES ($1, auth.uid(), $2, '🎉')", [msg, L]), { seed: archive });
  assert.equal(r.ok, false, "reacting in an archived List should be refused");
});

test("STOR-009: an archived List refuses new meetings", async () => {
  const r = await h.probe({ user: owner.id }, (s) => s.one("SELECT * FROM create_list_meeting($1, 'After archive', now() + interval '1 hour', now() + interval '2 hours')", [L]), { seed: archive });
  assert.equal(r.ok, false, "scheduling in an archived List should be refused");
});

test("STOR-009: an archived List refuses new members", async () => {
  const r = await h.probe({ user: owner.id }, (s) => s.one("SELECT * FROM add_connected_list_member($1, $2, 'collaborator')", [L, collab.id]), {
    seed: async (s) => {
      await archive(s);
      await s.query("DELETE FROM public.list_members WHERE list_id = $1 AND profile_id = $2", [L, collab.id]);
    },
  });
  assert.equal(r.ok, false, "adding members to an archived List should be refused");
});

test("STOR-009: an archived List refuses new rings", async () => {
  const r = await h.probe({ user: owner.id }, (s) => s.value("SELECT ring_call($1, ARRAY[$2]::uuid[], 'audio')", [L, collab.id]), { seed: archive });
  assert.ok(!r.ok || (Array.isArray(r.result) && r.result.length === 0), `ringing into an archived List should be refused, got ${JSON.stringify(r.result)}`);
});
