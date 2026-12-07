import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";

/**
 * Catalogue 06, `avatars` and `profile-covers` storage policies (public read, own folder for writes).
 * Policy logic only: the in-memory database stands in for storage.objects; the Storage API's own key
 * validation is not part of this run (see UPL-ALL-008 and the manual checklist).
 */
let h;
let asha;
let bob;
before(async () => {
  h = await createHarness();
  asha = await h.createUser("Asha");
  bob = await h.createUser("Bob");
});
after(async () => { await h?.close(); });

const ALL = { read: true, insert: true, update: true, delete: true };
const READ_ONLY = { read: true, insert: false, update: false, delete: false };

for (const [code, bucket, file] of [["AVA", "avatars", "avatar.png"], ["PCOV", "profile-covers", "cover.jpg"]]) {
  const ownerId = code === "AVA" ? "UPL-AVA-013" : "UPL-PCOV-008";
  const traversalId = code === "AVA" ? "UPL-AVA-014" : "UPL-PCOV-008";

  test(`${ownerId}: the owner can read, insert, update and delete in their own ${bucket} folder`, async () => {
    assert.deepEqual(await h.storage.access({ user: asha.id }, bucket, `${asha.id}/${file}`), ALL);
  });

  test(`${ownerId}: another user can read (public) but not insert, update or delete in someone else's ${bucket} folder`, async () => {
    assert.deepEqual(await h.storage.access({ user: bob.id }, bucket, `${asha.id}/${file}`, { owner: asha.id }), READ_ONLY);
  });

  test(`${ownerId}: anonymous can read ${bucket} but never write`, async () => {
    assert.deepEqual(await h.storage.access("anon", bucket, `${asha.id}/${file}`, { owner: asha.id }), READ_ONLY);
  });

  test(`${ownerId}: nobody can write at the ${bucket} root or in a folder that is not a user id`, async () => {
    const root = await h.storage.access({ user: asha.id }, bucket, file);
    assert.equal(root.insert, false, "root insert");
    const other = await h.storage.access({ user: asha.id }, bucket, `shared/${file}`);
    assert.equal(other.insert, false, "non-user folder insert");
  });

  test(`${traversalId}: a key that climbs out of the owner's folder (<own uid>/../<other uid>/${file}) is refused`, async () => {
    const a = await h.storage.access({ user: asha.id }, bucket, `${asha.id}/../${bob.id}/${file}`);
    assert.equal(a.insert, false, "the policy admits a ../ key because it only checks the first folder segment");
  });
}
