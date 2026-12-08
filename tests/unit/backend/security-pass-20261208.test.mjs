// Security pass of 8 Dec 2026 (Part Z). Fills the gaps that the existing suites leave in four areas:
//   1. outsider and view-only member against the four private storage buckets;
//   2. phone squatting;
//   3. a manual nudge to a blocked person and to an unconnected person, through nudge_thing_v2;
//   4. the three-tap sequence (sent, queued, refused) and a next-day tap being sent again.
// Runs against the migrated in-memory PGlite harness. A finding here is fixed in the 8 Dec migration that
// defines the function or policy, never in a second 8 Dec file.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness, randomUuid } from "../../support/supabase-rls-harness.mjs";
import { connect, makeList, openWorkingCalendar } from "./_fixtures.mjs";

let h;
let owner;
let collab;
let viewer;
let outsider;
let list;
let group;

before(async () => {
  h = await createHarness();
  owner = await h.createUser("Sec Owner");
  collab = await h.createUser("Sec Collaborator");
  viewer = await h.createUser("Sec Viewer");
  outsider = await h.createUser("Sec Outsider");
  list = await makeList(h, owner, [[collab, "collaborator"], [viewer, "view_only"]], { name: "Security pass" });
  await connect(h, owner, collab);
  await connect(h, owner, viewer);
  group = await h.asUser(owner.id, (s) => s.value("SELECT (create_group('Security group', ARRAY[$1, $2]::uuid[], 'work')).id", [collab.id, viewer.id]));
  await h.asAdmin((s) => s.query("UPDATE public.list_members SET role = 'view_only' WHERE list_id = $1 AND profile_id = $2", [group, viewer.id]));
});
after(async () => {
  await h?.close();
});

// ── 1. Storage: outsider and view-only member, read and write ───────────────────────────────────────────────
const NONE = { read: false, insert: false, update: false, delete: false };

const listCover = () => `${list}/cover-${randomUuid()}.png`;
const listChat = (who) => `${list}/${who.id}/${randomUuid()}-brief.pdf`;
const hubFile = () => `${group}/${randomUuid()}-plan.pdf`;
const noteFile = (who) => `${who.id}/${randomUuid()}/${randomUuid()}-sketch.png`;

test("SECPASS-STO-001 list-covers: an outsider can neither read nor write; a view-only member reads but cannot write", async () => {
  const key = listCover();
  assert.deepEqual(await h.storage.access({ user: outsider.id }, "list-covers", key, { owner: owner.id }), NONE);
  const v = await h.storage.access({ user: viewer.id }, "list-covers", key, { owner: owner.id });
  assert.equal(v.read, true, "a view-only member should see the cover");
  assert.deepEqual({ ...v, read: false }, NONE, `a view-only member wrote to list-covers: ${JSON.stringify(v)}`);
});

test("SECPASS-STO-002 list-chat: an outsider can neither read nor write; a view-only member reads but cannot upload, replace or delete", async () => {
  const theirs = listChat(collab);
  assert.deepEqual(await h.storage.access({ user: outsider.id }, "list-chat", theirs, { owner: collab.id }), NONE);
  const readOther = await h.storage.access({ user: viewer.id }, "list-chat", theirs, { owner: collab.id });
  assert.equal(readOther.read, true, "a view-only member should read the List chat files");
  assert.deepEqual({ ...readOther, read: false }, NONE, `a view-only member wrote another person's chat file: ${JSON.stringify(readOther)}`);
  // Even under their own folder, a view-only member cannot post files.
  const own = await h.storage.access({ user: viewer.id }, "list-chat", listChat(viewer), { owner: viewer.id });
  assert.equal(own.insert, false, "a view-only member uploaded a chat file");
  // An outsider cannot plant a file under the List, not even under a folder carrying their own id.
  const planted = await h.storage.access({ user: outsider.id }, "list-chat", listChat(outsider), { owner: outsider.id });
  assert.equal(planted.insert, false, "an outsider uploaded a chat file into the List");
});

test("SECPASS-STO-003 hub-files: an outsider can neither read nor write; a view-only member reads but cannot upload, replace or delete", async () => {
  const key = hubFile();
  assert.deepEqual(await h.storage.access({ user: outsider.id }, "hub-files", key, { owner: collab.id }), NONE);
  const v = await h.storage.access({ user: viewer.id }, "hub-files", key, { owner: collab.id });
  assert.equal(v.read, true, "a view-only member should read the conversation files");
  assert.deepEqual({ ...v, read: false }, NONE, `a view-only member wrote to hub-files: ${JSON.stringify(v)}`);
});

