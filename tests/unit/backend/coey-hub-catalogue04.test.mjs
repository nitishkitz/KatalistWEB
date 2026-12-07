import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";

/**
 * Catalogue 04 · Hub SQL rows: get_hub_unread_counts (20260924190000),
 * hub_files row rules (20260918210000) and chat notifications
 * (20261006150000_mention_notifications.sql). Storage policies for hub-files
 * and list-chat are covered by collab-storage.test.mjs (STOR-004, STOR-006).
 */
let h;
let asha;
let bala;
let chitra;
let outsider;
let group;
let dm;

const connect = async (a, b) => {
  const id = await h.asUser(a.id, (s) => s.value("SELECT (public.send_contact_request($1)).id", [b.id]));
  await h.asUser(b.id, (s) => s.query("SELECT public.respond_contact_request($1, true)", [id]));
};
const post = (user, list, body, mentions = []) =>
  h.asUser(user.id, (s) => s.value("INSERT INTO public.list_messages (list_id, author_profile_id, body, mentioned_profile_ids) VALUES ($1, auth.uid(), $2, $3::uuid[]) RETURNING id::text", [list, body, mentions]));
const counts = (user, ids, reads) =>
  h.asUser(user.id, (s) => s.query("SELECT list_id::text, unread_count, mention_count FROM public.get_hub_unread_counts($1::uuid[], $2::timestamptz[])", [ids, reads]));

before(async () => {
  h = await createHarness();
  asha = await h.createUser("Asha Hub");
  bala = await h.createUser("Bala Hub");
  chitra = await h.createUser("Chitra Hub");
  outsider = await h.createUser("Outsider Hub");
  await connect(asha, bala);
  await connect(asha, chitra);
  group = await h.asUser(asha.id, (s) => s.value("SELECT (public.create_group('Design crew', $1::uuid[], 'work')).id", [[bala.id, chitra.id]]));
  dm = await h.asUser(asha.id, (s) => s.value("SELECT (public.get_or_create_dm($1, 'work')).id", [bala.id]));
});
after(async () => { await h?.close(); });

test("HUB-007: unread counts exclude the caller's own messages and messages before last_read; mentions count only the caller", async () => {
  await post(asha, group, "first from Asha");
  await post(bala, group, "hello team");
  await post(chitra, group, "ping @Bala", [bala.id]);
  const all = await counts(bala, [group], [null]);
  assert.deepEqual(all, [{ list_id: group, unread_count: 2, mention_count: 1 }]);
  const later = await counts(bala, [group], [new Date(Date.now() + 60_000).toISOString()]);
  assert.equal(later[0].unread_count, 0);
  const forAsha = await counts(asha, [group], [null]);
  assert.equal(forAsha[0].unread_count, 2);
  assert.equal(forAsha[0].mention_count, 0);
});

test("HUB-007: deleted messages do not count, and an outsider gets no row for a conversation they cannot see", async () => {
  const id = await post(chitra, dm === group ? group : group, "to be deleted");
  await h.asAdmin((s) => s.query("UPDATE public.list_messages SET deleted_at = now() WHERE id = $1", [id]));
  const after = await counts(bala, [group], [null]);
  assert.equal(after[0].unread_count, 2);
  assert.deepEqual(await counts(outsider, [group], [null]), []);
});

test("HUB-007: invalid inputs (no ids, over 100 ids, unequal arrays, a null id) raise 22023", async () => {
  const bad = [
    [[], []],
    [Array.from({ length: 101 }, () => group), Array.from({ length: 101 }, () => null)],
    [[group, dm], [null]],
    [[group, null], [null, null]],
  ];
  for (const [ids, reads] of bad) {
    const r = await h.probe({ user: bala.id }, (s) => s.query("SELECT * FROM public.get_hub_unread_counts($1::uuid[], $2::timestamptz[])", [ids, reads]));
    assert.equal(r.ok, false, `accepted ${ids.length} ids / ${reads.length} reads`);
    assert.match(r.error.message, /invalid Hub unread-count inputs/);
  }
});

