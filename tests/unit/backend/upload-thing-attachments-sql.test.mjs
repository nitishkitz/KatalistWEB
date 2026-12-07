import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness, randomUuid } from "../../support/supabase-rls-harness.mjs";
import { connect } from "./_fixtures.mjs";

/**
 * Catalogue 06, `thing-attachments`: staging and final-path storage policies by role, and the
 * size, name and count limits `reserve_thing_attachment` enforces (20260824122123). The bucket
 * itself is not created by any migration (UPL-ALL-001); policies apply to its object rows anyway.
 */
const BUCKET = "thing-attachments";
const MiB = 1024 * 1024;

let h;
let owner;
let member;
let viewer;
let outsider;
let removed;
let listId;
let thingId;
before(async () => {
  h = await createHarness();
  owner = await h.createUser("Owner");
  member = await h.createUser("Member");
  viewer = await h.createUser("Viewer");
  outsider = await h.createUser("Outsider");
  removed = await h.createUser("Removed");
  listId = await h.asUser(owner.id, (s) => s.value("SELECT (public.create_list('Uploads', 'work', NULL, NULL)).id"));
  // add_list_member requires a connection (decision T-4): the owner connects to every person added.
  for (const person of [member, viewer, removed]) await connect(h, owner, person);
  await h.asUser(owner.id, async (s) => {
    await s.query("SELECT public.add_list_member($1, $2, 'collaborator')", [listId, member.id]);
    await s.query("SELECT public.add_list_member($1, $2, 'view_only')", [listId, viewer.id]);
    await s.query("SELECT public.add_list_member($1, $2, 'collaborator')", [listId, removed.id]);
  });
  thingId = await h.asUser(owner.id, (s) =>
    s.value("SELECT (public.create_thing('Has files', NULL, NULL, 'work', NULL, NULL, NULL, false, $1)).id", [listId]));
  await h.asUser(owner.id, (s) => s.query("SELECT public.remove_list_member($1, $2)", [listId, removed.id]));
});
after(async () => { await h?.close(); });

const finalKey = () => `things/${thingId}/${randomUuid()}/report.pdf`;

test("UPL-THING-013: a user can write, update, delete and read only their own staging folder", async () => {
  const own = await h.storage.access({ user: member.id }, BUCKET, `staging/${member.id}/${randomUuid()}/a.pdf`);
  assert.deepEqual(own, { read: true, insert: true, update: true, delete: true });
  const other = await h.storage.access({ user: member.id }, BUCKET, `staging/${owner.id}/${randomUuid()}/a.pdf`, { owner: owner.id });
  assert.deepEqual(other, { read: false, insert: false, update: false, delete: false });
});

test("UPL-THING-013: no client can write directly under things/ (only the server move puts files there)", async () => {
  for (const actor of [owner, member]) {
    const a = await h.storage.access({ user: actor.id }, BUCKET, finalKey(), { owner: owner.id });
    assert.equal(a.insert, false, `${actor.name} insert`);
    assert.equal(a.update, false, `${actor.name} update`);
    assert.equal(a.delete, false, `${actor.name} delete`);
  }
});

test("UPL-THING-013: owner, collaborator and viewer of the Thing's List can read things/<T>/; an outsider and a removed member cannot", async () => {
  const key = finalKey();
  for (const [actor, expected] of [[owner, true], [member, true], [viewer, true], [outsider, false], [removed, false]]) {
    const a = await h.storage.access({ user: actor.id }, BUCKET, key, { owner: owner.id });
    assert.equal(a.read, expected, `${actor.name} read`);
  }
});

test("UPL-THING-013: anonymous has no access to staging or final objects", async () => {
  assert.deepEqual(await h.storage.access("anon", BUCKET, finalKey(), { owner: owner.id }), { read: false, insert: false, update: false, delete: false });
  assert.deepEqual(await h.storage.access("anon", BUCKET, `staging/${owner.id}/${randomUuid()}/a.pdf`, { owner: owner.id }), { read: false, insert: false, update: false, delete: false });
});

/** Seeds a staging object with the given size (rolled back) and calls reserve as `actor`. */
async function reserve(actor, { size = 1000, name = "a.pdf", key, client = randomUuid() } = {}) {
  const stagingKey = key ?? `staging/${actor.id}/${client}/${name}`;
  return h.probe({ user: actor.id }, (s) => s.one(
    "SELECT * FROM public.reserve_thing_attachment($1, $2, $3, $4)", [thingId, client, stagingKey, name],
  ), {
    seed: (s) => s.query(
      "INSERT INTO storage.objects (bucket_id, name, owner, metadata) VALUES ($1, $2, $3, $4)",
      [BUCKET, stagingKey, actor.id, JSON.stringify({ size, mimetype: "application/pdf" })],
    ),
  });
}

