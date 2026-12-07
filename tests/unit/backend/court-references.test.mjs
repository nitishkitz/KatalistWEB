import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";

/**
 * Catalogue 02, Thing references: add_thing_references / get_thing_references
 * (20261009160000_thing_references.sql) and the comment and List message reference trigger
 * katalist_priv.validate_thing_reference_ids (20261009170000_thing_references_messages_comments.sql).
 */
let h;
let owner;
let member;
let outsider;
let listId;
let pool;
let hidden;

const toss = (by, title, list = null) =>
  h.asUser(by.id, (s) => s.value("SELECT (public.create_thing($1, NULL, NULL, 'work', NULL, NULL, NULL, false, $2)).id", [title, list]));
const call = (user, sql, params = []) => h.asUser(user.id, (s) => s.query(sql, params));
const refused = async (user, sql, params, pattern) => {
  const r = await h.probe(user === "anon" ? "anon" : { user: user.id }, (s) => s.query(sql, params));
  assert.equal(r.ok, false, `expected a refusal matching ${pattern}, but the call succeeded`);
  assert.match(r.error.message, pattern);
};
const refCount = (id) => h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.thing_references WHERE thing_id = $1", [id]));

before(async () => {
  h = await createHarness();
  owner = await h.createUser("Owner");
  member = await h.createUser("Member");
  outsider = await h.createUser("Outsider");
  const reqId = await h.asUser(owner.id, (s) => s.value("SELECT (public.send_contact_request($1)).id", [member.id]));
  await h.asUser(member.id, (s) => s.query("SELECT public.respond_contact_request($1, true)", [reqId]));
  listId = await h.asUser(owner.id, (s) => s.value("SELECT (public.create_list('References', 'work', NULL, NULL)).id"));
  await h.asUser(owner.id, (s) => s.query("SELECT public.add_list_member($1, $2, 'collaborator')", [listId, member.id]));
  pool = [];
  for (let i = 0; i < 24; i += 1) pool.push(await toss(owner, `Source ${i}`));
  hidden = await toss(outsider, "Outsider private");
});
after(async () => { await h?.close(); });

test("REF-005: add_thing_references needs the caller to see the Thing", async () => {
  await refused(outsider, "SELECT public.add_thing_references($1, $2::uuid[])", [pool[0], [pool[1]]], /Thing not found/);
  await refused("anon", "SELECT public.add_thing_references($1, $2::uuid[])", [pool[0], [pool[1]]], /permission denied|not authenticated/);
});

test("REF-005: add_thing_references needs the caller to see every source", async () => {
  const target = await toss(owner, "Ref target invisible source");
  await refused(owner, "SELECT public.add_thing_references($1, $2::uuid[])", [target, [pool[1], hidden]], /Referenced Thing not found/);
  await refused(owner, "SELECT public.add_thing_references($1, ARRAY[gen_random_uuid()])", [target], /Referenced Thing not found/);
  assert.equal(await refCount(target), 0);
});

test("REF-005: self references and duplicates are dropped", async () => {
  const target = await toss(owner, "Ref target dedupe");
  const added = await h.asUser(owner.id, (s) => s.value("SELECT public.add_thing_references($1, $2::uuid[])", [target, [target, pool[2], pool[2], pool[3]]]));
  assert.equal(added, 2);
  const again = await h.asUser(owner.id, (s) => s.value("SELECT public.add_thing_references($1, $2::uuid[])", [target, [pool[3]]]));
  assert.equal(again, 0, "an existing reference is not added twice");
  const refs = await h.asUser(owner.id, (s) => s.query("SELECT source_thing_id FROM public.get_thing_references($1)", [target]));
  assert.deepEqual(refs.map((r) => r.source_thing_id).sort(), [pool[2], pool[3]].sort());
});

test("REF-005: more than 10 distinct references in one call is refused", async () => {
  const target = await toss(owner, "Ref target eleven");
  await refused(owner, "SELECT public.add_thing_references($1, $2::uuid[])", [target, pool.slice(0, 11)], /too many references/);
  const ten = await h.asUser(owner.id, (s) => s.value("SELECT public.add_thing_references($1, $2::uuid[])", [target, pool.slice(0, 10)]));
  assert.equal(ten, 10);
});

