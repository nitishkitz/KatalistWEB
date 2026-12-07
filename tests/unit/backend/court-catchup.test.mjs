import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";

/**
 * Catalogue 02, Catch Up: list_catchup_moments (latest body 20261207120200_catchup_date_only_dues.sql),
 * surface_catchup_moment and catchup_receipts (20260918120000_catchup.sql).
 */
let h;
let owner;
let holder;
let next;
let outsider;

const connect = async (a, b) => {
  const id = await h.asUser(a.id, (s) => s.value("SELECT (public.send_contact_request($1)).id", [b.id]));
  await h.asUser(b.id, (s) => s.query("SELECT public.respond_contact_request($1, true)", [id]));
};
const toss = (by, title, assignee = null, { due = null, dueHasTime = false } = {}) =>
  h.asUser(by.id, (s) =>
    s.value("SELECT (public.create_thing($1, $2, NULL, 'work', NULL, NULL, $3::timestamptz, $4, NULL)).id", [title, assignee?.actorId ?? null, due, dueHasTime]));
const call = (user, sql, params = []) => h.asUser(user.id, (s) => s.query(sql, params));
const moments = (user) => h.asUser(user.id, (s) => s.query("SELECT moment_key, kind, thing_id, occurred_at, actor_id, reason FROM public.list_catchup_moments()"));
const forThing = async (user, id) => (await moments(user)).filter((m) => m.thing_id === id);
const seedNudge = (thingId, ago) =>
  h.asAdmin((s) =>
    s.value(
      `INSERT INTO public.nudges (thing_id, from_actor_id, to_actor_id, reason, created_at) VALUES ($1, $2, $3, 'quiet', now() - $4::interval) RETURNING id`,
      [thingId, owner.actorId, holder.actorId, ago],
    ));
const seedSnooze = (profileId, thingId, endedAgo, { woke = false } = {}) =>
  h.asAdmin((s) =>
    s.value(
      `INSERT INTO public.thing_snooze (profile_id, thing_id, snoozed_until, woke_at) VALUES ($1, $2, now() - $3::interval, CASE WHEN $4 THEN now() END) RETURNING id`,
      [profileId, thingId, endedAgo, woke],
    ));
const seedGhost = (profileId, thingId, { dismissed = false } = {}) =>
  h.asAdmin((s) =>
    s.query(
      "INSERT INTO public.doorman_state (profile_id, thing_id, breakthrough_reason, last_presented_at, dismissed_at) VALUES ($1, $2, 'urgent', now(), CASE WHEN $3 THEN now() END)",
      [profileId, thingId, dismissed],
    ));
const receipts = (profileId) => h.asAdmin((s) => s.query("SELECT moment_key FROM public.catchup_receipts WHERE profile_id = $1", [profileId]));

before(async () => {
  h = await createHarness();
  owner = await h.createUser("Owner");
  holder = await h.createUser("Holder");
  next = await h.createUser("Next");
  outsider = await h.createUser("Outsider");
  await connect(owner, holder);
  await connect(owner, next);
  await connect(holder, next);
});
after(async () => { await h?.close(); });

test("CUP-001: nudges to me surface for 7 days on active Things only", async () => {
  const fresh = await toss(owner, "Nudge fresh", holder);
  const freshNudge = await seedNudge(fresh, "1 hour");
  const old = await toss(owner, "Nudge old", holder);
  await seedNudge(old, "8 days");
  const closed = await toss(owner, "Nudge cancelled", holder);
  await seedNudge(closed, "1 hour");
  await call(owner, "SELECT public.cancel_thing($1, NULL)", [closed]);
  const [m] = await forThing(holder, fresh);
  assert.equal(m?.kind, "nudge");
  assert.equal(m.moment_key, `nudge:${freshNudge}`);
  assert.equal(m.actor_id, owner.actorId);
  assert.deepEqual(await forThing(holder, old), []);
  assert.deepEqual(await forThing(holder, closed), []);
  assert.deepEqual(await forThing(owner, fresh), [], "the sender does not get their own nudge");
});

