// Catalogue 07 "decision needed" rows, database half (EDIT-001, EDIT-019, ACCT-001..004 / SET-011).
// Each test records what the database allows TODAY, so the decision starts from a tested baseline; it
// passes unless today's behaviour is unsafe. Related intended-behaviour tests: xc-edit-delete-sql.test.mjs.
// In-memory PGlite with every migration (tests/support/supabase-rls-harness.mjs); never a hosted database.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";

let h, owner, collab, viewer, outsider;
let L;

const errorOf = (r) => (r.ok ? "" : String(r.error?.message ?? r.error));
const changed = (r) => (r.ok ? r.result.affectedRows : 0);

async function addMember(listId, person, role) {
  await h.asAdmin((s) =>
    s.query(
      "INSERT INTO public.list_members (list_id, profile_id, role, added_by_profile_id) VALUES ($1, $2, $3::list_role, $4) ON CONFLICT (list_id, profile_id) DO UPDATE SET role = EXCLUDED.role",
      [listId, person.id, role, owner.id],
    ),
  );
}
const seedMessage = (listId, author, body) =>
  h.asAdmin((s) => s.value("INSERT INTO public.list_messages (list_id, author_profile_id, body) VALUES ($1, $2, $3) RETURNING id", [listId, author.id, body]));
const seedThing = (listId) =>
  h.asAdmin((s) =>
    s.value(
      "INSERT INTO public.things (title, creator_actor_id, owner_actor_id, current_assignee_actor_id, list_id, context) VALUES ('Decision baseline', $1, $1, $1, $2, 'work') RETURNING id",
      [owner.actorId, listId],
    ),
  );
const seedComment = (thingId, author, body) =>
  h.asAdmin((s) => s.value("INSERT INTO public.thing_comments (thing_id, author_actor_id, body) VALUES ($1, $2, $3) RETURNING id", [thingId, author.actorId, body]));
const newList = (name) => h.asUser(owner.id, (s) => s.value("SELECT (public.create_list($1, 'work'::context_kind, NULL, NULL)).id", [name]));

before(async () => {
  h = await createHarness();
  owner = await h.createUser("Olga Owner");
  collab = await h.createUser("Cyrus Collab");
  viewer = await h.createUser("Vera Viewer");
  outsider = await h.createUser("Otto Outsider");
  L = await newList("Clinic rollout");
  await addMember(L, collab, "collaborator");
  await addMember(L, viewer, "view_only");
});
after(async () => {
  await h?.close();
});