test("HUB-030: hub_files rows are visible only to people who can view the conversation; folders cannot carry a storage path; names cannot be blank", async () => {
  const folder = await h.asUser(asha.id, (s) => s.value("INSERT INTO public.hub_files (list_id, name, is_folder, created_by) VALUES ($1, 'Specs', true, auth.uid()) RETURNING id::text", [group]));
  assert.equal(await h.asUser(bala.id, (s) => s.value("SELECT count(*)::int FROM public.hub_files WHERE id = $1", [folder])), 1);
  assert.equal(await h.asUser(outsider.id, (s) => s.value("SELECT count(*)::int FROM public.hub_files WHERE id = $1", [folder])), 0);
  const outsiderInsert = await h.probe({ user: outsider.id }, (s) => s.run("INSERT INTO public.hub_files (list_id, name, is_folder, created_by) VALUES ($1, 'X', true, auth.uid())", [group]));
  assert.equal(outsiderInsert.ok, false);
  const pathOnFolder = await h.probe({ user: asha.id }, (s) => s.run("INSERT INTO public.hub_files (list_id, name, is_folder, storage_path, created_by) VALUES ($1, 'Bad', true, 'x/y', auth.uid())", [group]));
  assert.equal(pathOnFolder.ok, false);
  assert.match(pathOnFolder.error.message, /hub_files_folder_no_path/);
  const blank = await h.probe({ user: asha.id }, (s) => s.run("INSERT INTO public.hub_files (list_id, name, is_folder, created_by) VALUES ($1, '   ', true, auth.uid())", [group]));
  assert.equal(blank.ok, false);
  assert.match(blank.error.message, /hub_files_name_not_blank/);
});

test("FEED-032: a chat message notifies the other members (not the author), and a mentioned member gets a mention instead", async () => {
  const fresh = await h.asUser(asha.id, (s) => s.value("SELECT (public.create_group('Ops room', $1::uuid[], 'work')).id", [[bala.id, chitra.id]]));
  await post(asha, fresh, "standup in 5 @Chitra", [chitra.id]);
  const rows = await h.asAdmin((s) => s.query("SELECT profile_id::text AS p, kind, title FROM public.notifications WHERE list_id = $1 ORDER BY kind", [fresh]));
  assert.ok(!rows.some((r) => r.p === asha.id), "the author was notified");
  assert.equal(rows.find((r) => r.p === bala.id)?.kind, "list_message");
  assert.equal(rows.find((r) => r.p === bala.id)?.title, "New message in Ops room");
  assert.equal(rows.filter((r) => r.p === chitra.id).map((r) => r.kind).join(","), "mention");
});

test("FEED-032: a system message (for example 'started a call') creates no chat notification", async () => {
  const fresh = await h.asUser(asha.id, (s) => s.value("SELECT (public.create_group('Call room', $1::uuid[], 'work')).id", [[bala.id]]));
  const inserted = await h.probe("admin", (s) => s.query("INSERT INTO public.list_messages (list_id, author_profile_id, body, kind) VALUES ($1, $2, 'started a call', 'system')", [fresh, asha.id]));
  assert.equal(inserted.ok, true, inserted.error?.message);
  await h.asAdmin((s) => s.query("INSERT INTO public.list_messages (list_id, author_profile_id, body, kind) VALUES ($1, $2, 'started a call', 'system')", [fresh, asha.id]));
  const n = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.notifications WHERE list_id = $1 AND profile_id = $2", [fresh, bala.id]));
  assert.equal(n, 0, "a system message created a notification");
});

test("FEED-032: a DM notification is not titled with the recipient's own name", async () => {
  await post(asha, dm, "are you free?");
  const title = await h.asAdmin((s) => s.value("SELECT title FROM public.notifications WHERE list_id = $1 AND profile_id = $2 ORDER BY created_at DESC LIMIT 1", [dm, bala.id]));
  assert.ok(title, "no DM notification was created");
  assert.doesNotMatch(title, /Bala Hub/, `the DM notification reads "${title}"`);
});

const page = (user, limit, cursorAt, cursorId, context) =>
  h.asUser(user.id, (s) => s.query(
    "SELECT id::text, kind, last_body, sort_at FROM public.get_hub_conversation_page($1, $2::timestamptz, $3::uuid, $4::public.context_kind)",
    [limit, cursorAt, cursorId, context],
  ));

