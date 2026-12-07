// Catalogue 03 (Buckets and Bucket notes) backend-sql rows, run against the migrated PGlite harness.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";
import { createBucket, createList, errorOf, seedThing } from "../../support/collab-seed.mjs";

let h, asha, bala;
let ashaBucket, balaBucket, ashaThing, balaThing, ashaNote;

before(async () => {
  h = await createHarness();
  asha = await h.createUser("Asha Buckets");
  bala = await h.createUser("Bala Buckets");
  ashaBucket = await createBucket(h, asha, "Q3 goals");
  balaBucket = await createBucket(h, bala, "Bala private");
  ashaThing = await seedThing(h, asha, { title: "Asha thing" });
  balaThing = await seedThing(h, bala, { title: "Bala thing" });
  await h.asUser(asha.id, (s) => s.query("SELECT add_to_bucket($1, $2, NULL)", [ashaBucket, ashaThing]));
  ashaNote = await h.asUser(asha.id, (s) =>
    s.value("INSERT INTO public.bucket_notes (bucket_id, author_profile_id, title, body, plain_text) VALUES ($1, auth.uid(), 'Plan', 'body', 'body') RETURNING id", [ashaBucket]),
  );
});
after(async () => {
  await h?.close();
});

// ── create / rename ─────────────────────────────────────────────────────────
test("BUCKET-007: create_bucket refuses a blank name and a call without a session", async () => {
  const blank = await h.probe({ user: asha.id }, (s) => s.value("SELECT (create_bucket('  ', 'work')).id"));
  assert.match(errorOf(blank), /a Bucket needs a name/);
  const noSession = await h.probe("admin", async (s) => {
    await s.exec("SET LOCAL ROLE authenticated");
    return s.value("SELECT (create_bucket('x', 'work')).id");
  });
  assert.match(errorOf(noSession), /not authenticated/);
});

test("BUCKET-006: a second Bucket with the same name is refused in either mode", async () => {
  for (const mode of ["work", "home"]) {
    const r = await h.probe({ user: asha.id }, (s) => s.value("SELECT (create_bucket('Q3 goals', $1::context_kind)).id", [mode]));
    assert.match(errorOf(r), /buckets_owner_profile_id_name_key|duplicate key/, mode);
  }
  const otherOwner = await h.probe({ user: bala.id }, (s) => s.value("SELECT (create_bucket('Q3 goals', 'work')).id"));
  assert.equal(otherOwner.ok, true, "another person may use the same name");
});

test("BUCKET-009: rename_bucket keeps the id, mode and references; another user's Bucket is not found", async () => {
  const r = await h.probe({ user: asha.id }, async (s) => {
    const renamed = await s.one("SELECT id, name, context::text FROM rename_bucket($1, '  Q3 targets ')", [ashaBucket]);
    const refs = await s.value("SELECT count(*)::int FROM public.bucket_items WHERE bucket_id = $1", [ashaBucket]);
    return { ...renamed, refs };
  });
  assert.deepEqual(r.result, { id: ashaBucket, name: "Q3 targets", context: "work", refs: 1 }, errorOf(r));
  const foreign = await h.probe({ user: bala.id }, (s) => s.one("SELECT * FROM rename_bucket($1, 'mine now')", [ashaBucket]));
  assert.match(errorOf(foreign), /Bucket not found/);
});

// ── add_to_bucket ───────────────────────────────────────────────────────────
test("BUCKET-020: adding the same Thing twice keeps one reference", async () => {
  const r = await h.probe({ user: asha.id }, async (s) => {
    const a = await s.value("SELECT (add_to_bucket($1, $2, NULL)).id", [ashaBucket, ashaThing]);
    const b = await s.value("SELECT (add_to_bucket($1, $2, NULL)).id", [ashaBucket, ashaThing]);
    const n = await s.value("SELECT count(*)::int FROM public.bucket_items WHERE bucket_id = $1 AND thing_id = $2", [ashaBucket, ashaThing]);
    return { same: a === b, n };
  });
  assert.deepEqual(r.result, { same: true, n: 1 }, errorOf(r));
});

