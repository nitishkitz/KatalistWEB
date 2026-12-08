// Catalogue 05, sections A6/A7 and A13 (notifications, nudges, push tables, List chat, Hub files, call rooms).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { connect, createHarness, errorOf, makeList, makeThing, openWorkingCalendar } from "./_fixtures.mjs";
import { randomUuid } from "../../support/supabase-rls-harness.mjs";

let h;
before(async () => {
  h = await createHarness();
});
after(async () => h?.close());

const count = (sql, params) => h.asAdmin((s) => s.value(sql, params));
async function notify(profileId, title = "hello") {
  return h.asAdmin((s) => s.value("INSERT INTO public.notifications (profile_id, kind, title) VALUES ($1, 'test', $2) RETURNING id", [profileId, title]));
}
async function message(author, listId, body = "hi") {
  return h.asUser(author.id, (s) => s.value("INSERT INTO public.list_messages (list_id, author_profile_id, body) VALUES ($1, $2, $3) RETURNING id", [listId, author.id, body]));
}
/** The current UTC hour window [hr-1, hr+2) so a quiet-hours window surely covers "now". */
function quietWindowNow() {
  const hr = new Date().getUTCHours();
  return [(hr + 23) % 24, (hr + 2) % 24];
}

// ---------------- A6 notifications and nudges ----------------