test("REF-006: repeated calls cannot take a Thing past 10 references", async () => {
  const target = await toss(owner, "Ref target cumulative");
  await call(owner, "SELECT public.add_thing_references($1, $2::uuid[])", [target, pool.slice(0, 6)]);
  const second = await h.as({ user: owner.id }, async (s) => {
    try {
      await s.query("SELECT public.add_thing_references($1, $2::uuid[])", [target, pool.slice(6, 12)]);
      return "accepted";
    } catch (error) {
      return error.message;
    }
  });
  const total = await refCount(target);
  assert.ok(total <= 10, `the Thing ends with ${total} references (second call: ${second})`);
});

test("REF-007: get_thing_references returns ids and positions only, and only to someone who can see the Thing", async () => {
  const target = await toss(owner, "Ref target read", listId);
  await call(owner, "SELECT public.add_thing_references($1, $2::uuid[])", [target, [pool[4], pool[5]]]);
  const rows = await h.asUser(member.id, (s) => s.query("SELECT * FROM public.get_thing_references($1)", [target]));
  assert.deepEqual(rows.map((r) => Object.keys(r).sort()), [["position", "source_thing_id"], ["position", "source_thing_id"]]);
  assert.deepEqual(rows.map((r) => [r.source_thing_id, r.position]), [[pool[4], 0], [pool[5], 1]]);
  assert.deepEqual(await h.asUser(outsider.id, (s) => s.query("SELECT * FROM public.get_thing_references($1)", [target])), []);
  assert.equal(await h.asUser(outsider.id, (s) => s.value("SELECT count(*)::int FROM public.thing_references WHERE thing_id = $1", [target])), 0);
});

test("REF-007: a source the reader cannot see comes back as an id with no readable Thing (renders unavailable)", async () => {
  const target = await toss(owner, "Ref target mixed", listId);
  // pool[6] is the owner's private Thing (no List): the List member can see the target but not that source.
  await call(owner, "SELECT public.add_thing_references($1, $2::uuid[])", [target, [pool[6]]]);
  const ids = await h.asUser(member.id, (s) => s.query("SELECT source_thing_id FROM public.get_thing_references($1)", [target]));
  assert.deepEqual(ids.map((r) => r.source_thing_id), [pool[6]]);
  const readable = await h.asUser(member.id, (s) => s.value("SELECT count(*)::int FROM public.things WHERE id = $1", [pool[6]]));
  assert.equal(readable, 0, "the source title and state do not leak");
});

test("REF-010: the comment reference trigger refuses too many, duplicate or invisible references", async () => {
  const target = await toss(owner, "Comment refs");
  const insert = "INSERT INTO public.thing_comments (thing_id, author_actor_id, body, thing_reference_ids) VALUES ($1, $2, 'refs', $3::uuid[])";
  await refused(owner, insert, [target, owner.actorId, pool.slice(0, 11)], /too many references/);
  await refused(owner, insert, [target, owner.actorId, [pool[1], pool[1]]], /duplicate references/);
  await refused(owner, insert, [target, owner.actorId, [pool[1], hidden]], /Referenced Thing not found/);
  const ok = await h.asUser(owner.id, (s) => s.run(insert, [target, owner.actorId, [pool[1], pool[2]]]));
  assert.equal(ok.affectedRows, 1);
});

test("REF-010: the List message reference trigger refuses too many, duplicate or invisible references", async () => {
  const insert = "INSERT INTO public.list_messages (list_id, author_profile_id, body, thing_reference_ids) VALUES ($1, $2, 'refs', $3::uuid[])";
  await refused(owner, insert, [listId, owner.id, pool.slice(0, 11)], /too many references/);
  await refused(owner, insert, [listId, owner.id, [pool[1], pool[1]]], /duplicate references/);
  await refused(owner, insert, [listId, owner.id, [pool[1], hidden]], /Referenced Thing not found/);
  const ok = await h.asUser(owner.id, (s) => s.run(insert, [listId, owner.id, [pool[1]]]));
  assert.equal(ok.affectedRows, 1);
});