test("BUCKET-020: add_to_bucket needs exactly one target, a visible Thing and the caller's own Bucket", async () => {
  const list = await createList(h, asha, "Asha list");
  const both = await h.probe({ user: asha.id }, (s) => s.one("SELECT * FROM add_to_bucket($1, $2, $3)", [ashaBucket, ashaThing, list]));
  assert.match(errorOf(both), /add exactly one Thing or one List/);
  const neither = await h.probe({ user: asha.id }, (s) => s.one("SELECT * FROM add_to_bucket($1, NULL, NULL)", [ashaBucket]));
  assert.match(errorOf(neither), /add exactly one Thing or one List/);
  const invisible = await h.probe({ user: asha.id }, (s) => s.one("SELECT * FROM add_to_bucket($1, $2, NULL)", [ashaBucket, balaThing]));
  assert.match(errorOf(invisible), /Thing not found/);
  const foreign = await h.probe({ user: bala.id }, (s) => s.one("SELECT * FROM add_to_bucket($1, $2, NULL)", [ashaBucket, balaThing]));
  assert.match(errorOf(foreign), /Bucket not found/);
});

// ── Privacy ─────────────────────────────────────────────────────────────────
test("BUCKET-026: another user sees none of my buckets, bucket_items or bucket_notes", async () => {
  const seen = await h.asUser(bala.id, async (s) => ({
    buckets: (await s.query("SELECT 1 FROM public.buckets WHERE id = $1", [ashaBucket])).length,
    items: (await s.query("SELECT 1 FROM public.bucket_items WHERE bucket_id = $1", [ashaBucket])).length,
    notes: (await s.query("SELECT 1 FROM public.bucket_notes WHERE bucket_id = $1", [ashaBucket])).length,
  }));
  assert.deepEqual(seen, { buckets: 0, items: 0, notes: 0 });
});

test("BUCKET-026: rename, delete and add on someone else's Bucket raise 'Bucket not found' and change nothing", async () => {
  for (const sql of ["SELECT * FROM rename_bucket($1, 'x')", "SELECT delete_bucket($1)", `SELECT * FROM add_to_bucket($1, '${balaThing}', NULL)`]) {
    const r = await h.probe({ user: bala.id }, (s) => s.query(sql, [ashaBucket]));
    assert.match(errorOf(r), /Bucket not found/, sql);
  }
  const direct = await h.probe({ user: bala.id }, (s) => s.run("DELETE FROM public.buckets WHERE id = $1", [ashaBucket]));
  assert.equal(direct.result.affectedRows, 0);
  const still = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.buckets WHERE id = $1", [ashaBucket]));
  assert.equal(still, 1);
});

test("BUCKET-027: a Bucket's id, owner and mode cannot change", async () => {
  const id = await h.probe("admin", (s) => s.run("UPDATE public.buckets SET id = gen_random_uuid() WHERE id = $1", [ashaBucket]));
  assert.match(errorOf(id), /buckets\.id is immutable/);
  const owner = await h.probe("admin", (s) => s.run("UPDATE public.buckets SET owner_profile_id = $2 WHERE id = $1", [ashaBucket, bala.id]));
  assert.match(errorOf(owner), /a Bucket is private and cannot be transferred/);
  const mode = await h.probe({ user: asha.id }, (s) => s.run("UPDATE public.buckets SET context = 'home' WHERE id = $1", [ashaBucket]));
  assert.match(errorOf(mode), /a Bucket's context cannot change/);
});

// ── Notes ───────────────────────────────────────────────────────────────────
test("NOTE-012: another user can neither read nor update my note", async () => {
  const read = await h.asUser(bala.id, (s) => s.query("SELECT 1 FROM public.bucket_notes WHERE id = $1", [ashaNote]));
  assert.equal(read.length, 0);
  const upd = await h.probe({ user: bala.id }, (s) => s.run("UPDATE public.bucket_notes SET body = 'hijack' WHERE id = $1", [ashaNote]));
  assert.equal(upd.result.affectedRows, 0);
  const del = await h.probe({ user: bala.id }, (s) => s.run("DELETE FROM public.bucket_notes WHERE id = $1", [ashaNote]));
  assert.equal(del.result.affectedRows, 0);
});

test("NOTE-012: a note cannot be inserted into a Bucket the caller does not own", async () => {
  const r = await h.probe({ user: bala.id }, (s) =>
    s.run("INSERT INTO public.bucket_notes (bucket_id, author_profile_id, title, body, plain_text) VALUES ($1, auth.uid(), 'x', 'x', 'x')", [ashaBucket]),
  );
  assert.match(errorOf(r), /row-level security/);
});

test("NOTE-012: the author cannot move a note into someone else's Bucket", async () => {
  const r = await h.probe({ user: asha.id }, (s) => s.run("UPDATE public.bucket_notes SET bucket_id = $2 WHERE id = $1", [ashaNote, balaBucket]));
  assert.ok(!r.ok || r.result.affectedRows === 0, "moving a note into another person's Bucket should be refused");
});
