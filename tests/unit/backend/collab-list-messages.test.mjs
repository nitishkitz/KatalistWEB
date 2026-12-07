// Catalogue 03 (List chat, meetings, realtime publication) backend-sql rows, run against the migrated PGlite harness.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { createHarness, randomUuid } from "../../support/supabase-rls-harness.mjs";
import { addMember, connect, createList, errorOf, seedMessage, seedThing } from "../../support/collab-seed.mjs";

let h, owner, collab, viewer, outsider, friend;
let L, other;

before(async () => {
  h = await createHarness();
  owner = await h.createUser("Olga Owner");
  collab = await h.createUser("Cyrus Collab");
  viewer = await h.createUser("Vera Viewer");
  outsider = await h.createUser("Otto Outsider");
  friend = await h.createUser("Dev Friend");
  L = await createList(h, owner, "Clinic rollout");
  other = await createList(h, owner, "Another List");
  await addMember(h, L, collab, "collaborator", owner.id);
  await addMember(h, L, viewer, "view_only", owner.id);
  await connect(h, owner, friend);
});
after(async () => {
  await h?.close();
});

const insertMessage = (s, listId, body, extra = "") =>
  s.run(`INSERT INTO public.list_messages (list_id, author_profile_id, body${extra ? ", " + extra.split("=")[0] : ""}) VALUES ($1, auth.uid(), $2${extra ? ", " + extra.split("=")[1] : ""})`, [listId, body]);

// ── Who may read and write ──────────────────────────────────────────────────
test("CHAT-031: a non-member cannot read a List's messages or post into it", async () => {
  await seedMessage(h, L, owner, "members only");
  const read = await h.asUser(outsider.id, (s) => s.query("SELECT id FROM public.list_messages WHERE list_id = $1", [L]));
  assert.equal(read.length, 0);
  const write = await h.probe({ user: outsider.id }, (s) => insertMessage(s, L, "let me in"));
  assert.equal(write.ok, false);
  assert.match(errorOf(write), /row-level security/);
});

test("CHAT-031: a collaborator can read and post", async () => {
  const r = await h.probe({ user: collab.id }, async (s) => {
    await insertMessage(s, L, "hello from collab");
    return (await s.query("SELECT id FROM public.list_messages WHERE list_id = $1 AND body = 'hello from collab'", [L])).length;
  });
  assert.equal(r.result, 1, errorOf(r));
});

test("CHAT-029: a view-only member cannot post messages", async () => {
  const r = await h.probe({ user: viewer.id }, (s) => insertMessage(s, L, "viewer speaking"));
  assert.equal(r.ok, false, "view-only members should not be able to INSERT list_messages");
});

test("CHAT-029: a view-only member cannot add reactions", async () => {
  const msg = await seedMessage(h, L, owner, "react to me");
  const r = await h.probe({ user: viewer.id }, (s) => s.run("INSERT INTO public.list_message_reactions (message_id, profile_id, list_id, emoji) VALUES ($1, auth.uid(), $2, '👍')", [msg, L]));
  assert.equal(r.ok, false, "view-only members should not be able to react");
});

test("CHAT-007: the server enforces one shared message length limit (a 5,000-character body is refused)", async () => {
  const r = await h.probe({ user: collab.id }, (s) => insertMessage(s, L, "x".repeat(5000)));
  assert.equal(r.ok, false, "a 5,000-character message should be refused by the server");
});

test("CHAT-033: a member cannot insert a kind='system' row directly", async () => {
  const r = await h.probe({ user: collab.id }, (s) => insertMessage(s, L, "started a call", "kind='system'"));
  assert.equal(r.ok, false, "system rows should not be insertable by any viewer");
});

// ── Author edits ────────────────────────────────────────────────────────────
for (const [column, value] of [
  ["pinned_at", "now()"],
  ["kind", "'system'"],
  ["attachment", `'{"key":"x","name":"x"}'::jsonb`],
  ["deleted_at", "now()"],
  ["mentioned_profile_ids", "ARRAY[gen_random_uuid()]"],
  ["thing_reference_ids", "ARRAY[gen_random_uuid()]"],
]) {
  test(`CHAT-024: the author cannot change ${column} on their own message directly`, async () => {
    const msg = await seedMessage(h, L, collab, `edit ${column}`);
    const r = await h.probe({ user: collab.id }, (s) => s.run(`UPDATE public.list_messages SET ${column} = ${value} WHERE id = $1`, [msg]));
    assert.ok(!r.ok || r.result.affectedRows === 0, `UPDATE of ${column} by the author should be refused`);
  });
}

