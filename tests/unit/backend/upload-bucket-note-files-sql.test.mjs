import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness, randomUuid } from "../../support/supabase-rls-harness.mjs";

/**
 * Catalogue 06, `bucket-note-files` (20260930140000): the `bucket_note_attachments` rows that point at
 * objects, and ../ keys. Role-by-role storage probes (owner, other user, anonymous, owner UPDATE) are in
 * tests/unit/backend/collab-storage.test.mjs (catalogue 03 STOR-007, NOTE-013) and are not repeated here.
 */
const BUCKET = "bucket-note-files";
let h;
let asha;
let bob;
let ashaNote;
let bobNote;
before(async () => {
  h = await createHarness();
  asha = await h.createUser("Asha");
  bob = await h.createUser("Bob");
  const ashaBucket = await h.asUser(asha.id, (s) => s.value("SELECT (public.create_bucket('Research', 'work')).id"));
  const bobBucket = await h.asUser(bob.id, (s) => s.value("SELECT (public.create_bucket('Bob work', 'work')).id"));
  ashaNote = await h.asUser(asha.id, (s) => s.value("INSERT INTO public.bucket_notes (bucket_id, title) VALUES ($1, 'Plan') RETURNING id", [ashaBucket]));
  bobNote = await h.asUser(bob.id, (s) => s.value("INSERT INTO public.bucket_notes (bucket_id, title) VALUES ($1, 'Bob plan') RETURNING id", [bobBucket]));
});
after(async () => { await h?.close(); });

const key = (owner, note) => `${owner}/${note}/${randomUuid()}-file.pdf`;

test("UPL-NOTE-012: a key that climbs out of the owner's folder (<own uid>/../<other uid>/…) is refused", async () => {
  const a = await h.storage.access({ user: asha.id }, BUCKET, `${asha.id}/../${bob.id}/${bobNote}/x.pdf`);
  assert.equal(a.insert, false, "the policy admits a ../ key because it only checks the first folder segment");
});

const insertRow = (actor, values) => h.probe({ user: actor.id }, (s) => s.run(
  "INSERT INTO public.bucket_note_attachments (note_id, owner_profile_id, storage_path, file_name, mime_type, byte_size) VALUES ($1, $2, $3, $4, $5, $6)",
  [values.note, values.owner, values.path, values.name ?? "file.pdf", "application/pdf", values.size ?? 10],
));

test("UPL-NOTE-013: an attachment row for the owner's own note and folder is accepted", async () => {
  const r = await insertRow(asha, { note: ashaNote, owner: asha.id, path: key(asha.id, ashaNote) });
  assert.equal(r.ok, true, r.error?.message);
});

test("UPL-NOTE-013: a row pointing at another user's folder, or attached to another user's note, is refused", async () => {
  const intoOtherFolder = await insertRow(asha, { note: ashaNote, owner: asha.id, path: key(bob.id, bobNote) });
  assert.equal(intoOtherFolder.ok, false, "storage_path under someone else's folder");
  const ontoOtherNote = await insertRow(asha, { note: bobNote, owner: asha.id, path: key(asha.id, bobNote) });
  assert.equal(ontoOtherNote.ok, false, "row on someone else's note");
  const asOtherOwner = await insertRow(asha, { note: ashaNote, owner: bob.id, path: key(bob.id, ashaNote) });
  assert.equal(asOtherOwner.ok, false, "owner_profile_id of someone else");
});

test("UPL-NOTE-013: a row whose path is in the owner's folder but under a different note id is refused", async () => {
  const r = await insertRow(asha, { note: ashaNote, owner: asha.id, path: `${asha.id}/${randomUuid()}/x.pdf` });
  assert.equal(r.ok, false, "the CHECK only compares the first segment, so a path under another note id is accepted");
});

test("UPL-NOTE-004: an attachment row for an empty (0-byte) file is refused", async () => {
  const r = await insertRow(asha, { note: ashaNote, owner: asha.id, path: key(asha.id, ashaNote), size: 0 });
  assert.equal(r.ok, false, "byte_size CHECK is >= 0, so empty files are recorded");
});