test("RLS-080: a non-viewer sees no nudges or thing_nudge_state rows for a Thing", async () => {
  const o = await h.createUser("N80 Owner");
  const a = await h.createUser("N80 Assignee");
  const x = await h.createUser("N80 Outsider");
  await connect(h, o, a);
  await openWorkingCalendar(h, a); // a first tap is sent whatever the time of day (decision T-20)
  const t = await makeThing(h, o, { assignee: a });
  await h.asUser(o.id, (s) => s.query("SELECT nudge_thing($1)", [t]));
  await h.asAdmin((s) => s.query("INSERT INTO public.thing_nudge_state (thing_id, to_actor_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [t, a.actorId]));
  assert.ok((await count("SELECT count(*)::int FROM public.nudges WHERE thing_id = $1", [t])) >= 1, "a nudge exists");
  for (const table of ["nudges", "thing_nudge_state"]) {
    const rows = await h.asUser(x.id, (s) => s.query(`SELECT 1 FROM public.${table} WHERE thing_id = $1`, [t]));
    assert.equal(rows.length, 0, table);
  }
  assert.ok((await h.asUser(o.id, (s) => s.query("SELECT 1 FROM public.nudges WHERE thing_id = $1", [t]))).length >= 1, "the owner sees the nudge");
});

test("RLS-081: notification_log, thing_snooze and catchup_receipts return only the caller's rows", async () => {
  const a = await h.createUser("N81 A");
  const b = await h.createUser("N81 B");
  for (const u of [a, b]) {
    const t = await makeThing(h, u);
    await h.asAdmin((s) => s.query("INSERT INTO public.notification_log (profile_id, type, channel) VALUES ($1, 'morning_brief', 'in_app')", [u.id]));
    await h.asUser(u.id, (s) => s.query("SELECT snooze_thing($1, now() + interval '1 hour')", [t]));
    await h.asUser(u.id, (s) => s.query("SELECT surface_catchup_moment('nudge:' || $1::text)", [t]));
  }
  for (const table of ["notification_log", "thing_snooze", "catchup_receipts"]) {
    const rows = await h.asUser(a.id, (s) => s.query(`SELECT profile_id FROM public.${table}`));
    assert.ok(rows.length >= 1, `${table}: A sees own rows`);
    assert.deepEqual([...new Set(rows.map((r) => r.profile_id))], [a.id], `${table}: only A's rows`);
  }
});

test("RLS-082: notification_prefs are private and cannot be moved to another profile", async () => {
  const a = await h.createUser("N82 A");
  const b = await h.createUser("N82 B");
  await h.asUser(a.id, (s) => s.query("INSERT INTO public.notification_prefs (profile_id, quiet_start, quiet_end) VALUES ($1, 22, 7)", [a.id]));
  const forged = await h.probe({ user: a.id }, (s) => s.query("INSERT INTO public.notification_prefs (profile_id, quiet_start, quiet_end) VALUES ($1, 1, 2)", [b.id]));
  assert.match(errorOf(forged) ?? "", /row-level security/);
  const move = await h.probe({ user: a.id }, (s) => s.run("UPDATE public.notification_prefs SET profile_id = $1 WHERE profile_id = $2", [b.id, a.id]));
  assert.equal(move.ok, false, "re-pointing profile_id is rejected");
  assert.equal((await h.asUser(b.id, (s) => s.query("SELECT 1 FROM public.notification_prefs WHERE profile_id = $1", [a.id]))).length, 0);
  assert.equal((await h.asUser(b.id, (s) => s.run("UPDATE public.notification_prefs SET quiet_start = 3 WHERE profile_id = $1", [a.id]))).affectedRows, 0);
});

test("RLS-083: only the read state of a notification can change, and only by its recipient", async () => {
  const a = await h.createUser("N83 A");
  const b = await h.createUser("N83 B");
  const n = await notify(a.id);
  for (const set of ["title = 'changed'", "payload = '{\"x\":1}'::jsonb", "kind = 'other'"]) {
    const r = await h.probe({ user: a.id }, (s) => s.run(`UPDATE public.notifications SET ${set} WHERE id = $1`, [n]));
    assert.match(errorOf(r) ?? "", /only the read state/, set);
  }
  assert.equal((await h.asUser(a.id, (s) => s.run("UPDATE public.notifications SET read_at = now() WHERE id = $1", [n]))).affectedRows, 1);
  assert.equal((await h.asUser(b.id, (s) => s.query("SELECT 1 FROM public.notifications WHERE id = $1", [n]))).length, 0);
  assert.equal((await h.asUser(b.id, (s) => s.run("UPDATE public.notifications SET read_at = NULL WHERE id = $1", [n]))).affectedRows, 0);
  assert.equal((await h.asUser(b.id, (s) => s.run("DELETE FROM public.notifications WHERE id = $1", [n]))).affectedRows, 0);
  assert.equal(await count("SELECT count(*)::int FROM public.notifications WHERE id = $1", [n]), 1);
});

test("RLS-084: a device token cannot be registered for another profile; the owner can delete their own", async () => {
  const a = await h.createUser("N84 A");
  const b = await h.createUser("N84 B");
  const forged = await h.probe({ user: a.id }, (s) => s.query("INSERT INTO public.device_tokens (profile_id, token) VALUES ($1, 'tok-n84-forged') ON CONFLICT (token) DO UPDATE SET profile_id = EXCLUDED.profile_id", [b.id]));
  assert.match(errorOf(forged) ?? "", /row-level security/);
  await h.asUser(a.id, (s) => s.query("INSERT INTO public.device_tokens (profile_id, token) VALUES ($1, 'tok-n84-own')", [a.id]));
  assert.equal((await h.asUser(b.id, (s) => s.run("DELETE FROM public.device_tokens WHERE token = 'tok-n84-own'"))).affectedRows, 0, "B cannot delete A's token");
  assert.equal((await h.asUser(a.id, (s) => s.run("DELETE FROM public.device_tokens WHERE token = 'tok-n84-own'"))).affectedRows, 1);
});

test("RLS-085: re-registering a device token after an account switch moves it to the new profile (B-24)", async () => {
  const a = await h.createUser("N85 A");
  const b = await h.createUser("N85 B");
  await h.asUser(a.id, (s) => s.query("INSERT INTO public.device_tokens (profile_id, token) VALUES ($1, 'tok-n85')", [a.id]));
  // The mobile client upserts with onConflict: token (people_repository.dart).
  const r = await h.probe({ user: b.id }, async (s) => {
    await s.query("INSERT INTO public.device_tokens (profile_id, token) VALUES ($1, 'tok-n85') ON CONFLICT (token) DO UPDATE SET profile_id = EXCLUDED.profile_id, updated_at = now()", [b.id]);
    return s.value("SELECT profile_id FROM public.device_tokens WHERE token = 'tok-n85'");
  });
  assert.equal(errorOf(r), null, "the upsert succeeds");
  assert.equal(r.result, b.id, "the token now belongs to B, so B's pushes reach this device");
});

test("RLS-086: push subscriptions, deliveries and message push claims are not readable by clients", async () => {
  const a = await h.createUser("N86 A");
  await h.asAdmin((s) => s.query("INSERT INTO katalist_priv.push_subscriptions (profile_id, fcm_token) VALUES ($1, 'fcm-n86')", [a.id]));
  for (const table of ["katalist_priv.push_subscriptions", "katalist_priv.notification_deliveries", "public.message_push_claims"]) {
    for (const actor of [{ user: a.id }, "anon"]) {
      const r = await h.probe(actor, (s) => s.query(`SELECT * FROM ${table}`));
      assert.ok(!r.ok || r.result.length === 0, `${table} as ${JSON.stringify(actor)}`);
    }
  }
});

test("RPC-069: surface_catchup_moment twice keeps exactly one receipt", async () => {
  const a = await h.createUser("N69 A");
  await h.asUser(a.id, (s) => s.query("SELECT surface_catchup_moment('ghost:n69')"));
  await h.asUser(a.id, (s) => s.query("SELECT surface_catchup_moment('ghost:n69')"));
  assert.equal(await count("SELECT count(*)::int FROM public.catchup_receipts WHERE profile_id = $1 AND moment_key = 'ghost:n69'", [a.id]), 1);
});

test("RPC-072: nudge_thing refuses a non-owner, a self-held Thing, and a third tap on the same day (D25)", async () => {
  const o = await h.createUser("N72 Owner");
  const a = await h.createUser("N72 Assignee");
  await connect(h, o, a);
  await openWorkingCalendar(h, a); // a first tap is sent whatever the time of day (decision T-20)
  const t = await makeThing(h, o, { assignee: a });
  assert.match(errorOf(await h.probe({ user: a.id }, (s) => s.query("SELECT nudge_thing($1)", [t]))) ?? "", /permission to nudge/);
  const own = await makeThing(h, o, { title: "self held" });
  assert.match(errorOf(await h.probe({ user: o.id }, (s) => s.query("SELECT nudge_thing($1)", [own]))) ?? "", /cannot nudge yourself/);
  // D25: the first tap is sent, the second is queued for the holder's next working start (an answer, not an error),
  // and the third is refused.
  await h.asUser(o.id, (s) => s.query("SELECT nudge_thing($1)", [t]));
  assert.equal(await count("SELECT count(*)::int FROM public.nudges WHERE thing_id = $1", [t]), 1);
  await h.asUser(o.id, (s) => s.query("SELECT nudge_thing($1)", [t])); // queued: an answer, not an error
  assert.equal(await count("SELECT count(*)::int FROM public.nudge_queue WHERE thing_id = $1 AND delivered_at IS NULL", [t]), 1);
  assert.match(errorOf(await h.probe({ user: o.id }, (s) => s.query("SELECT nudge_thing($1)", [t]))) ?? "", /Coey already has a tap lined up for tomorrow\./);
});

test("RPC-073: list_nudgeable_things lists only the caller's open, handed-off Things", async () => {
  const o = await h.createUser("N73 Owner");
  const a = await h.createUser("N73 Assignee");
  await connect(h, o, a);
  const due = "SELECT set_due($1, now() + interval '1 hour', true)";
  const open = await makeThing(h, o, { title: "open", assignee: a });
  const cancelled = await makeThing(h, o, { title: "cancelled", assignee: a });
  const theirs = await makeThing(h, a, { title: "theirs", assignee: o });
  const selfHeld = await makeThing(h, o, { title: "self" });
  for (const [u, t] of [[o, open], [o, cancelled], [a, theirs], [o, selfHeld]]) await h.asUser(u.id, (s) => s.query(due, [t]));
  await h.asUser(o.id, (s) => s.query("SELECT cancel_thing($1, 'n73')", [cancelled]));
  const ids = (await h.asUser(o.id, (s) => s.query("SELECT thing_id FROM list_nudgeable_things()"))).map((r) => r.thing_id);
  assert.deepEqual(ids, [open]);
});

test("RPC-074: the retired run_nudge_escalation is service-only and emits nothing, however often it runs", async () => {
  const o = await h.createUser("N74 Owner");
  const a = await h.createUser("N74 Assignee");
  await connect(h, o, a);
  await makeThing(h, o, { assignee: a });
  assert.equal((await h.probe({ user: o.id }, (s) => s.query("SELECT run_nudge_escalation()"))).ok, false, "authenticated cannot run it");
  const before = await count("SELECT count(*)::int FROM public.notifications");
  assert.equal(await h.asService((s) => s.value("SELECT run_nudge_escalation()")), 0);
  assert.equal(await h.asService((s) => s.value("SELECT run_nudge_escalation()")), 0);
  assert.equal(await count("SELECT count(*)::int FROM public.notifications"), before);
});

test("RPC-075: run_daily_maintenance twice in a day sends one morning brief per profile and respects quiet hours", async () => {
  const awake = await h.createUser("N75 Awake");
  const asleep = await h.createUser("N75 Asleep");
  await makeThing(h, awake);
  await makeThing(h, asleep);
  const [qs, qe] = quietWindowNow();
  await h.asAdmin((s) => s.query("UPDATE public.profiles SET timezone = 'UTC' WHERE id = $1", [asleep.id]));
  await h.asAdmin((s) => s.query("INSERT INTO public.notification_prefs (profile_id, quiet_start, quiet_end) VALUES ($1, $2, $3)", [asleep.id, qs, qe]));
  await h.asService((s) => s.query("SELECT run_daily_maintenance()"));
  await h.asService((s) => s.query("SELECT run_daily_maintenance()"));
  const briefs = (id) => count("SELECT count(*)::int FROM public.notifications WHERE profile_id = $1 AND kind = 'morning_brief'", [id]);
  assert.equal(await briefs(awake.id), 1);
  assert.equal(await briefs(asleep.id), 0, "no brief inside quiet hours");
  assert.equal((await h.probe({ user: awake.id }, (s) => s.query("SELECT run_daily_maintenance()"))).ok, false, "authenticated cannot run it");
});

test("RPC-076: notification read RPCs are scoped to the caller", async () => {
  const a = await h.createUser("N76 A");
  const b = await h.createUser("N76 B");
  const na = await notify(a.id);
  await notify(a.id, "second");
  await notify(b.id);
  const cross = await h.probe({ user: b.id }, (s) => s.query("SELECT mark_notification_read($1)", [na]));
  assert.match(errorOf(cross) ?? "", /notification not found/);
  assert.equal(await count("SELECT read_at FROM public.notifications WHERE id = $1", [na]), null);
  assert.equal(await h.asUser(b.id, (s) => s.value("SELECT unread_notification_count()")), 1);
  assert.equal(await h.asUser(b.id, (s) => s.value("SELECT mark_all_notifications_read()")), 1);
  assert.equal(await h.asUser(a.id, (s) => s.value("SELECT unread_notification_count()")), 2, "B's mark-all left A's notifications alone");
});

test("RPC-079: pin_list_message is refused for a view_only member and allowed for owner and collaborator", async () => {
  const o = await h.createUser("N79 Owner");
  const c = await h.createUser("N79 Collaborator");
  const v = await h.createUser("N79 Viewer");
  const list = await makeList(h, o, [[c, "collaborator"], [v, "view_only"]]);
  const m = await message(o, list);
  assert.match(errorOf(await h.probe({ user: v.id }, (s) => s.query("SELECT pin_list_message($1, true)", [m]))) ?? "", /permission to pin/);
  for (const u of [c, o]) {
    const r = await h.probe({ user: u.id }, (s) => s.value("SELECT (pin_list_message($1, true)).pinned_at IS NOT NULL", [m]));
    assert.equal(errorOf(r), null, u.name);
    assert.equal(r.result, true, u.name);
  }
});

test("RPC-080: List meetings refuse outsiders and bad times; upcoming meetings list only visible Lists", async () => {
  const o = await h.createUser("N80m Owner");
  const c = await h.createUser("N80m Collaborator");
  const x = await h.createUser("N80m Outsider");
  const list = await makeList(h, o, [[c, "collaborator"]]);
  const create = "SELECT (create_list_meeting($1, 'Standup', now() + interval '1 hour', now() + interval '2 hours')).id";
  assert.match(errorOf(await h.probe({ user: x.id }, (s) => s.query(create, [list]))) ?? "", /List not found/);
  const backwards = await h.probe({ user: o.id }, (s) => s.query("SELECT create_list_meeting($1, 'x', now() + interval '2 hours', now() + interval '1 hour')", [list]));
  assert.match(errorOf(backwards) ?? "", /valid start and end/);
  const meeting = await h.asUser(c.id, (s) => s.value(create, [list]));
  assert.match(errorOf(await h.probe({ user: x.id }, (s) => s.query("SELECT cancel_list_meeting($1)", [meeting]))) ?? "", /Meeting not found/);
  const upcoming = (u) => h.asUser(u.id, (s) => s.query("SELECT id FROM get_my_upcoming_meetings(24)"));
  assert.deepEqual((await upcoming(o)).map((r) => r.id), [meeting]);
  assert.deepEqual(await upcoming(x), []);
});

test("RPC-103: record_check_dismissal twice keeps one row with a count of 2", async () => {
  const a = await h.createUser("N103 A");
  await h.asUser(a.id, (s) => s.query("SELECT record_check_dismissal('C3.overlap')"));
  await h.asUser(a.id, (s) => s.query("SELECT record_check_dismissal('C3.overlap')"));
  const rows = await h.asAdmin((s) => s.query("SELECT count FROM public.coey_check_dismissals WHERE profile_id = $1 AND check_id = 'C3.overlap'", [a.id]));
  assert.deepEqual(rows.map((r) => Number(r.count)), [2]);
});

test("RPC-106: claim_coey_pushes never hands out the same push twice, and finish_coey_push settles it", async () => {
  const a = await h.createUser("N106 A");
  const ids = [];
  for (const title of ["one", "two"]) {
    ids.push(await h.asAdmin((s) => s.value("INSERT INTO public.notifications (profile_id, kind, title) VALUES ($1, 'coey_nudge', $2) RETURNING id", [a.id, title])));
  }
  assert.equal((await h.probe({ user: a.id }, (s) => s.query("SELECT * FROM claim_coey_pushes(10)"))).ok, false, "clients cannot claim");
  const mine = (rows) => rows.map((r) => r.id).filter((id) => ids.includes(id)).sort();
  assert.deepEqual(mine(await h.asService((s) => s.query("SELECT id FROM claim_coey_pushes(500)"))), [...ids].sort());
  assert.deepEqual(mine(await h.asService((s) => s.query("SELECT id FROM claim_coey_pushes(500)"))), [], "a second claim within the lease returns nothing");
  await h.asService(async (s) => {
    await s.query("SELECT finish_coey_push($1, true, NULL)", [ids[0]]);
    await s.query("SELECT finish_coey_push($1, false, 'no_tokens')", [ids[1]]);
  });
  await h.asAdmin((s) => s.query("UPDATE public.notifications SET push_last_attempt_at = now() - interval '1 hour' WHERE id = ANY($1::uuid[])", [ids]));
  assert.deepEqual(mine(await h.asService((s) => s.query("SELECT id FROM claim_coey_pushes(500)"))), [], "a sent push and a no-device push are not retried");
  assert.notEqual(await count("SELECT pushed_at FROM public.notifications WHERE id = $1", [ids[0]]), null);
});

// ---------------- A7 List chat, Hub files and call rooms ----------------

test("RLS-100: an outsider sees no messages, meetings, Hub files or reactions of a List", async () => {
  const o = await h.createUser("C100 Owner");
  const x = await h.createUser("C100 Outsider");
  const list = await makeList(h, o);
  const m = await message(o, list);
  await h.asUser(o.id, (s) => s.query("SELECT create_list_meeting($1, 'm', now() + interval '1 hour', now() + interval '2 hours')", [list]));
  await h.asUser(o.id, (s) => s.query("INSERT INTO public.hub_files (list_id, name, created_by, is_folder) VALUES ($1, 'Folder', $2, true)", [list, o.id]));
  await h.asUser(o.id, (s) => s.query("INSERT INTO public.list_message_reactions (message_id, profile_id, list_id, emoji) VALUES ($1, $2, $3, '👍')", [m, o.id, list]));
  for (const table of ["list_messages", "list_meetings", "hub_files", "list_message_reactions"]) {
    assert.ok((await h.asUser(o.id, (s) => s.query(`SELECT 1 FROM public.${table} WHERE list_id = $1`, [list]))).length >= 1, `${table}: owner sees it`);
    assert.equal((await h.asUser(x.id, (s) => s.query(`SELECT 1 FROM public.${table} WHERE list_id = $1`, [list]))).length, 0, `${table}: outsider`);
  }
});

test("RLS-101: a view_only member may read but not post a chat message (T-31, CHAT-029)", async () => {
  const o = await h.createUser("C101 Owner");
  const v = await h.createUser("C101 Viewer");
  const list = await makeList(h, o, [[v, "view_only"]]);
  const r = await h.probe({ user: v.id }, (s) => s.query("INSERT INTO public.list_messages (list_id, author_profile_id, body) VALUES ($1, $2, 'viewer says hi')", [list, v.id]));
  assert.notEqual(errorOf(r), null);
});

test("RLS-102: a chat message kind outside message/system is rejected (B-07)", async () => {
  const o = await h.createUser("C102 Owner");
  const c = await h.createUser("C102 Collaborator");
  const list = await makeList(h, o, [[c, "collaborator"]]);
  for (const kind of ["admin_notice", "call_ended", ""]) {
    const r = await h.probe({ user: c.id }, (s) => s.query("INSERT INTO public.list_messages (list_id, author_profile_id, body, kind) VALUES ($1, $2, 'spoof', $3)", [list, c.id, kind]));
    assert.equal(r.ok, false, `kind ${JSON.stringify(kind)} must be rejected`);
  }
});

test("RLS-103: a message author cannot rewrite pin, mentions, references, attachment or kind after posting (B-07)", async () => {
  const o = await h.createUser("C103 Owner");
  const c = await h.createUser("C103 Collaborator");
  const x = await h.createUser("C103 Outsider");
  const list = await makeList(h, o, [[c, "collaborator"]]);
  const hidden = await makeThing(h, x);
  const m = await message(c, list);
  const allowed = [];
  for (const [label, set, params] of [
    ["pinned_at", "pinned_at = now()", []],
    ["mentioned_profile_ids", "mentioned_profile_ids = ARRAY[$2]::uuid[]", [x.id]],
    ["thing_reference_ids", "thing_reference_ids = ARRAY[$2]::uuid[]", [hidden]],
    ["attachment", "attachment = '{\"key\":\"elsewhere/file.pdf\",\"name\":\"f.pdf\"}'::jsonb", []],
    ["kind", "kind = 'system'", []],
  ]) {
    const r = await h.probe({ user: c.id }, (s) => s.run(`UPDATE public.list_messages SET ${set} WHERE id = $1`, [m, ...params]));
    if (r.ok && r.result.affectedRows > 0) allowed.push(label);
  }
  assert.deepEqual(allowed, [], "only the body may be edited directly; pinning goes through pin_list_message");
  const body = await h.probe({ user: c.id }, (s) => s.run("UPDATE public.list_messages SET body = 'edited' WHERE id = $1", [m]));
  assert.equal(body.ok && body.result.affectedRows, 1, "editing the body stays allowed");
});

test("RLS-106: a reaction's list_id is taken from its message, and a reaction for someone else is rejected", async () => {
  const o = await h.createUser("C106 Owner");
  const c = await h.createUser("C106 Collaborator");
  const list = await makeList(h, o, [[c, "collaborator"]]);
  const other = await makeList(h, c, [], { name: "Other" });
  const m = await message(o, list);
  await h.asUser(c.id, (s) => s.query("INSERT INTO public.list_message_reactions (message_id, profile_id, list_id, emoji) VALUES ($1, $2, $3, '🎉')", [m, c.id, other]));
  assert.equal(await count("SELECT list_id FROM public.list_message_reactions WHERE message_id = $1 AND profile_id = $2", [m, c.id]), list);
  const forged = await h.probe({ user: c.id }, (s) => s.query("INSERT INTO public.list_message_reactions (message_id, profile_id, list_id, emoji) VALUES ($1, $2, $3, '😀')", [m, o.id, list]));
  assert.equal(forged.ok, false);
});

test("RLS-108: a collaborator cannot rewrite created_by on a Hub file someone else uploaded (B-15)", async () => {
  const o = await h.createUser("C108 Owner");
  const c = await h.createUser("C108 Collaborator");
  const list = await makeList(h, o, [[c, "collaborator"]]);
  const f = await h.asUser(o.id, (s) => s.value("INSERT INTO public.hub_files (list_id, name, created_by, storage_path, mime, size) VALUES ($1, 'a.pdf', $2, $3, 'application/pdf', 1) RETURNING id", [list, o.id, `${list}/x-a.pdf`]));
  const r = await h.probe({ user: c.id }, (s) => s.run("UPDATE public.hub_files SET created_by = $1 WHERE id = $2", [c.id, f]));
  assert.ok(!r.ok || r.result.affectedRows === 0, "created_by is immutable");
  const rename = await h.probe({ user: c.id }, (s) => s.run("UPDATE public.hub_files SET name = 'renamed.pdf' WHERE id = $1", [f]));
  assert.equal(rename.ok && rename.result.affectedRows, 1, "renaming stays allowed for collaborators");
});

test("RLS-111: only List participants can read or write the private call:<listId> realtime topic", async () => {
  const o = await h.createUser("C111 Owner");
  const m = await h.createUser("C111 Member");
  const x = await h.createUser("C111 Outsider");
  const list = await makeList(h, o, [[m, "view_only"]]);
  const topic = `call:${list}`;
  await h.asAdmin((s) => s.query("INSERT INTO realtime.messages (topic, event, payload) VALUES ($1, 'join', '{}')", [topic]));
  const attempt = (u) =>
    h.probe({ user: u.id }, async (s) => {
      await s.query("SELECT set_config('realtime.topic', $1, true)", [topic]);
      const read = (await s.query("SELECT 1 FROM realtime.messages WHERE topic = $1", [topic])).length > 0;
      await s.exec("SAVEPOINT w");
      let write = true;
      try {
        await s.query("INSERT INTO realtime.messages (topic, event, payload) VALUES ($1, 'offer', '{}')", [topic]);
      } catch {
        write = false;
        await s.exec("ROLLBACK TO SAVEPOINT w");
      }
      return { read, write };
    });
  for (const u of [o, m]) assert.deepEqual((await attempt(u)).result, { read: true, write: true }, u.name);
  assert.deepEqual((await attempt(x)).result, { read: false, write: false }, "outsider");
  const wrongTopic = await h.probe({ user: x.id }, async (s) => {
    await s.query("SELECT set_config('realtime.topic', $1, true)", [`call:${randomUuid()}`]);
    return (await s.query("SELECT 1 FROM realtime.messages WHERE topic = $1", [topic])).length;
  });
  assert.equal(wrongTopic.result, 0, "joining another topic does not expose this room");
});

test("RLS-150: a collaborator who deletes a Hub file can also remove its blob (no orphaned upload)", async () => {
  const o = await h.createUser("C150 Owner");
  const c = await h.createUser("C150 Collaborator");
  const list = await makeList(h, o, [[c, "collaborator"]]);
  const path = `${list}/${randomUuid()}-report.pdf`;
  const access = await h.storage.access({ user: c.id }, "hub-files", path, { owner: o.id });
  assert.equal(access.delete, true, "the hub-files delete policy should follow List roles, not the uploader");
});