test("CHAT-032: a soft-deleted message is not readable by other viewers", async () => {
  const msg = await seedMessage(h, L, collab, "secret body");
  await h.asAdmin((s) => s.query("UPDATE public.list_messages SET deleted_at = now() WHERE id = $1", [msg]));
  const rows = await h.asUser(viewer.id, (s) => s.query("SELECT body, attachment FROM public.list_messages WHERE id = $1", [msg]));
  assert.ok(rows.length === 0 || (rows[0].body === "" && rows[0].attachment === null), `deleted body is still readable: ${JSON.stringify(rows)}`);
});

// ── Thing references, mentions, replies ─────────────────────────────────────
test("CHAT-017: Thing references are limited to 10, unique and visible Things", async () => {
  const visible = await seedThing(h, owner, { listId: L, title: "Visible" });
  const hidden = await seedThing(h, outsider, { title: "Hidden" });
  const ids = (arr) => `ARRAY[${arr.map((x) => `'${x}'`).join(",")}]::uuid[]`;
  const many = Array.from({ length: 11 }, () => randomUuid());
  const tooMany = await h.probe({ user: collab.id }, (s) => insertMessage(s, L, "", `thing_reference_ids=${ids(many)}`));
  assert.match(errorOf(tooMany), /too many references/);
  const dup = await h.probe({ user: collab.id }, (s) => insertMessage(s, L, "", `thing_reference_ids=${ids([visible, visible])}`));
  assert.match(errorOf(dup), /duplicate references/);
  const invisible = await h.probe({ user: collab.id }, (s) => insertMessage(s, L, "", `thing_reference_ids=${ids([hidden])}`));
  assert.match(errorOf(invisible), /Referenced Thing not found/);
  const ok = await h.probe({ user: collab.id }, (s) => insertMessage(s, L, "", `thing_reference_ids=${ids([visible])}`));
  assert.equal(ok.ok, true, errorOf(ok));
});

test("CHAT-018: a mention of a non-member is refused; a member mention notifies them once", async () => {
  const bad = await h.probe({ user: collab.id }, (s) => insertMessage(s, L, "hi @Otto", `mentioned_profile_ids=ARRAY['${outsider.id}']::uuid[]`));
  assert.match(errorOf(bad), /mentions must belong to this List/);
  const r = await h.probe({ user: collab.id }, async (s) => {
    await insertMessage(s, L, "hi @Vera", `mentioned_profile_ids=ARRAY['${viewer.id}']::uuid[]`);
    await s.exec("RESET ROLE");
    return s.query("SELECT profile_id, kind FROM public.notifications WHERE list_id = $1 AND body = 'hi @Vera'", [L]);
  });
  assert.equal(r.ok, true, errorOf(r));
  const forViewer = r.result.filter((n) => n.profile_id === viewer.id);
  assert.deepEqual(forViewer.map((n) => n.kind), ["mention"], "the mentioned member gets one mention and no duplicate list_message");
});

test("CHAT-042: a new message notifies mentioned members with 'mention' and the others with 'list_message'", async () => {
  const r = await h.probe({ user: collab.id }, async (s) => {
    await insertMessage(s, L, "ping @Vera", `mentioned_profile_ids=ARRAY['${viewer.id}']::uuid[]`);
    await s.exec("RESET ROLE");
    return s.query("SELECT profile_id, kind FROM public.notifications WHERE list_id = $1 AND body = 'ping @Vera' ORDER BY kind", [L]);
  });
  const byPerson = Object.fromEntries(r.result.map((n) => [n.profile_id, n.kind]));
  assert.equal(byPerson[viewer.id], "mention");
  assert.equal(byPerson[owner.id], "list_message");
  assert.equal(byPerson[collab.id], undefined, "the author is not notified");
});