test("UPL-THING-003: reserve accepts exactly 20 MiB and refuses 20 MiB + 1 byte", async () => {
  const at = await reserve(member, { size: 20 * MiB });
  assert.equal(at.ok, true, at.error?.message);
  assert.equal(Number(at.result.byte_size), 20 * MiB);
  const over = await reserve(member, { size: 20 * MiB + 1 });
  assert.equal(over.ok, false);
  assert.match(over.error.message, /attachment too large/);
});

test("UPL-THING-004: reserve refuses an empty (0-byte) staging object", async () => {
  const empty = await reserve(member, { size: 0 });
  assert.equal(empty.ok, false);
  assert.match(empty.error.message, /attachment missing/);
});

test("UPL-THING-006: reserve refuses staging keys with .., outside the caller's folder or for another client id", async () => {
  const client = randomUuid();
  const cases = [
    `staging/${member.id}/${client}/../../${owner.id}/x/a.pdf`,
    `staging/${owner.id}/${client}/a.pdf`,
    `staging/${member.id}/${randomUuid()}/a.pdf`,
    `things/${thingId}/${client}/a.pdf`,
  ];
  for (const key of cases) {
    const r = await reserve(member, { key, client });
    assert.equal(r.ok, false, key);
    assert.match(r.error.message, /invalid staging key/, key);
  }
});

test("UPL-THING-006: the final key uses a safe file name (unicode, spaces and slashes become _; at most 80 characters)", async () => {
  const name = `रिपोर्ट final ${"x".repeat(200)}.pdf`;
  const r = await reserve(member, { name: "safe.pdf" });
  assert.equal(r.ok, true, r.error?.message);
  const client = randomUuid();
  const stagingKey = `staging/${member.id}/${client}/safe.pdf`;
  const long = await h.probe({ user: member.id }, (s) => s.one(
    "SELECT * FROM public.reserve_thing_attachment($1, $2, $3, $4)", [thingId, client, stagingKey, name],
  ), { seed: (s) => s.query("INSERT INTO storage.objects (bucket_id, name, owner, metadata) VALUES ($1, $2, $3, $4)", [BUCKET, stagingKey, member.id, JSON.stringify({ size: 10 })]) });
  assert.equal(long.ok, true, long.error?.message);
  const last = long.result.storage_key.split("/").pop();
  assert.ok(last.length <= 80, `segment length ${last.length}`);
  assert.match(last, /^[A-Za-z0-9_.-]+$/, "Storage keys must stay ASCII: the client staging key is ASCII but Postgres \\w keeps non-ASCII letters");
  assert.equal(long.result.file_name, name, "the shown name stays the original");
});

test("UPL-THING-006: an outsider cannot reserve a file on a Thing they cannot see", async () => {
  const r = await reserve(outsider);
  assert.equal(r.ok, false);
  assert.match(r.error.message, /Thing not found/);
});

test("UPL-THING-007: the sixth file on one Thing is refused with attachment limit", async () => {
  const r = await h.probe({ user: member.id }, async (s) => {
    const results = [];
    for (let i = 0; i < 6; i++) {
      const client = randomUuid();
      const key = `staging/${member.id}/${client}/f${i}.pdf`;
      await s.query("RESET ROLE");
      await s.query("INSERT INTO storage.objects (bucket_id, name, owner, metadata) VALUES ($1, $2, $3, $4)", [BUCKET, key, member.id, JSON.stringify({ size: 10 })]);
      await s.query("SET LOCAL ROLE authenticated");
      try {
        await s.query("SAVEPOINT r");
        await s.one("SELECT * FROM public.reserve_thing_attachment($1, $2, $3, $4)", [thingId, client, key, `f${i}.pdf`]);
        await s.query("RELEASE SAVEPOINT r");
        results.push("ok");
      } catch (e) {
        await s.query("ROLLBACK TO SAVEPOINT r");
        results.push(e.message);
      }
    }
    return results;
  });
  assert.equal(r.ok, true, r.error?.message);
  assert.deepEqual(r.result.slice(0, 5), ["ok", "ok", "ok", "ok", "ok"]);
  assert.match(r.result[5], /attachment limit/);
});
