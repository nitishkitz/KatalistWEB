import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";

/**
 * Catalogue 02, Thing comments and mentions: thing_comments RLS, the client_token unique index
 * (20260926120000_bridge_comment_idempotency.sql) and the mention notification trigger
 * notify_on_thing_comment_mentions (20261006150000_mention_notifications.sql).
 */
let h;
let owner;
let holder;
let member;
let viewer;
let outsider;
let listId;
let thingId;

const connect = async (a, b) => {
  const id = await h.asUser(a.id, (s) => s.value("SELECT (public.send_contact_request($1)).id", [b.id]));
  await h.asUser(b.id, (s) => s.query("SELECT public.respond_contact_request($1, true)", [id]));
};
const INSERT = "INSERT INTO public.thing_comments (thing_id, author_actor_id, body, client_token, mention_ids) VALUES ($1, $2, $3, $4::uuid, COALESCE($5::uuid[], '{}'))";
const comment = (user, { thing = thingId, author = user.actorId, body = "Hello", token = null, mentions = null } = {}) =>
  h.asUser(user.id, (s) => s.run(`${INSERT} RETURNING id`, [thing, author, body, token, mentions]));
const tryComment = (user, { thing = thingId, author = user.actorId, body = "Hello", token = null, mentions = null } = {}) =>
  h.probe({ user: user.id }, (s) => s.run(INSERT, [thing, author, body, token, mentions]));
const mentionsFor = (commentId) =>
  h.asAdmin((s) => s.query("SELECT profile_id, title FROM public.notifications WHERE kind = 'mention' AND payload->>'source_id' = $1::text", [commentId]));

before(async () => {
  h = await createHarness();
  owner = await h.createUser("Owner");
  holder = await h.createUser("Holder");
  member = await h.createUser("Member");
  viewer = await h.createUser("Viewer");
  outsider = await h.createUser("Outsider");
  await connect(owner, holder);
  await connect(owner, member);
  await connect(owner, viewer);
  listId = await h.asUser(owner.id, (s) => s.value("SELECT (public.create_list('Comments', 'work', NULL, NULL)).id"));
  await h.asUser(owner.id, async (s) => {
    await s.query("SELECT public.add_list_member($1, $2, 'collaborator')", [listId, holder.id]);
    await s.query("SELECT public.add_list_member($1, $2, 'collaborator')", [listId, member.id]);
    await s.query("SELECT public.add_list_member($1, $2, 'view_only')", [listId, viewer.id]);
  });
  thingId = await h.asUser(owner.id, (s) =>
    s.value("SELECT (public.create_thing('Discuss', $1, NULL, 'work', NULL, NULL, NULL, false, $2)).id", [holder.actorId, listId]));
});
after(async () => { await h?.close(); });

test("CMT-004: a retry with the same client_token does not duplicate the comment (23505 on the second insert)", async () => {
  const token = globalThis.crypto.randomUUID();
  await comment(holder, { body: "Once only", token });
  const retry = await tryComment(holder, { body: "Once only", token });
  assert.equal(retry.ok, false, "the retry is refused");
  assert.equal(retry.error.code, "23505");
  const n = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.thing_comments WHERE thing_id = $1 AND client_token = $2", [thingId, token]));
  assert.equal(n, 1);
});

test("CMT-004: a different author or a different token is a separate comment", async () => {
  const token = globalThis.crypto.randomUUID();
  await comment(holder, { body: "Shared token", token });
  await comment(owner, { body: "Shared token", token });
  await comment(holder, { body: "Shared token", token: globalThis.crypto.randomUUID() });
  const n = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.thing_comments WHERE thing_id = $1 AND body = 'Shared token'", [thingId]));
  assert.equal(n, 3);
});

test("CMT-015: viewers of the Thing can comment as their own actor", async () => {
  for (const user of [owner, holder, member, viewer]) {
    const r = await tryComment(user, { body: `From ${user.name}` });
    assert.equal(r.ok, true, `${user.name}: ${r.ok ? "" : r.error.message}`);
  }
});

test("CMT-015: nobody can comment as someone else, and an outsider cannot comment at all", async () => {
  const forged = await tryComment(member, { author: owner.actorId, body: "Forged" });
  assert.equal(forged.ok, false);
  assert.match(forged.error.message, /row-level security/);
  const out = await tryComment(outsider, { body: "Outside" });
  assert.equal(out.ok, false);
  assert.match(out.error.message, /row-level security/);
  const anon = await h.probe("anon", (s) => s.run(INSERT, [thingId, owner.actorId, "Anon", null, null]));
  assert.equal(anon.ok, false);
});

test("CMT-015: outsiders cannot read comments", async () => {
  await comment(owner, { body: "Private discussion" });
  assert.ok((await h.asUser(viewer.id, (s) => s.value("SELECT count(*)::int FROM public.thing_comments WHERE thing_id = $1", [thingId]))) > 0);
  assert.equal(await h.asUser(outsider.id, (s) => s.value("SELECT count(*)::int FROM public.thing_comments WHERE thing_id = $1", [thingId])), 0);
  assert.deepEqual(await h.asAnon((s) => s.query("SELECT id FROM public.thing_comments WHERE thing_id = $1", [thingId]).catch(() => [])), []);
});

test("MENT-005: one mention notification per connected recipient; the author and unconnected people are skipped", async () => {
  const { rows } = await comment(owner, {
    body: "@Holder @Member @Viewer @Outsider @me",
    mentions: [holder.actorId, member.id, viewer.actorId, outsider.actorId, owner.actorId],
  });
  const got = await mentionsFor(rows[0].id);
  assert.deepEqual(got.map((n) => n.profile_id).sort(), [holder.id, member.id, viewer.id].sort());
  assert.ok(got.every((n) => n.title === "Owner mentioned you"));
});

test("MENT-005: the same person mentioned twice (actor id and profile id) gets one notification", async () => {
  const { rows } = await comment(member, { body: "@Holder twice", mentions: [holder.actorId, holder.id] });
  const got = await mentionsFor(rows[0].id);
  assert.deepEqual(got.map((n) => n.profile_id), [holder.id]);
});

test("MENT-005: the List owner is a connected recipient even when not owner or holder of the Thing", async () => {
  const memberThing = await h.asUser(member.id, (s) =>
    s.value("SELECT (public.create_thing('Member thing', NULL, NULL, 'work', NULL, NULL, NULL, false, $1)).id", [listId]));
  const { rows } = await comment(member, { thing: memberThing, body: "@Owner", mentions: [owner.id] });
  assert.deepEqual((await mentionsFor(rows[0].id)).map((n) => n.profile_id), [owner.id]);
});

test("MENT-005: a failing notification insert never blocks the comment", async () => {
  await h.asAdmin((s) =>
    s.exec(`
      CREATE FUNCTION public.zz_test_fail_mention() RETURNS trigger LANGUAGE plpgsql AS $f$
      BEGIN
        IF NEW.kind = 'mention' THEN RAISE EXCEPTION 'forced notification failure'; END IF;
        RETURN NEW;
      END $f$;
      CREATE TRIGGER zz_test_fail_mention BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.zz_test_fail_mention();
    `));
  let result;
  try {
    result = await tryComment(owner, { body: "Still posts", mentions: [holder.actorId] });
  } finally {
    await h.asAdmin((s) => s.exec("DROP TRIGGER zz_test_fail_mention ON public.notifications; DROP FUNCTION public.zz_test_fail_mention();"));
  }
  assert.equal(result.ok, true, result.ok ? "" : result.error.message);
  assert.equal(result.result.affectedRows, 1);
});