test("CHAT-042: claim_list_message_push is service-role only and claims a message once", async () => {
  const msg = await seedMessage(h, L, owner, "push me");
  const user = await h.probe({ user: owner.id }, (s) => s.value("SELECT claim_list_message_push($1)", [msg]));
  assert.equal(user.ok, false, "a signed-in user cannot claim pushes");
  const first = await h.asService((s) => s.value("SELECT claim_list_message_push($1)", [msg]));
  const second = await h.asService((s) => s.value("SELECT claim_list_message_push($1)", [msg]));
  assert.equal(first, true);
  assert.equal(second, false);
});

test("CHAT-043: a DM message notification links to /team/<id>, like mentions", async () => {
  const dm = await h.asUser(owner.id, (s) => s.value("SELECT (get_or_create_dm($1, 'work')).id", [friend.id]));
  await h.asUser(owner.id, (s) => insertMessage(s, dm, "hello friend"));
  const notes = await h.asUser(friend.id, (s) => s.query("SELECT kind, payload->>'path' AS path FROM public.notifications WHERE list_id = $1", [dm]));
  assert.equal(notes.length, 1, JSON.stringify(notes));
  assert.equal(notes[0].path, `/team/${dm}`);
});

test("CHAT-043: a system 'started a call' row does not fan out New message notifications", async () => {
  const before = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.notifications WHERE list_id = $1 AND kind = 'list_message'", [L]));
  await seedMessage(h, L, owner, "started a call", { kind: "system" });
  const afterCount = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.notifications WHERE list_id = $1 AND kind = 'list_message'", [L]));
  assert.equal(afterCount, before, "system rows should not create list_message notifications");
});

test("CHAT-020: a reply must quote a message in the same List and cannot quote itself", async () => {
  const elsewhere = await seedMessage(h, other, owner, "other list");
  const cross = await h.probe({ user: collab.id }, (s) => insertMessage(s, L, "re", `reply_to_message_id='${elsewhere}'`));
  assert.match(errorOf(cross), /a reply must quote a message in the same List/);
  assert.equal(cross.error.code, "23514");
  const id = randomUuid();
  const self = await h.probe({ user: collab.id }, (s) =>
    s.run("INSERT INTO public.list_messages (id, list_id, author_profile_id, body, reply_to_message_id) VALUES ($1, $2, auth.uid(), 'me', $1)", [id, L]),
  );
  assert.match(errorOf(self), /a message cannot reply to itself/);
});