test("SECPASS-STO-004 bucket-note-files: neither an outsider nor a view-only member can read or write another person's note files", async () => {
  const key = noteFile(owner);
  assert.deepEqual(await h.storage.access({ user: outsider.id }, "bucket-note-files", key, { owner: owner.id }), NONE);
  assert.deepEqual(await h.storage.access({ user: viewer.id }, "bucket-note-files", key, { owner: owner.id }), NONE);
  assert.deepEqual(await h.storage.access({ user: collab.id }, "bucket-note-files", key, { owner: owner.id }), NONE);
  const own = await h.storage.access({ user: owner.id }, "bucket-note-files", key);
  assert.equal(own.read && own.insert && own.delete, true, "the folder owner lost access to their own note files");
});

test("SECPASS-STO-005 a signed-out caller reads and writes none of the four private buckets", async () => {
  for (const [bucket, key] of [
    ["list-covers", listCover()],
    ["list-chat", listChat(collab)],
    ["hub-files", hubFile()],
    ["bucket-note-files", noteFile(owner)],
  ]) {
    assert.deepEqual(await h.storage.access("anon", bucket, key, { owner: owner.id }), NONE, `${bucket} is open to a signed-out caller`);
  }
});

// ── 2. Phone squatting ──────────────────────────────────────────────────────────────────────────────────────
test("SECPASS-PHONE-001 a signed-in person cannot write a phone number the sign-in did not verify, whether free or taken", async () => {
  const a = await h.createUser("Phone A", { phone: "+919822200001" });
  const b = await h.createUser("Phone B");
  for (const number of [a.phone, "+919822299999"]) {
    const r = await h.probe({ user: b.id }, (s) => s.run("UPDATE public.profiles SET phone_e164 = $1 WHERE id = $2", [number, b.id]));
    assert.equal(r.ok, false, `profile accepted an unverified phone ${number}`);
    assert.ok(["42501", "23505"].includes(r.error.code), `unexpected error code ${r.error.code}`);
  }
  const kept = await h.asAdmin((s) => s.value("SELECT phone_e164 FROM public.profiles WHERE id = $1", [a.id]));
  assert.equal(kept, a.phone, "the real owner lost the number");
});

test("SECPASS-PHONE-002 when a real owner signs up with a number a squatter had written earlier, the owner holds it and the squatter loses it", async () => {
  const number = "+919822200002";
  const squatter = await h.createUser("Phone Squatter");
  await h.asAdmin((s) => s.query("UPDATE public.profiles SET phone_e164 = $1 WHERE id = $2", [number, squatter.id]));
  const owner2 = await h.createUser("Phone Owner", { phone: number });
  const rows = await h.asAdmin((s) => s.query("SELECT id::text, phone_e164 FROM public.profiles WHERE id = ANY($1::uuid[])", [[squatter.id, owner2.id]]));
  const byId = Object.fromEntries(rows.map((r) => [r.id, r.phone_e164]));
  assert.equal(byId[owner2.id], number, "the verified owner does not hold the number");
  assert.equal(byId[squatter.id], null, "the squatter still holds the number");
  // The squatter cannot take it back.
  const r = await h.probe({ user: squatter.id }, (s) => s.run("UPDATE public.profiles SET phone_e164 = $1 WHERE id = $2", [number, squatter.id]));
  assert.equal(r.ok, false);
});

test("SECPASS-PHONE-003 a squatter's unverified number does not claim a guest invited by phone; the verified sign-in does", async () => {
  const number = "+919822200003";
  const { ext } = await h.asAdmin(async (s) => {
    const extId = await s.value("INSERT INTO public.external_identities (phone_e164, display_name) VALUES ($1, 'Invited guest') RETURNING id", [number]);
    const actorId = await s.value("INSERT INTO public.actors (kind, external_identity_id) VALUES ('external', $1) RETURNING id", [extId]);
    return { ext: extId, actor: actorId };
  });
  const squatter = await h.createUser("Phone Squatter 3");
  await h.asAdmin((s) => s.query("UPDATE public.profiles SET phone_e164 = $1 WHERE id = $2", [number, squatter.id]));
  const claimedBySquatter = await h.asAdmin((s) => s.value("SELECT claimed_profile_id FROM public.external_identities WHERE id = $1", [ext]));
  assert.equal(claimedBySquatter, null, "an unverified number claimed the guest");
  const real = await h.createUser("Phone Real 3", { phone: number });
  const claimed = await h.asAdmin((s) => s.value("SELECT claimed_profile_id FROM public.external_identities WHERE id = $1", [ext]));
  assert.equal(claimed, real.id, "the verified sign-in did not claim the guest");
});

// ── 3 and 4. Manual nudge: blocked, unconnected, the three taps and the next day ────────────────────────────
const toss = (by, title, assignee) =>
  h.asUser(by.id, (s) =>
    s.value("SELECT (public.create_thing($1, $2, NULL, 'work', NULL, NULL, NULL, false, NULL)).id", [title, assignee?.actorId ?? null]));
