// Catalogue 07 section S4 (XC-SQL): database functions, triggers and tables that the completeness sweep
// found unnamed in catalogues 01 to 06. In-memory PGlite only (tests/support/supabase-rls-harness.mjs).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness, randomUuid } from "../../support/supabase-rls-harness.mjs";

let h, asha, bina, chen;
let L, thingId;
const errorOf = (r) => (r.ok ? "" : String(r.error?.message ?? r.error));

before(async () => {
  h = await createHarness();
  asha = await h.createUser("Asha Owner", { phone: "+919000000701" });
  bina = await h.createUser("Bina Friend", { phone: "+919000000702" });
  chen = await h.createUser("Chen Outsider", { phone: "+919000000703" });
  L = await h.asUser(asha.id, (s) => s.value("SELECT (public.create_list('Sweep List', 'work'::context_kind, NULL, NULL)).id"));
  thingId = await h.asAdmin((s) =>
    s.value(
      "INSERT INTO public.things (title, creator_actor_id, owner_actor_id, current_assignee_actor_id, list_id, context) VALUES ('Private plan', $1, $1, $1, $2, 'work') RETURNING id",
      [asha.actorId, L],
    ),
  );
});
after(async () => {
  await h?.close();
});

// ── XC-SQL-001: immutability triggers hold even for postgres ───────────────
const immutables = [
  ["enforce_actor_immutability", () => ["UPDATE public.actors SET profile_id = $2 WHERE id = $1", [asha.actorId, bina.id]], /profile_id is immutable/],
  ["enforce_thing_immutability", () => ["UPDATE public.things SET creator_actor_id = $2 WHERE id = $1", [thingId, bina.actorId]], /creator_actor_id is immutable/],
  ["enforce_list_immutability", () => ["UPDATE public.lists SET context = 'home' WHERE id = $1", [L]], /context cannot change/],
  ["enforce_assignment_immutability", () => ["DELETE FROM public.thing_assignments WHERE thing_id = $1", [thingId]], /cannot be deleted/, true],
];
for (const [name, build, pattern, needsRow] of immutables) {
  test(`XC-SQL-001: ${name} refuses an identity change even as postgres`, async () => {
    if (needsRow) {
      const n = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.thing_assignments WHERE thing_id = $1", [thingId]));
      if (n === 0) {
        await h.asAdmin((s) =>
          s.query("INSERT INTO public.thing_assignments (thing_id, assignee_actor_id, assigned_by_actor_id) VALUES ($1, $2, $2)", [thingId, asha.actorId]),
        );
      }
    }
    const [sql, params] = build();
    const r = await h.probe("admin", (s) => s.run(sql, params));
    assert.equal(r.ok, false, `${name} let the change through`);
    assert.match(errorOf(r), pattern);
  });
}

test("XC-SQL-001: enforce_bucket_immutability refuses a Bucket transfer", async () => {
  const bucket = await h.asUser(asha.id, (s) => s.value("SELECT (public.create_bucket('Mine', 'work'::context_kind)).id"));
  const r = await h.probe("admin", (s) => s.run("UPDATE public.buckets SET owner_profile_id = $2 WHERE id = $1", [bucket, bina.id]));
  assert.equal(r.ok, false);
  assert.match(errorOf(r), /cannot be transferred/);
});

test("XC-SQL-001: enforce_list_message_immutability refuses a change of author", async () => {
  const msg = await h.asAdmin((s) => s.value("INSERT INTO public.list_messages (list_id, author_profile_id, body) VALUES ($1, $2, 'hi') RETURNING id", [L, asha.id]));
  const r = await h.probe("admin", (s) => s.run("UPDATE public.list_messages SET author_profile_id = $2 WHERE id = $1", [msg, bina.id]));
  assert.equal(r.ok, false);
  assert.match(errorOf(r), /cannot change its List, author or creation time/);
});

test("XC-SQL-001: enforce_notification_immutability lets only the read state change", async () => {
  const n = await h.asAdmin((s) =>
    s.value("INSERT INTO public.notifications (profile_id, kind, title, body) VALUES ($1, 'mention', 'Hello', 'Body') RETURNING id", [asha.id]),
  );
  const retitle = await h.probe("admin", (s) => s.run("UPDATE public.notifications SET title = 'Changed' WHERE id = $1", [n]));
  assert.equal(retitle.ok, false);
  assert.match(errorOf(retitle), /only the read state/);
  const read = await h.asUser(asha.id, (s) => s.value("SELECT public.mark_notification_read($1)", [n]).then(() => true).catch(() => false));
  assert.equal(read, true, "marking read still works");
});

// ── XC-SQL-003 / 004 ───────────────────────────────────────────────────────
test("XC-SQL-003: forbid_owner_membership keeps the List Owner out of list_members", async () => {
  const r = await h.probe("admin", (s) =>
    s.run("INSERT INTO public.list_members (list_id, profile_id, role, added_by_profile_id) VALUES ($1, $2, 'collaborator', $2)", [L, asha.id]),
  );
  assert.equal(r.ok, false);
  assert.match(errorOf(r), /List Owner is not a member row/);
});