test("CUP-001: naturally ended snoozes surface for 3 days unless woke", async () => {
  const recent = await toss(owner, "Snooze ended recently", holder);
  const snoozeId = await seedSnooze(holder.id, recent, "1 hour");
  const stale = await toss(owner, "Snooze ended long ago", holder);
  await seedSnooze(holder.id, stale, "4 days");
  const woke = await toss(owner, "Snooze already woke", holder);
  await seedSnooze(holder.id, woke, "1 hour", { woke: true });
  const [m] = await forThing(holder, recent);
  assert.equal(m?.kind, "snooze_ended");
  assert.match(m.moment_key, new RegExp(`^snooze:${snoozeId}:\\d+$`));
  assert.deepEqual(await forThing(holder, stale), []);
  assert.deepEqual(await forThing(holder, woke), []);
});

test("CUP-001: active Doorman ghosts surface; dismissed ones do not", async () => {
  const active = await toss(owner, "Ghost active", holder);
  await seedGhost(holder.id, active);
  const dismissed = await toss(owner, "Ghost dismissed", holder);
  await seedGhost(holder.id, dismissed, { dismissed: true });
  const [m] = await forThing(holder, active);
  assert.equal(m?.kind, "ghost");
  assert.equal(m.reason, "urgent");
  assert.deepEqual(await forThing(holder, dismissed), []);
});

test("CUP-001: follow-ups (due_soon, repeated_handoff) surface to the owner on Things others hold", async () => {
  const dueSoon = await toss(owner, "Follow-up due soon", holder, { due: new Date(Date.now() + 3_600_000).toISOString(), dueHasTime: true });
  const [d] = await forThing(owner, dueSoon);
  assert.equal(d?.kind, "follow_up");
  assert.equal(d.reason, "due_soon");
  assert.equal(d.actor_id, holder.actorId);

  const bounced = await toss(owner, "Follow-up handoffs", holder);
  await call(owner, "SELECT public.reassign_thing($1, $2)", [bounced, next.actorId]);
  await call(owner, "SELECT public.reassign_thing($1, $2)", [bounced, holder.actorId]);
  const [r] = await forThing(owner, bounced);
  assert.equal(r?.kind, "follow_up");
  assert.equal(r.reason, "repeated_handoff");

  const mine = await toss(owner, "Self-held due", null, { due: new Date(Date.now() + 3_600_000).toISOString(), dueHasTime: true });
  const own = await forThing(owner, mine);
  assert.equal(own.length, 1);
  assert.match(own[0].moment_key, /^due:me:/, "a Thing I hold myself is a personal due, not an owner follow-up");
});

test("CUP-001: one row per Thing, chosen by priority then newest; overall order is priority then newest", async () => {
  const id = await toss(owner, "Many moments", holder, { due: new Date(Date.now() + 3_600_000).toISOString(), dueHasTime: true });
  await seedNudge(id, "2 hours");
  const newest = await seedNudge(id, "30 minutes");
  await seedGhost(holder.id, id);
  const rows = await forThing(holder, id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].moment_key, `nudge:${newest}`);
  const all = await moments(holder);
  const rank = { nudge: 1, snooze_ended: 2, ghost: 3, follow_up: 4 };
  for (let i = 1; i < all.length; i += 1) {
    const a = all[i - 1];
    const b = all[i];
    assert.ok(rank[a.kind] < rank[b.kind] || (rank[a.kind] === rank[b.kind] && a.occurred_at >= b.occurred_at), `order at ${i}`);
  }
  assert.equal(new Set(all.map((m) => m.thing_id)).size, all.length, "no Thing appears twice");
});

test("CUP-002: list_catchup_moments and surface_catchup_moment raise 'not authenticated' without a session", async () => {
  for (const sql of ["SELECT * FROM public.list_catchup_moments()", "SELECT public.surface_catchup_moment('nudge:x')"]) {
    const r = await h.probe("service", (s) => s.query(sql));
    assert.equal(r.ok, false, `${sql} without a session`);
    assert.match(r.error.message, /not authenticated/);
  }
});

test("CUP-002: anon cannot execute list_catchup_moments or surface_catchup_moment", async () => {
  for (const sql of ["SELECT * FROM public.list_catchup_moments()", "SELECT public.surface_catchup_moment('nudge:x')"]) {
    const r = await h.probe("anon", (s) => s.query(sql));
    assert.equal(r.ok, false);
    assert.match(r.error.message, /permission denied/);
  }
  const grants = await h.asAdmin((s) =>
    s.query("SELECT p.proname, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('list_catchup_moments','surface_catchup_moment')"));
  assert.equal(grants.length, 2);
  for (const g of grants) assert.equal(g.anon, false, `${g.proname} anon EXECUTE`);
});