const tap = (user, id) => h.asUser(user.id, (s) => s.value("SELECT public.nudge_thing_v2($1, 'quiet'::public.nudge_reason, NULL)", [id]));
const tapProbe = (user, id) => h.probe({ user: user.id }, (s) => s.value("SELECT public.nudge_thing_v2($1, 'quiet'::public.nudge_reason, NULL)", [id]));
const backdate = (sql, params) =>
  h.asAdmin(async (s) => {
    await s.query("SET session_replication_role = replica");
    try { await s.query(sql, params); } finally { await s.query("SET session_replication_role = origin"); }
  });
const nudgeCount = (id) => h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.nudges WHERE thing_id = $1", [id]));
const queuedCount = (id) => h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.nudge_queue WHERE thing_id = $1", [id]));

test("SECPASS-NUDGE-001 nudge_thing_v2 refuses a holder who blocked the sender: no nudge row and no queued tap", async () => {
  const sender = await h.createUser("Nudge Sender 1");
  const blocker = await h.createUser("Nudge Blocker 1");
  await connect(h, sender, blocker);
  await openWorkingCalendar(h, blocker);
  const id = await toss(sender, "Blocked holder", blocker);
  await h.asUser(blocker.id, (s) => s.query("SELECT public.block_contact($1)", [sender.id]));
  const r = await tapProbe(sender, id);
  assert.equal(r.ok, false, "a holder who blocked the sender was nudged");
  assert.equal(await nudgeCount(id), 0);
  assert.equal(await queuedCount(id), 0);
});

test("SECPASS-NUDGE-002 nudge_thing_v2 refuses a holder the sender is not connected to: no nudge row and no queued tap", async () => {
  const sender = await h.createUser("Nudge Sender 2");
  const stranger = await h.createUser("Nudge Stranger 2");
  await connect(h, sender, stranger);
  await openWorkingCalendar(h, stranger);
  const id = await toss(sender, "Unconnected holder", stranger);
  // Remove the connection as postgres, then try.
  await h.asAdmin((s) => s.query("DELETE FROM katalist_priv.team_connections WHERE $1::uuid IN (profile_a_id, profile_b_id) AND $2::uuid IN (profile_a_id, profile_b_id)", [sender.id, stranger.id]));
  const r = await tapProbe(sender, id);
  assert.equal(r.ok, false, "a holder who is no longer connected was nudged");
  assert.equal(await nudgeCount(id), 0);
  assert.equal(await queuedCount(id), 0);
});

test("SECPASS-NUDGE-003 nudge_thing_v2 refuses a person who is neither the sender nor a viewer of the Thing", async () => {
  const sender = await h.createUser("Nudge Sender 3");
  const holder = await h.createUser("Nudge Holder 3");
  await connect(h, sender, holder);
  await openWorkingCalendar(h, holder);
  const id = await toss(sender, "Private to two", holder);
  const r = await tapProbe(outsider, id);
  assert.equal(r.ok, false, "an outsider nudged a Thing they cannot see");
  assert.equal(await nudgeCount(id), 0);
});

test("SECPASS-NUDGE-004 three taps on one day: sent, queued for the holder's next working start, then refused with the tomorrow message", async () => {
  const sender = await h.createUser("Nudge Sender 4");
  const holder = await h.createUser("Nudge Holder 4");
  await connect(h, sender, holder);
  // An all-day calendar with no quiet hours, so the first tap is sent whatever the time of day (decision T-20).
  await openWorkingCalendar(h, holder);
  const id = await toss(sender, "Three taps", holder);
  const first = await tap(sender, id);
  assert.equal(first.status, "sent");
  assert.ok(first.nudge_id);
  const second = await tap(sender, id);
  assert.equal(second.status, "queued");
  assert.equal(second.reason, "second_tap");
  const third = await tapProbe(sender, id);
  assert.equal(third.ok, false, "a third tap in one day went through");
  assert.match(third.error.message, /Coey already has a tap lined up for tomorrow\./);
  assert.equal(await nudgeCount(id), 1, "only the first tap is a nudge row");
  assert.equal(await queuedCount(id), 1, "exactly one tap is queued");
});

test("SECPASS-NUDGE-005 a tap on the next day is sent again after yesterday's nudge", async () => {
  const sender = await h.createUser("Nudge Sender 5");
  const holder = await h.createUser("Nudge Holder 5");
  await connect(h, sender, holder);
  await openWorkingCalendar(h, holder);
  const id = await toss(sender, "Next-day tap", holder);
  assert.equal((await tap(sender, id)).status, "sent");
  // Yesterday's nudge: one holder-local day earlier, far enough back to be the previous day in any time zone.
  await backdate("UPDATE public.nudges SET created_at = now() - interval '26 hours' WHERE thing_id = $1", [id]);
  const next = await tap(sender, id);
  assert.equal(next.status, "sent", "a tap on a new day should be sent, not queued");
  assert.equal(await nudgeCount(id), 2);
  assert.equal(await queuedCount(id), 0);
});
