import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";

/**
 * Catalogue 04 · nudge_thing and list_nudgeable_things (20260820133000,
 * 20260909121500). Time rules are tested by seeding timestamps relative to the
 * transaction clock (now()), never by waiting. Triggers are bypassed only while
 * back-dating seed rows.
 */
let h;
let owner;
let holder;
let other;
let outsider;

const connect = async (a, b) => {
  const id = await h.asUser(a.id, (s) => s.value("SELECT (public.send_contact_request($1)).id", [b.id]));
  await h.asUser(b.id, (s) => s.query("SELECT public.respond_contact_request($1, true)", [id]));
};
const toss = (by, title, assignee = null) =>
  h.asUser(by.id, (s) =>
    s.value("SELECT (public.create_thing($1, $2, NULL, 'work', NULL, NULL, NULL, false, NULL)).id", [title, assignee?.actorId ?? null]));
const nudge = (user, id, reason = "quiet", message = null) =>
  h.asUser(user.id, (s) => s.one("SELECT * FROM public.nudge_thing($1, $2::public.nudge_reason, $3)", [id, reason, message]));
const refused = async (user, sql, params, pattern) => {
  const r = await h.probe(user === "anon" ? "anon" : { user: user.id }, (s) => s.query(sql, params));
  assert.equal(r.ok, false, `expected a refusal matching ${pattern}, but the call succeeded`);
  assert.match(r.error.message, pattern);
};
/** Moves seeded timestamps into the past without firing updated_at triggers. */
const backdate = (sql, params) =>
  h.asAdmin(async (s) => {
    await s.query("SET session_replication_role = replica");
    try { await s.query(sql, params); } finally { await s.query("SET session_replication_role = origin"); }
  });
const nudgeable = (user) => h.asUser(user.id, (s) => s.query("SELECT thing_id::text, reason::text, to_actor_id::text FROM public.list_nudgeable_things()"));

before(async () => {
  h = await createHarness();
  owner = await h.createUser("Nudge Owner");
  holder = await h.createUser("Nudge Holder");
  other = await h.createUser("Nudge Other");
  outsider = await h.createUser("Nudge Outsider");
  await connect(owner, holder);
  await connect(owner, other);
});
after(async () => { await h?.close(); });

test("NUDGE-001: the owner nudges the holder: one nudges row, a 'nudged' activity and the stored reason", async () => {
  const id = await toss(owner, "Send the deck", holder);
  const row = await nudge(owner, id, "waiting_for_catch", "  ping  ");
  assert.equal(row.to_actor_id, holder.actorId);
  assert.equal(row.from_actor_id, owner.actorId);
  assert.equal(row.reason, "waiting_for_catch");
  assert.equal(row.message, "ping");
  const logged = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.thing_activity WHERE thing_id = $1 AND event = 'nudged'", [id]));
  assert.equal(logged, 1);
});

test("NUDGE-002: a caller who can see the Thing but does not own it is refused", async () => {
  const id = await toss(owner, "Holder tries to nudge", holder);
  await refused(holder, "SELECT public.nudge_thing($1)", [id], /you don’t have permission to nudge/);
});

test("NUDGE-003: the owner cannot nudge a Thing they hold themselves", async () => {
  const id = await toss(owner, "Self-held");
  await refused(owner, "SELECT public.nudge_thing($1)", [id], /you cannot nudge yourself/);
});

test("NUDGE-004: sorted and cancelled Things cannot be nudged", async () => {
  const sorted = await toss(owner, "Sorted nudge", holder);
  await h.asUser(holder.id, (s) => s.query("SELECT public.catch_thing($1, NULL)", [sorted]));
  await h.asUser(holder.id, (s) => s.query("SELECT public.sort_thing($1)", [sorted]));
  await refused(owner, "SELECT public.nudge_thing($1)", [sorted], /a sorted Thing cannot be nudged/);
  const cancelled = await toss(owner, "Cancelled nudge", holder);
  await h.asUser(owner.id, (s) => s.query("SELECT public.cancel_thing($1, NULL)", [cancelled]));
  await refused(owner, "SELECT public.nudge_thing($1)", [cancelled], /a cancelled Thing cannot be nudged/);
});

test("NUDGE-005: an invisible or unknown Thing is 'Thing not found'; an anonymous caller is refused", async () => {
  const id = await toss(owner, "Hidden from outsider", holder);
  await refused(outsider, "SELECT public.nudge_thing($1)", [id], /Thing not found/);
  await refused(owner, "SELECT public.nudge_thing(gen_random_uuid())", [], /Thing not found/);
  await refused("anon", "SELECT public.nudge_thing($1)", [id], /permission denied|not authenticated/);
});