test("CUP-003: surface_catchup_moment stores a receipt once and the moment stops surfacing", async () => {
  const id = await toss(owner, "Surface once", holder);
  await seedNudge(id, "10 minutes");
  const [m] = await forThing(holder, id);
  assert.ok(m, "setup: the nudge surfaces");
  await call(holder, "SELECT public.surface_catchup_moment($1)", [m.moment_key]);
  await call(holder, "SELECT public.surface_catchup_moment($1)", [m.moment_key]);
  assert.equal((await receipts(holder.id)).filter((r) => r.moment_key === m.moment_key).length, 1);
  assert.deepEqual(await forThing(holder, id), []);
});

test("CUP-003: a snooze key stamps woke_at on the caller's snooze row only", async () => {
  const id = await toss(owner, "Wake the snooze", holder);
  const mine = await seedSnooze(holder.id, id, "5 minutes");
  const theirs = await seedSnooze(owner.id, id, "5 minutes");
  const [m] = await forThing(holder, id);
  assert.equal(m?.kind, "snooze_ended");
  await call(holder, "SELECT public.surface_catchup_moment($1)", [m.moment_key]);
  const woke = await h.asAdmin((s) => s.query("SELECT id, woke_at FROM public.thing_snooze WHERE thing_id = $1", [id]));
  assert.ok(woke.find((r) => r.id === mine).woke_at instanceof Date);
  assert.equal(woke.find((r) => r.id === theirs).woke_at, null);
  // A crafted key with another person's snooze id does not wake their row.
  await call(holder, "SELECT public.surface_catchup_moment($1)", [`snooze:${theirs}:1`]);
  assert.equal((await h.asAdmin((s) => s.one("SELECT woke_at FROM public.thing_snooze WHERE id = $1", [theirs]))).woke_at, null);
});

test("CUP-003: an empty key is ignored", async () => {
  const before = (await receipts(outsider.id)).length;
  for (const key of ["", "   ", null]) await call(outsider, "SELECT public.surface_catchup_moment($1)", [key]);
  assert.equal((await receipts(outsider.id)).length, before);
});

test("CUP-003: receipts are readable only by their owner and cannot be written directly", async () => {
  await call(holder, "SELECT public.surface_catchup_moment('nudge:cup-003-privacy')");
  const own = await h.asUser(holder.id, (s) => s.value("SELECT count(*)::int FROM public.catchup_receipts WHERE moment_key = 'nudge:cup-003-privacy'"));
  assert.equal(own, 1);
  for (const user of [owner, outsider]) {
    const seen = await h.asUser(user.id, (s) => s.value("SELECT count(*)::int FROM public.catchup_receipts WHERE profile_id = $1", [holder.id]));
    assert.equal(seen, 0, `${user.name} cannot read the holder's receipts`);
  }
  const ins = await h.probe({ user: outsider.id }, (s) => s.run("INSERT INTO public.catchup_receipts (profile_id, moment_key) VALUES ($1, 'nudge:forged')", [holder.id]));
  assert.equal(ins.ok, false, "a forged receipt insert is refused");
  const del = await h.probe({ user: holder.id }, (s) => s.run("DELETE FROM public.catchup_receipts WHERE profile_id = $1", [holder.id]));
  assert.ok(!del.ok || del.result.affectedRows === 0, "receipts cannot be deleted directly");
});

test("CUP-022: a nudge I received stops surfacing once the Thing is reassigned away from me", async () => {
  const id = await toss(owner, "Nudge then handoff", holder);
  await call(owner, "SELECT public.nudge_thing($1, 'quiet', NULL)", [id]);
  assert.equal((await forThing(holder, id))[0]?.kind, "nudge", "setup: the nudge surfaces");
  await call(owner, "SELECT public.reassign_thing($1, $2)", [id, next.actorId]);
  assert.equal(await h.asUser(holder.id, (s) => s.value("SELECT count(*)::int FROM public.things WHERE id = $1", [id])), 0, "setup: the old holder can no longer see the Thing");
  assert.deepEqual(await forThing(holder, id), []);
});