test("XC-SQL-004: prune_call_signals deletes signals older than 10 minutes when a new one arrives", async () => {
  const r = await h.probe("admin", async (s) => {
    await s.run(
      "INSERT INTO public.call_signals (list_id, from_profile, from_session, to_profile, kind, created_at) VALUES ($1, $2, 's1', $3, 'ice', now() - interval '11 minutes')",
      [L, asha.id, bina.id],
    );
    await s.run("INSERT INTO public.call_signals (list_id, from_profile, from_session, to_profile, kind) VALUES ($1, $2, 's1', $3, 'ice')", [L, asha.id, bina.id]);
    return s.query("SELECT created_at > now() - interval '10 minutes' AS fresh FROM public.call_signals WHERE list_id = $1", [L]);
  });
  assert.equal(r.ok, true, errorOf(r));
  assert.deepEqual(r.result.map((x) => x.fresh), [true], "only the fresh signal is left");
});

// ── XC-SQL-013 / 015 / 017: grants ─────────────────────────────────────────
test("XC-SQL-013: every code_activity_server_* function is refused to authenticated and anon", async () => {
  const rows = await h.asAdmin((s) =>
    s.query(`SELECT p.proname,
        bool_or(has_function_privilege('authenticated', p.oid, 'EXECUTE')) AS authd,
        bool_or(has_function_privilege('anon', p.oid, 'EXECUTE')) AS anon
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname LIKE 'code\\_activity\\_server\\_%' GROUP BY 1 ORDER BY 1`),
  );
  assert.ok(rows.length >= 18, `expected the 18+ server functions, found ${rows.length}`);
  assert.deepEqual(rows.filter((r) => r.authd || r.anon).map((r) => r.proname), []);
});

test("XC-SQL-015: anon cannot execute any katalist_priv function", async () => {
  const rows = await h.asAdmin((s) =>
    s.query(`SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'katalist_priv'
        AND has_function_privilege('anon', p.oid, 'EXECUTE') AND has_schema_privilege('anon', n.oid, 'USAGE')`),
  );
  assert.deepEqual(rows.map((r) => r.proname), []);
});

test("XC-SQL-017: notification_delivery_status is not executable by a signed-in user", async () => {
  const r = await h.probe({ user: chen.id }, (s) => s.query("SELECT * FROM public.notification_delivery_status($1)", [randomUuid()]));
  assert.equal(r.ok, false, "a signed-in user could read delivery status by id");
});

test("XC-SQL-017: get_thing_list_label and list_thing_attachments return nothing for a Thing the caller cannot see", async () => {
  const label = await h.asUser(chen.id, (s) => s.query("SELECT * FROM public.get_thing_list_label($1)", [thingId]));
  assert.deepEqual(label, []);
  const files = await h.asUser(chen.id, (s) => s.query("SELECT * FROM public.list_thing_attachments($1)", [thingId]));
  assert.deepEqual(files, []);
  const own = await h.asUser(asha.id, (s) => s.query("SELECT list_name FROM public.get_thing_list_label($1)", [thingId]));
  assert.deepEqual(own.map((r) => r.list_name), ["Sweep List"], "control: the owner sees the label");
});

// ── XC-SQL-014: team request and invitation lists are private ──────────────
test("XC-SQL-014: list_team_requests shows a pending request only to its sender and recipient", async () => {
  const sent = await h.probe({ user: asha.id }, (s) => s.query("SELECT public.request_team_connection($1)", [bina.id]));
  if (!sent.ok) {
    // Requests need a prior relationship in some versions; seed the row directly instead.
    await h.asAdmin((s) =>
      s.query(
        "INSERT INTO katalist_priv.team_requests (sender_profile_id, recipient_profile_id, status, expires_at) VALUES ($1, $2, 'pending', now() + interval '7 days')",
        [asha.id, bina.id],
      ),
    );
  } else {
    await h.asUser(asha.id, (s) => s.query("SELECT public.request_team_connection($1)", [bina.id]));
  }
  const forAsha = await h.asUser(asha.id, (s) => s.query("SELECT * FROM public.list_team_requests()"));
  const forBina = await h.asUser(bina.id, (s) => s.query("SELECT * FROM public.list_team_requests()"));
  const forChen = await h.asUser(chen.id, (s) => s.query("SELECT * FROM public.list_team_requests()"));
  assert.equal(forAsha.length, 1, "sender sees it");
  assert.equal(forBina.length, 1, "recipient sees it");
  assert.equal(forChen.length, 0, "an outsider sees nothing");
});