test("NUDGE-006: a second nudge inside the 120-minute cooldown is refused; after 120 minutes it is allowed", async () => {
  const id = await toss(owner, "Cooldown", holder);
  await nudge(owner, id);
  await refused(owner, "SELECT public.nudge_thing($1)", [id], /you nudged recently — try again later/);
  await backdate("UPDATE public.nudges SET created_at = now() - interval '119 minutes' WHERE thing_id = $1", [id]);
  await refused(owner, "SELECT public.nudge_thing($1)", [id], /you nudged recently/);
  await backdate("UPDATE public.nudges SET created_at = now() - interval '121 minutes' WHERE thing_id = $1", [id]);
  const again = await nudge(owner, id);
  assert.ok(again.id);
});

test("NUDGE-006: the cooldown length comes from app_config nudge_cooldown_minutes", async () => {
  const id = await toss(owner, "Configured cooldown", holder);
  await nudge(owner, id);
  await backdate("UPDATE public.nudges SET created_at = now() - interval '31 minutes' WHERE thing_id = $1", [id]);
  const previous = await h.asAdmin((s) => s.value("SELECT value::text FROM public.app_config WHERE key = 'nudge_cooldown_minutes'"));
  await h.asAdmin((s) => s.query("INSERT INTO public.app_config (key, value) VALUES ('nudge_cooldown_minutes', '30'::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value"));
  try {
    assert.ok((await nudge(owner, id)).id, "a 30-minute cooldown allows a nudge after 31 minutes");
  } finally {
    await h.asAdmin((s) => (previous == null
      ? s.query("DELETE FROM public.app_config WHERE key = 'nudge_cooldown_minutes'")
      : s.query("UPDATE public.app_config SET value = $1::jsonb WHERE key = 'nudge_cooldown_minutes'", [previous])));
  }
});

test("NUDGE-007: after a reassignment the new assignee can be nudged at once (cooldown is per Thing and recipient)", async () => {
  const id = await toss(owner, "Reassigned cooldown", holder);
  await nudge(owner, id);
  await h.asUser(owner.id, (s) => s.query("SELECT public.reassign_thing($1, $2)", [id, other.actorId]));
  const row = await nudge(owner, id);
  assert.equal(row.to_actor_id, other.actorId);
});

test("NUDGE-008: two nudge_thing calls racing for one Thing serialise on a row lock", async () => {
  // PGlite has one connection, so a true race cannot be staged here; the
  // intended guard is a lock on the Thing (or a unique window) inside nudge_thing.
  const src = await h.asAdmin((s) => s.value("SELECT pg_get_functiondef('public.nudge_thing(uuid, public.nudge_reason, text)'::regprocedure)"));
  assert.match(src, /FOR UPDATE|pg_advisory_xact_lock/i, "nudge_thing takes no lock before its cooldown check");
});

test("NUDGE-009: a holder who disconnected from the owner cannot be nudged (D10)", async () => {
  const id = await toss(owner, "Disconnected nudge", holder);
  // Remove the connection only inside the rolled-back probe, so other tests keep it.
  const r = await h.probe({ user: owner.id }, async (s) => {
    await s.query("SET LOCAL ROLE postgres");
    await s.query("DELETE FROM katalist_priv.team_connections WHERE $1::uuid IN (profile_a_id, profile_b_id) AND $2::uuid IN (profile_a_id, profile_b_id)", [owner.id, holder.id]);
    await s.query("SET LOCAL ROLE authenticated");
    return s.query("SELECT public.nudge_thing($1)", [id]);
  });
  assert.equal(r.ok, false, "a disconnected holder was nudged");
});

test("NUDGE-009: a holder who blocked the owner cannot be nudged (D10)", async () => {
  const blocker = await h.createUser("Nudge Blocker");
  await connect(owner, blocker);
  const id = await toss(owner, "Blocked nudge", blocker);
  await h.asUser(blocker.id, (s) => s.query("SELECT public.block_contact($1)", [owner.id]));
  const r = await h.probe({ user: owner.id }, (s) => s.query("SELECT public.nudge_thing($1)", [id]));
  assert.equal(r.ok, false, "a holder who blocked the owner was nudged");
});

test("NUDGE-010: a nudge notifies the assignee with kind 'nudged' and never the owner", async () => {
  const id = await toss(owner, "Notify on nudge", holder);
  await nudge(owner, id);
  const rows = await h.asAdmin((s) => s.query("SELECT profile_id::text AS p FROM public.notifications WHERE thing_id = $1 AND kind = 'nudged'", [id]));
  assert.deepEqual(rows.map((r) => r.p), [holder.id]);
});

