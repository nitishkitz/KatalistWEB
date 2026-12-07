import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";

/**
 * Catalogue 04 · Hub SQL rows behind the web Hub screens:
 * create_group (20260930110000_team_hub_mode_split.sql) with the
 * connection trigger (20261013120000_explicit_connections.sql), and
 * revoke_invitation (20260918220000_hub_contacts.sql).
 */
let h;
let asha;
let bala;
let chitra;
let zed;

const connect = async (a, b) => {
  const id = await h.asUser(a.id, (s) => s.value("SELECT (public.send_contact_request($1)).id", [b.id]));
  await h.asUser(b.id, (s) => s.query("SELECT public.respond_contact_request($1, true)", [id]));
};
const members = (list) =>
  h.asAdmin((s) => s.query("SELECT profile_id::text AS profile_id, role::text AS role FROM public.list_members WHERE list_id = $1 ORDER BY profile_id", [list]));

before(async () => {
  h = await createHarness();
  asha = await h.createUser("Asha Group");
  bala = await h.createUser("Bala Group");
  chitra = await h.createUser("Chitra Group");
  zed = await h.createUser("Zed Stranger");
  await connect(asha, bala);
  await connect(asha, chitra);
});
after(async () => { await h?.close(); });

test("HUB-021: create_group skips null, self and unknown ids and adds the rest as collaborators", async () => {
  const unknown = "00000000-0000-4000-8000-000000000999";
  const group = await h.asUser(asha.id, (s) =>
    s.value("SELECT (public.create_group('Design crew', ARRAY[NULL, $1, $2, $3, $4]::uuid[], 'work')).id::text", [asha.id, unknown, bala.id, chitra.actorId]));
  const rows = await members(group);
  assert.deepEqual(rows.map((r) => r.profile_id).sort(), [bala.id, chitra.id].sort(), "only Bala and Chitra (by actor id) are members");
  assert.ok(rows.every((r) => r.role === "collaborator"));
});

test("HUB-021: a member who is not connected makes create_group fail and leaves no group behind", async () => {
  const before = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.lists WHERE owner_profile_id = $1 AND name = 'With a stranger'", [asha.id]));
  const r = await h.probe({ user: asha.id }, (s) => s.query("SELECT (public.create_group('With a stranger', $1::uuid[], 'work')).id", [[bala.id, zed.id]]));
  assert.equal(r.ok, false, "a group with an unconnected member was created");
  const afterCount = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.lists WHERE owner_profile_id = $1 AND name = 'With a stranger'", [asha.id]));
  assert.equal(afterCount, before);
});

test("HUB-021: a member who blocked the creator makes create_group fail", async () => {
  const dana = await h.createUser("Dana Blocker");
  await connect(asha, dana);
  await h.asUser(dana.id, (s) => s.query("SELECT public.block_contact($1)", [asha.id]));
  const r = await h.probe({ user: asha.id }, (s) => s.query("SELECT (public.create_group('Blocked crew', $1::uuid[], 'work')).id", [[dana.id]]));
  assert.equal(r.ok, false, "a group with a member who blocked the creator was created");
});

test("HUB-021: choosing only yourself (or nobody valid) does not create a one-person group (B-37)", async () => {
  const r = await h.probe({ user: asha.id }, (s) => s.query("SELECT (public.create_group('Just me', $1::uuid[], 'work')).id::text AS id", [[asha.id]]));
  if (r.ok) {
    const list = r.result[0].id;
    assert.fail(`create_group returned group ${list} with no other member`);
  }
});

test("HUB-042: revoke_invitation revokes only the inviter's own pending invitations", async () => {
  const mine = await h.asUser(asha.id, (s) => s.one("SELECT (i).id::text AS id, (i).status AS status FROM (SELECT public.create_invitation('new.person@example.com') AS i) x"));
  assert.equal(mine.status, "pending");
  assert.equal(await h.asUser(bala.id, (s) => s.value("SELECT public.revoke_invitation($1)", [mine.id])), false, "another user revoked Asha's invitation");
  assert.equal(await h.asAdmin((s) => s.value("SELECT status FROM public.invitations WHERE id = $1", [mine.id])), "pending");
  assert.equal(await h.asUser(asha.id, (s) => s.value("SELECT public.revoke_invitation($1)", [mine.id])), true);
  assert.equal(await h.asAdmin((s) => s.value("SELECT status FROM public.invitations WHERE id = $1", [mine.id])), "revoked");
  assert.equal(await h.asUser(asha.id, (s) => s.value("SELECT public.revoke_invitation($1)", [mine.id])), false, "a revoked invitation is not pending any more");
  const anon = await h.probe("anon", (s) => s.query("SELECT public.revoke_invitation($1)", [mine.id]));
  assert.equal(anon.ok, false);
});
