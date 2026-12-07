import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness, randomUuid } from "../../support/supabase-rls-harness.mjs";
import { connect } from "./_fixtures.mjs";

/**
 * Catalogue 06: database rows that point at objects in `list-chat`, `hub-files` and `list-covers`.
 * Role-by-role storage.objects probes for these buckets belong to the collaboration agent
 * (tests/unit/backend/collab-*.test.mjs). This file checks only that a row in List A cannot point at
 * List B's objects (or climb out with ../), and that a List cover path is the List's own.
 */
let h;
let owner;
let collab;
let otherOwner;
let listA;
let listB;
before(async () => {
  h = await createHarness();
  owner = await h.createUser("Owner");
  collab = await h.createUser("Collab");
  otherOwner = await h.createUser("Other");
  listA = await h.asUser(owner.id, (s) => s.value("SELECT (public.create_list('A', 'work', NULL, NULL)).id"));
  listB = await h.asUser(otherOwner.id, (s) => s.value("SELECT (public.create_list('B', 'work', NULL, NULL)).id"));
  await connect(h, owner, collab); // add_list_member requires a connection (decision T-4)
  await h.asUser(owner.id, (s) => s.query("SELECT public.add_list_member($1, $2, 'collaborator')", [listA, collab.id]));
});
after(async () => { await h?.close(); });

const postWithKey = (actor, list, key) => h.probe({ user: actor.id }, (s) => s.run(
  "INSERT INTO public.list_messages (list_id, author_profile_id, body, attachment) VALUES ($1, $2, '', $3)",
  [list, actor.id, JSON.stringify({ key, name: "file.pdf", mime: "application/pdf", size: 10 })],
));

test("UPL-CHAT-018: a message attachment under the List's own <list>/<author>/ folder is accepted (control)", async () => {
  const r = await postWithKey(collab, listA, `${listA}/${collab.id}/${randomUuid()}-file.pdf`);
  assert.equal(r.ok, true, r.error?.message);
});

test("UPL-CHAT-018: a message in List A cannot carry an attachment key from List B", async () => {
  const r = await postWithKey(collab, listA, `${listB}/${otherOwner.id}/${randomUuid()}-secret.pdf`);
  assert.equal(r.ok, false, "list_messages.attachment.key is not validated, so List A members are handed List B's file");
});

test("UPL-CHAT-018: a message cannot carry another author's attachment key in the same List", async () => {
  const r = await postWithKey(collab, listA, `${listA}/${owner.id}/${randomUuid()}-owner.pdf`);
  assert.equal(r.ok, false);
});

test("UPL-CHAT-019: an attachment key that climbs out with ../ is refused", async () => {
  const r = await postWithKey(collab, listA, `${listA}/${collab.id}/../../${listB}/${otherOwner.id}/x.pdf`);
  assert.equal(r.ok, false);
});

test("UPL-CHAT-019: a list-chat object key with ../ out of the uploader's List folder is refused by storage", async () => {
  const a = await h.storage.access({ user: collab.id }, "list-chat", `${listA}/${collab.id}/../../${listB}/${otherOwner.id}/x.pdf`);
  assert.equal(a.insert, false);
});

const hubRow = (actor, list, path) => h.probe({ user: actor.id }, (s) => s.run(
  "INSERT INTO public.hub_files (list_id, is_folder, name, storage_path, mime, size, created_by) VALUES ($1, false, 'file.pdf', $2, 'application/pdf', 10, $3)",
  [list, path, actor.id],
));

test("UPL-HUB-009: a Files row under the List's own folder is accepted (control)", async () => {
  const r = await hubRow(collab, listA, `${listA}/${randomUuid()}-file.pdf`);
  assert.equal(r.ok, true, r.error?.message);
});

test("UPL-HUB-009: a Files row in List A cannot point at an object in List B or climb out with ../", async () => {
  const cross = await hubRow(collab, listA, `${listB}/${randomUuid()}-secret.pdf`);
  assert.equal(cross.ok, false, "hub_files.storage_path is not validated");
  const climb = await hubRow(collab, listA, `${listA}/../${listB}/x.pdf`);
  assert.equal(climb.ok, false, "../ in hub_files.storage_path");
});

const setCover = (actor, list, path) => h.probe({ user: actor.id }, (s) => s.one(
  "SELECT (public.set_list_cover($1, $2)).cover_storage_path AS path", [list, path],
), { seed: (s) => s.query("INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('list-covers', $1, $2)", [`${list}/own.png`, actor.id]) });

test("UPL-LCOV-009: the owner can set a cover that exists under the List's own folder (control)", async () => {
  const r = await setCover(owner, listA, `${listA}/own.png`);
  assert.equal(r.ok, true, r.error?.message);
  assert.equal(r.result.path, `${listA}/own.png`);
});

test("UPL-LCOV-009: set_list_cover refuses another List's cover and a ../ path (lists_cover_private_path CHECK)", async () => {
  const other = await setCover(owner, listA, `${listB}/theirs.png`);
  assert.equal(other.ok, false, "another List's cover path");
  const climb = await setCover(owner, listA, `${listA}/../${listB}/theirs.png`);
  assert.equal(climb.ok, false, "../ path");
});

test("UPL-LCOV-009: set_list_cover refuses a path where no cover object was uploaded", async () => {
  const missing = await setCover(owner, listA, `${listA}/never-uploaded.png`);
  assert.equal(missing.ok, false, "set_list_cover does not check storage.objects, so a List can point at nothing");
});

test("UPL-LCOV-009: create_list refuses a cover path that cannot belong to the new List", async () => {
  const r = await h.probe({ user: owner.id }, (s) => s.one(
    "SELECT (public.create_list('C', 'work', NULL, $1)).cover_storage_path AS path", [`${listB}/theirs.png`],
  ));
  assert.equal(r.ok, false, "create_list stores any cover path");
});

test("UPL-LCOV-010: a collaborator or outsider cannot set the List's cover", async () => {
  for (const actor of [collab, otherOwner]) {
    const r = await setCover(actor, listA, `${listA}/own.png`);
    assert.equal(r.ok, false, actor.name);
    assert.match(r.error.message, /List not found/);
  }
});