// ── Pins ────────────────────────────────────────────────────────────────────
test("CHAT-023: an owner or collaborator can pin; a view-only member is refused with the permission message", async () => {
  const msg = await seedMessage(h, L, owner, "pin me");
  const byViewer = await h.probe({ user: viewer.id }, (s) => s.value("SELECT (pin_list_message($1, true)).pinned_at", [msg]));
  assert.match(errorOf(byViewer), /You don't have permission to pin messages in this conversation\./);
  const byCollab = await h.probe({ user: collab.id }, (s) => s.value("SELECT (pin_list_message($1, true)).pinned_at IS NOT NULL", [msg]));
  assert.equal(byCollab.result, true, errorOf(byCollab));
  const unpin = await h.probe({ user: owner.id }, (s) => s.value("SELECT (pin_list_message($1, false)).pinned_at IS NULL", [msg]), {
    seed: (s) => s.query("UPDATE public.list_messages SET pinned_at = now() WHERE id = $1", [msg]),
  });
  assert.equal(unpin.result, true, errorOf(unpin));
  const byOutsider = await h.probe({ user: outsider.id }, (s) => s.value("SELECT (pin_list_message($1, true)).id", [msg]));
  assert.match(errorOf(byOutsider), /Message not found/);
});

// ── Meetings ────────────────────────────────────────────────────────────────
const meeting = (s, listId, title, startOffset = "1 hour", endOffset = "2 hours") =>
  s.one(`SELECT * FROM create_list_meeting($1, $2, now() + interval '${startOffset}', now() + interval '${endOffset}')`, [listId, title]);

test("MEET-002: create_list_meeting refuses a blank title, a bad time range and a view-only caller", async () => {
  const blank = await h.probe({ user: collab.id }, (s) => meeting(s, L, "   "));
  assert.match(errorOf(blank), /A meeting needs a title\./);
  const range = await h.probe({ user: collab.id }, (s) => meeting(s, L, "Standup", "2 hours", "1 hour"));
  assert.match(errorOf(range), /A meeting needs a valid start and end time\./);
  const view = await h.probe({ user: viewer.id }, (s) => meeting(s, L, "Standup"));
  assert.match(errorOf(view), /You don't have permission to schedule a meeting on this list\./);
  const ok = await h.probe({ user: collab.id }, (s) => meeting(s, L, "  Standup  "));
  assert.equal(ok.result?.title, "Standup", errorOf(ok));
});

test("MEET-005: only the organizer or the List owner can cancel a meeting", async () => {
  const byOwner = await h.asUser(owner.id, (s) => meeting(s, L, "Owner meeting"));
  const refused = await h.probe({ user: collab.id }, (s) => s.query("SELECT cancel_list_meeting($1)", [byOwner.id]));
  assert.match(errorOf(refused), /Only the organizer or list owner can cancel this meeting\./);
  const byCollab = await h.asUser(collab.id, (s) => meeting(s, L, "Collab meeting"));
  const organizer = await h.probe({ user: collab.id }, (s) => s.query("SELECT cancel_list_meeting($1)", [byCollab.id]));
  assert.equal(organizer.ok, true, errorOf(organizer));
  const listOwner = await h.probe({ user: owner.id }, async (s) => {
    await s.query("SELECT cancel_list_meeting($1)", [byCollab.id]);
    return s.value("SELECT cancelled_at IS NOT NULL FROM public.list_meetings WHERE id = $1", [byCollab.id]);
  });
  assert.equal(listOwner.result, true, errorOf(listOwner));
});

test("MEET-009: a removed member no longer sees that List's upcoming meetings", async () => {
  const L2 = await createList(h, owner, "Meeting removal");
  await addMember(h, L2, collab, "collaborator", owner.id);
  await h.asUser(owner.id, (s) => meeting(s, L2, "Soon"));
  const beforeRemoval = await h.asUser(collab.id, (s) => s.query("SELECT list_id FROM get_my_upcoming_meetings(24) WHERE list_id = $1", [L2]));
  assert.equal(beforeRemoval.length, 1);
  await h.asUser(owner.id, (s) => s.query("SELECT remove_list_member($1, $2)", [L2, collab.id]));
  const afterRemoval = await h.asUser(collab.id, (s) => s.query("SELECT list_id FROM get_my_upcoming_meetings(24) WHERE list_id = $1", [L2]));
  assert.equal(afterRemoval.length, 0);
});

// ── Realtime publication ────────────────────────────────────────────────────
test("RT-009: supabase_realtime publishes every table the clients subscribe to", async () => {
  const rows = await h.asAdmin((s) => s.query("SELECT tablename FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public'"));
  const published = new Set(rows.map((r) => r.tablename));
  for (const t of ["lists", "list_members", "list_messages", "list_message_reactions", "list_meetings", "buckets", "bucket_items", "bucket_notes", "call_rings", "call_signals", "thing_court_placement", "notifications"]) {
    assert.ok(published.has(t), `${t} is not in supabase_realtime`);
  }
});

test("RT-009: re-running the publication coverage migration is idempotent", async () => {
  const sql = readFileSync(new URL("../../../supabase/migrations/20260925100000_realtime_publication_coverage.sql", import.meta.url), "utf8");
  const r = await h.probe("admin", (s) => s.exec(sql));
  assert.equal(r.ok, true, errorOf(r));
});

test("RT-010: list_members and list_message_reactions use REPLICA IDENTITY FULL so DELETE events carry list_id", async () => {
  const rows = await h.asAdmin((s) => s.query("SELECT relname, relreplident FROM pg_class WHERE relname IN ('list_members', 'list_message_reactions') AND relnamespace = 'public'::regnamespace ORDER BY relname"));
  assert.deepEqual(rows, [
    { relname: "list_members", relreplident: "f" },
    { relname: "list_message_reactions", relreplident: "f" },
  ]);
});