// ── XC-EDIT-001 ─────────────────────────────────────────────────────────────
// Detailed per-role cases: xc-edit-delete-sql.test.mjs XC-EDIT-002..005 (messages) and XC-EDIT-007..011 (comments).
test("XC-EDIT-001 (decision needed, current behaviour): only the author can change their own message or comment; comments have no DELETE path at all", async () => {
  const msg = await seedMessage(L, collab, "Meet at 3");
  const thingId = await seedThing(L);
  const comment = await seedComment(thingId, collab, "Draft is ready");

  // The author: message body edit and hard delete both work today; comment body edit works, DELETE does nothing.
  const own = await h.probe({ user: collab.id }, async (s) => ({
    msgEdit: (await s.run("UPDATE public.list_messages SET body = 'Meet at 4' WHERE id = $1", [msg])).affectedRows,
    commentEdit: (await s.run("UPDATE public.thing_comments SET body = 'Draft v2' WHERE id = $1", [comment])).affectedRows,
    commentDelete: (await s.run("DELETE FROM public.thing_comments WHERE id = $1", [comment])).affectedRows,
    msgDelete: (await s.run("DELETE FROM public.list_messages WHERE id = $1", [msg])).affectedRows,
  }));
  assert.equal(own.ok, true, errorOf(own));
  assert.deepEqual(own.result, { msgEdit: 1, commentEdit: 1, commentDelete: 0, msgDelete: 1 }, "today: author may edit both and hard-delete a message, never hard-delete a comment");

  // Everybody else (List owner, view-only member, outsider, anon) is refused on both.
  for (const who of [owner, viewer, outsider, "anon"]) {
    const actor = who === "anon" ? "anon" : { user: who.id };
    const name = who === "anon" ? "anon" : who.name;
    const r = await h.probe(actor, async (s) => {
      const out = {};
      for (const [k, sql, id] of [
        ["msgEdit", "UPDATE public.list_messages SET body = 'hijacked' WHERE id = $1", msg],
        ["msgDelete", "DELETE FROM public.list_messages WHERE id = $1", msg],
        ["commentEdit", "UPDATE public.thing_comments SET body = 'hijacked' WHERE id = $1", comment],
        ["commentDelete", "DELETE FROM public.thing_comments WHERE id = $1", comment],
      ]) {
        try {
          out[k] = (await s.run(sql, [id])).affectedRows;
        } catch {
          out[k] = "refused";
        }
        if (out[k] === "refused") break; // an error aborts the probe transaction; the remaining rows stay unchanged
      }
      return out;
    });
    const values = r.ok ? Object.values(r.result) : ["refused"];
    assert.ok(values.every((v) => v === 0 || v === "refused"), `${name} changed someone else's message or comment: ${JSON.stringify(r.ok ? r.result : errorOf(r))}`);
  }
  const rows = await h.asAdmin((s) =>
    s.one("SELECT (SELECT body FROM public.list_messages WHERE id = $1) AS msg, (SELECT body FROM public.thing_comments WHERE id = $2) AS comment", [msg, comment]),
  );
  assert.deepEqual(rows, { msg: "Meet at 3", comment: "Draft is ready" }, "probes rolled back; nobody else changed anything");
});

// ── XC-EDIT-019 ─────────────────────────────────────────────────────────────
test("XC-EDIT-019 (decision needed, current behaviour): collaborator, view-only member, outsider and anon cannot archive or delete a List", async () => {
  for (const who of [collab, viewer, outsider, "anon"]) {
    const actor = who === "anon" ? "anon" : { user: who.id };
    const name = who === "anon" ? "anon" : who.name;
    const archive = await h.probe(actor, (s) => s.run("UPDATE public.lists SET archived_at = now() WHERE id = $1", [L]));
    assert.equal(changed(archive), 0, `${name} archived the List`);
    const del = await h.probe(actor, (s) => s.run("DELETE FROM public.lists WHERE id = $1", [L]));
    assert.equal(changed(del), 0, `${name} deleted the List`);
  }
  const live = await h.asAdmin((s) => s.value("SELECT archived_at IS NULL FROM public.lists WHERE id = $1", [L]));
  assert.equal(live, true);
});

test("XC-EDIT-019 (decision needed, current behaviour): the owner can set archived_at by a direct table UPDATE (no app control), but cannot DELETE the List", async () => {
  const mine = await newList("Owner archive probe");
  await addMember(mine, collab, "collaborator");
  const r = await h.probe({ user: owner.id }, async (s) => ({
    archived: (await s.run("UPDATE public.lists SET archived_at = now() WHERE id = $1", [mine])).affectedRows,
    deleted: (await s.run("DELETE FROM public.lists WHERE id = $1", [mine])).affectedRows,
  }));
  assert.equal(r.ok, true, errorOf(r));
  assert.deepEqual(r.result, { archived: 1, deleted: 0 }, "today: owner UPDATE of archived_at is allowed by the 'lists updated by owner' policy; no DELETE policy");
  // There is no archive or delete RPC for Lists either.
  const fns = await h.asAdmin((s) =>
    s.query("SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname ~* '(archive|delete|remove|close)_?(my_)?list$'"),
  );
  assert.deepEqual(fns, [], `a List archive/delete RPC exists: ${JSON.stringify(fns)}`);
});