test("NUDGE-011: list_nudgeable_things gives waiting_for_catch after 4 h, stale after 48 h and quiet after 18 h", async () => {
  const waiting = await toss(owner, "Waiting 5h", holder);
  const fresh = await toss(owner, "Waiting 1h", holder);
  const stale = await toss(owner, "Caught stale", holder);
  const quiet = await toss(owner, "Caught quiet", holder);
  for (const id of [stale, quiet]) await h.asUser(holder.id, (s) => s.query("SELECT public.catch_thing($1, NULL)", [id]));
  await backdate("UPDATE public.things SET updated_at = now() - interval '5 hours' WHERE id = $1", [waiting]);
  await backdate("UPDATE public.things SET updated_at = now() - interval '1 hour' WHERE id = $1", [fresh]);
  await backdate("UPDATE public.things SET updated_at = now() - interval '49 hours' WHERE id = $1", [stale]);
  await backdate("UPDATE public.things SET updated_at = now() - interval '19 hours' WHERE id = $1", [quiet]);
  const rows = await nudgeable(owner);
  const reason = (id) => rows.find((r) => r.thing_id === id)?.reason;
  assert.equal(reason(waiting), "waiting_for_catch");
  assert.equal(reason(fresh), undefined);
  assert.equal(reason(stale), "stale");
  assert.equal(reason(quiet), "quiet");
  const order = rows.map((r) => r.thing_id).filter((id) => [stale, quiet, waiting].includes(id));
  assert.deepEqual(order, [stale, quiet, waiting], "oldest first");
});

test("NUDGE-011: due within 3 h gives due_soon, two reassignments give repeated_handoff, and a cooled-down Thing is excluded", async () => {
  const due = await h.asUser(owner.id, (s) =>
    s.value("SELECT (public.create_thing('Due soon', $1, NULL, 'work', NULL, NULL, now() + interval '2 hours', true, NULL)).id", [holder.actorId]));
  const handoff = await toss(owner, "Handed off", holder);
  await h.asUser(owner.id, (s) => s.query("SELECT public.reassign_thing($1, $2)", [handoff, other.actorId]));
  await h.asUser(owner.id, (s) => s.query("SELECT public.reassign_thing($1, $2)", [handoff, holder.actorId]));
  const cooled = await toss(owner, "Recently nudged", holder);
  await backdate("UPDATE public.things SET updated_at = now() - interval '5 hours' WHERE id = $1", [cooled]);
  await nudge(owner, cooled);
  const rows = await nudgeable(owner);
  assert.equal(rows.find((r) => r.thing_id === due)?.reason, "due_soon");
  assert.equal(rows.find((r) => r.thing_id === handoff)?.reason, "repeated_handoff");
  assert.equal(rows.find((r) => r.thing_id === cooled), undefined);
});

test("PRIV-010: list_nudgeable_things offers only the caller's own Things, never another owner's", async () => {
  const mine = await toss(owner, "Owner's old Thing", holder);
  await backdate("UPDATE public.things SET updated_at = now() - interval '60 hours' WHERE id = $1", [mine]);
  const forHolder = await nudgeable(holder);
  assert.equal(forHolder.find((r) => r.thing_id === mine), undefined);
  const forOutsider = await nudgeable(outsider);
  assert.equal(forOutsider.length, 0);
  assert.ok((await nudgeable(owner)).some((r) => r.thing_id === mine));
});

test("QUIET-006: a manual nudge is never blocked by the sender's or holder's quiet hours", async () => {
  const id = await toss(owner, "Quiet-hours manual", holder);
  // A 23-hour quiet window covers every hour but one; set it so the current hour is inside it.
  const hour = await h.asAdmin((s) => s.value("SELECT EXTRACT(hour FROM now() AT TIME ZONE 'UTC')::int"));
  for (const p of [owner, holder]) {
    await h.asAdmin((s) => s.query("UPDATE public.profiles SET timezone = 'UTC' WHERE id = $1", [p.id]));
    await h.asAdmin((s) => s.query("INSERT INTO public.notification_prefs (profile_id, quiet_start, quiet_end) VALUES ($1, $2, $3) ON CONFLICT (profile_id) DO UPDATE SET quiet_start = EXCLUDED.quiet_start, quiet_end = EXCLUDED.quiet_end", [p.id, hour, (hour + 23) % 24]));
  }
  assert.equal(await h.asService((s) => s.value("SELECT katalist_priv.in_quiet_hours($1)", [holder.id])), true);
  assert.ok((await nudge(owner, id)).id);
});