test("HUB-005: the mode page returns only live dm and group rows for that mode, latest message cut to 240 characters, newest first, as limit+1 rows", async () => {
  const dana = await h.createUser("Dana Page");
  const eshan = await h.createUser("Eshan Page");
  await connect(dana, eshan);
  const workGroup = await h.asUser(dana.id, (s) => s.value("SELECT (public.create_group('Work crew', $1::uuid[], 'work')).id::text", [[eshan.id]]));
  const workDm = await h.asUser(dana.id, (s) => s.value("SELECT (public.get_or_create_dm($1, 'work')).id::text", [eshan.id]));
  const homeGroup = await h.asUser(dana.id, (s) => s.value("SELECT (public.create_group('Home crew', $1::uuid[], 'home')).id::text", [[eshan.id]]));
  const archived = await h.asUser(dana.id, (s) => s.value("SELECT (public.create_group('Old crew', $1::uuid[], 'work')).id::text", [[eshan.id]]));
  const longId = await post(eshan, workGroup, "L".repeat(1000));
  const dmId = await post(dana, workDm, "latest in the DM");
  const deletedId = await post(dana, workDm, "deleted later");
  await h.asAdmin((s) => s.exec(`
    SET session_replication_role = replica;
    UPDATE public.list_messages SET created_at = '2026-12-01T09:00:00Z' WHERE id = '${longId}';
    UPDATE public.list_messages SET created_at = '2026-12-01T10:00:00Z' WHERE id = '${dmId}';
    UPDATE public.list_messages SET created_at = '2026-12-01T11:00:00Z', deleted_at = '2026-12-01T11:05:00Z' WHERE id = '${deletedId}';
    UPDATE public.lists SET archived_at = '2026-12-01T08:00:00Z' WHERE id = '${archived}';
    SET session_replication_role = origin;
  `));
  const rows = await page(eshan, 100, null, null, "work");
  const ids = rows.map((r) => r.id);
  assert.deepEqual(ids.filter((id) => [workGroup, workDm].includes(id)), [workDm, workGroup], "newest first, by the latest live message");
  assert.equal(ids.includes(homeGroup), false, "the other mode is excluded");
  assert.equal(ids.includes(archived), false, "archived conversations are excluded");
  assert.equal(rows.find((r) => r.id === workDm).last_body, "latest in the DM", "a deleted message is never the latest");
  assert.equal(rows.find((r) => r.id === workGroup).last_body.length, 240);
  const home = await page(eshan, 100, null, null, "home");
  assert.deepEqual(home.map((r) => r.id), [homeGroup]);
  const one = await page(eshan, 1, null, null, "work");
  assert.equal(one.length, 2, "limit+1 rows signal another page");
  const next = await page(eshan, 100, one[0].sort_at, one[0].id, "work");
  assert.equal(next.some((r) => r.id === one[0].id), false, "the cursor row is not repeated");
});

test("HUB-005: a limit outside 1–100, half a cursor or no mode raises 22023, and RLS hides other people's conversations", async () => {
  for (const args of [[0, null, null, "work"], [101, null, null, "work"], [10, "2026-12-01T00:00:00Z", null, "work"], [10, null, null, null]]) {
    const r = await h.probe({ user: bala.id }, (s) => s.query("SELECT * FROM public.get_hub_conversation_page($1, $2::timestamptz, $3::uuid, $4::public.context_kind)", args));
    assert.equal(r.ok, false, `accepted ${JSON.stringify(args)}`);
    assert.equal(r.error.code, "22023");
  }
  const seen = (await page(outsider, 100, null, null, "work")).map((r) => r.id);
  assert.equal(seen.includes(group), false);
  assert.equal(seen.includes(dm), false);
});

test("HUB-018: get_or_create_dm needs a signed-in caller, a mode and another person; anon cannot call it", async () => {
  const anon = await h.probe("anon", (s) => s.query("SELECT (public.get_or_create_dm($1, 'work')).id", [bala.id]));
  assert.equal(anon.ok, false);
  const noMode = await h.probe({ user: asha.id }, (s) => s.query("SELECT (public.get_or_create_dm($1, NULL)).id", [bala.id]));
  assert.equal(noMode.ok, false);
  assert.match(noMode.error.message, /needs a mode/);
  const self = await h.probe({ user: asha.id }, (s) => s.query("SELECT (public.get_or_create_dm($1, 'work')).id", [asha.id]));
  assert.equal(self.ok, false);
  assert.match(self.error.message, /needs another person/);
});

test("HUB-018: the existing DM for the mode is returned in either direction; another mode or an archived DM gets a new one named after the other person", async () => {
  const again = await h.asUser(asha.id, (s) => s.value("SELECT (public.get_or_create_dm($1, 'work')).id::text", [bala.id]));
  assert.equal(again, dm);
  const reverse = await h.asUser(bala.id, (s) => s.value("SELECT (public.get_or_create_dm($1, 'work')).id::text", [asha.id]));
  assert.equal(reverse, dm, "the other person gets the same DM");
  const home = await h.asUser(asha.id, (s) => s.one("SELECT (d).id::text AS id, (d).name AS name, (d).kind AS kind FROM (SELECT public.get_or_create_dm($1, 'home') AS d) x", [bala.id]));
  assert.notEqual(home.id, dm);
  assert.equal(home.kind, "dm");
  assert.equal(home.name, "Bala Hub");
  await h.asAdmin((s) => s.query("UPDATE public.lists SET archived_at = now() WHERE id = $1", [home.id]));
  const fresh = await h.asUser(asha.id, (s) => s.value("SELECT (public.get_or_create_dm($1, 'home')).id::text", [bala.id]));
  assert.notEqual(fresh, home.id, "an archived DM is not reused");
});