test("XC-SQL-014: list_team_invitations needs a session and shows only the caller's own invitations", async () => {
  const anon = await h.probe("anon", (s) => s.query("SELECT * FROM public.list_team_invitations()"));
  assert.equal(anon.ok, false);
  const chenRows = await h.asUser(chen.id, (s) => s.query("SELECT * FROM public.list_team_invitations()"));
  assert.deepEqual(chenRows, []);
});

// ── XC-SQL-016: helpers answer for the caller only ─────────────────────────
test("XC-SQL-016: is_current_assignee and is_shredded answer for the caller, not for others", async () => {
  const mine = await h.asUser(asha.id, (s) => s.value("SELECT katalist_priv.is_current_assignee($1)", [thingId]));
  const theirs = await h.asUser(bina.id, (s) => s.value("SELECT katalist_priv.is_current_assignee($1)", [thingId]));
  assert.equal(mine, true);
  assert.equal(theirs, false);
  await h.asAdmin((s) =>
    s.query(
      "INSERT INTO public.profile_object_state (profile_id, object_type, object_id, shredded_at) VALUES ($1, 'thing', $2, now()) ON CONFLICT DO NOTHING",
      [asha.id, thingId],
    ),
  );
  // is_shredded is internal (not executable by authenticated); call it as postgres with each caller's JWT.
  const asCaller = (who) => h.as({ user: who.id, role: "postgres" }, (s) => s.value("SELECT katalist_priv.is_shredded('thing', $1)", [thingId]));
  const shredAsha = await asCaller(asha);
  const shredBina = await asCaller(bina);
  assert.equal(shredAsha, true, "Asha shredded it for herself");
  assert.equal(shredBina, false, "Shred is per person");
});

// ── XC-SQL-020: coey_check_dismissals ──────────────────────────────────────
test("XC-SQL-020: coey_check_dismissals is written only through record_check_dismissal and each person reads only their own rows", async () => {
  const first = await h.asUser(asha.id, (s) => s.value("SELECT public.record_check_dismissal('DueSoon')"));
  const second = await h.asUser(asha.id, (s) => s.value("SELECT public.record_check_dismissal('DueSoon')"));
  assert.equal(first, 1);
  assert.equal(second, 2);
  const other = await h.asUser(bina.id, (s) => s.value("SELECT public.record_check_dismissal('DueSoon')"));
  assert.equal(other, 1, "counts are per person");
  // SELECT is granted with an owner-only policy ("own dismissals"); writes go only through the RPC.
  const seenByBina = await h.asUser(bina.id, (s) => s.query("SELECT profile_id, count FROM public.coey_check_dismissals"));
  assert.deepEqual(seenByBina.map((r) => r.profile_id), [bina.id], "each person reads only their own dismissals");
  const write = await h.probe({ user: bina.id }, (s) => s.run("UPDATE public.coey_check_dismissals SET count = 0"));
  assert.ok(!write.ok || write.result.affectedRows === 0, "direct writes are refused");
});

// ── XC-SQL-011: design_links_on_thing_list_change ──────────────────────────
// validate_thing_transition refuses every list_id change ("moving a Thing between Lists is not
// supported"), so the cleanup trigger cannot fire today. The test pins both halves: the move is
// refused, and the design link stays attached to the Thing on its own List.
test("XC-SQL-011: a Thing cannot change List, so design_links_on_thing_list_change never orphans its design link", async () => {
  const r = await h.probe("admin", async (s) => {
    const L2 = (await s.one("INSERT INTO public.lists (name, context, owner_profile_id) SELECT 'Second List', 'work', owner_profile_id FROM public.lists WHERE id = $1 RETURNING id", [L])).id;
    const res = (
      await s.one("INSERT INTO public.design_resources (list_id, original_url, title) VALUES ($1, $2, 'Checkout') RETURNING id", [
        L,
        "https://www.figma.com/design/AbCdEf123456/Checkout?node-id=1-2",
      ])
    ).id;
    await s.run("INSERT INTO public.design_thing_links (resource_id, thing_id, list_id) VALUES ($1, $2, $3)", [res, thingId, L]);
    let moveError = "";
    await s.exec("SAVEPOINT move_attempt");
    try {
      await s.run("UPDATE public.things SET list_id = $2 WHERE id = $1", [thingId, L2]);
    } catch (e) {
      moveError = String(e?.message ?? e);
      await s.exec("ROLLBACK TO SAVEPOINT move_attempt");
    }
    const links = await s.value("SELECT count(*)::int FROM public.design_thing_links WHERE thing_id = $1 AND list_id = $2", [thingId, L]);
    const trigger = await s.value("SELECT count(*)::int FROM pg_trigger WHERE tgname = 'trg_things_design_links_list_change'");
    return { moveError, links, trigger };
  });
  assert.equal(r.ok, true, errorOf(r));
  assert.match(r.result.moveError, /moving a Thing between Lists is not supported/);
  assert.equal(r.result.links, 1);
  assert.equal(r.result.trigger, 1, "the cleanup trigger is still installed for a future List move");
});