// ── XC-ACCT-001..004 / XC-SET-011 ───────────────────────────────────────────
test("XC-ACCT-001 / XC-ACCT-002 / XC-ACCT-003 / XC-ACCT-004 / XC-SET-011 (decision needed, current behaviour): no account-deletion or data-export function is callable by a client", async () => {
  const fns = await h.asAdmin((s) =>
    s.query(`
      SELECT n.nspname || '.' || p.proname AS fn,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
             has_function_privilege('anon', p.oid, 'EXECUTE') AS anon
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
         AND (p.proname ~* '(delete|remove|close|deactivate|erase|purge|forget|anonymi[sz]e)_?(my_)?(account|profile|user|me|actor|data)'
              OR p.proname ~* '(^|_)export(_|$)' OR p.proname ~* '(my_data|gdpr|download_my)')`),
  );
  const callable = fns.filter((f) => f.authenticated || f.anon);
  assert.deepEqual(callable, [], `a client can call an account-deletion or export function: ${JSON.stringify(callable)}`);
  // Nor does any client-callable function delete profiles, actors or auth.users rows. (enforce_device_limit and
  // revoke_my_session delete auth.sessions rows, which is session control, not account deletion.)
  const deleters = await h.asAdmin((s) =>
    s.query(`
      SELECT n.nspname || '.' || p.proname AS fn
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
         AND (has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE'))
         AND p.prosrc ~* 'delete\\s+from\\s+(public\\.)?(profiles|actors)\\M|delete\\s+from\\s+auth\\.users\\M|update\\s+auth\\.users\\M'`),
  );
  assert.deepEqual(deleters, [], `a client-callable function deletes identity rows: ${JSON.stringify(deleters)}`);
  const control = await h.asAdmin((s) =>
    s.query(`SELECT p.proname FROM pg_proc p WHERE p.prosrc ~* 'delete\\s+from\\s+(public\\.)?(profiles|actors)\\M|delete\\s+from\\s+auth\\.users\\M|update\\s+auth\\.users\\M'`),
  );
  assert.ok(control.some((r) => r.proname === "test_bridge_cleanup"), "control: the pattern finds the service-only katalist_priv.test_bridge_cleanup");
});

test("XC-ACCT-001 / XC-ACCT-003 (decision needed, current behaviour): a signed-in person cannot delete their own profile, actor or auth user, and anon cannot delete any", async () => {
  const self = await h.probe({ user: outsider.id }, async (s) => ({
    profile: (await s.run("DELETE FROM public.profiles WHERE id = $1", [outsider.id])).affectedRows,
    actor: (await s.run("DELETE FROM public.actors WHERE id = $1", [outsider.actorId])).affectedRows,
  }));
  assert.equal(self.ok, true, errorOf(self));
  assert.deepEqual(self.result, { profile: 0, actor: 0 }, "RLS has no DELETE policy on profiles or actors");
  const authUser = await h.probe({ user: outsider.id }, (s) => s.run("DELETE FROM auth.users WHERE id = $1", [outsider.id]));
  assert.equal(changed(authUser), 0, "the auth user is untouched");
  const anon = await h.probe("anon", async (s) => ({
    profiles: (await s.run("DELETE FROM public.profiles")).affectedRows,
    actors: (await s.run("DELETE FROM public.actors")).affectedRows,
  }));
  assert.ok(!anon.ok || (anon.result.profiles === 0 && anon.result.actors === 0), `anon deleted identity rows: ${JSON.stringify(anon.result)}`);
  const still = await h.asAdmin((s) =>
    s.one("SELECT (SELECT count(*)::int FROM public.profiles WHERE id = $1) AS p, (SELECT count(*)::int FROM public.actors WHERE id = $2) AS a", [outsider.id, outsider.actorId]),
  );
  assert.deepEqual(still, { p: 1, a: 1 });
});
