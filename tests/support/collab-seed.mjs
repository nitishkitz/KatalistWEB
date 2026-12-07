// Seeding helpers for the catalogue-03 backend tests (tests/unit/backend/collab-*.test.mjs).
// Everything runs against the in-memory PGlite harness (tests/support/supabase-rls-harness.mjs).

/** Records an accepted Team connection between two profiles (as postgres). */
export function connect(h, a, b) {
  const [x, y] = [a.id ?? a, b.id ?? b].sort();
  return h.asAdmin((s) =>
    s.query(
      "INSERT INTO katalist_priv.team_connections (profile_a_id, profile_b_id, created_by_profile_id) VALUES ($1, $2, $1) ON CONFLICT DO NOTHING",
      [x, y],
    ),
  );
}

/** Records a block from blocker to blocked (as postgres). */
export function block(h, blocker, blocked) {
  return h.asAdmin((s) =>
    s.query("INSERT INTO katalist_priv.connection_blocks (blocker_profile_id, blocked_profile_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [
      blocker.id ?? blocker,
      blocked.id ?? blocked,
    ]),
  );
}

/** Creates a plain List as the owner through create_list and returns its id. */
export function createList(h, owner, name = "Shared List", context = "work") {
  return h.asUser(owner.id, (s) => s.value("SELECT (public.create_list($1, $2::context_kind, NULL, NULL)).id", [name, context]));
}

/** Adds a member row as postgres, bypassing the RPCs (for seeding only). */
export function addMember(h, listId, person, role = "collaborator", addedBy = null) {
  return h.asAdmin((s) =>
    s.query(
      "INSERT INTO public.list_members (list_id, profile_id, role, added_by_profile_id) VALUES ($1, $2, $3::list_role, $4) ON CONFLICT (list_id, profile_id) DO UPDATE SET role = EXCLUDED.role",
      [listId, person.id ?? person, role, addedBy],
    ),
  );
}

/** Inserts a chat message as postgres and returns its id. */
export function seedMessage(h, listId, author, body = "hello", extra = {}) {
  const kind = extra.kind ?? "message";
  return h.asAdmin((s) =>
    s.value("INSERT INTO public.list_messages (list_id, author_profile_id, body, kind) VALUES ($1, $2, $3, $4) RETURNING id", [listId, author.id ?? author, body, kind]),
  );
}

/** Inserts a Thing owned and held by `owner` (optionally in a List) as postgres. */
export function seedThing(h, owner, { listId = null, title = "A Thing", assignee = null } = {}) {
  const holder = assignee ?? owner;
  return h.asAdmin((s) =>
    s.value(
      "INSERT INTO public.things (title, creator_actor_id, owner_actor_id, current_assignee_actor_id, list_id, context) VALUES ($1, $2, $2, $3, $4, 'work') RETURNING id",
      [title, owner.actorId, holder.actorId, listId],
    ),
  );
}

/** A Bucket for `owner`, created through create_bucket. */
export function createBucket(h, owner, name, context = "work") {
  return h.asUser(owner.id, (s) => s.value("SELECT (public.create_bucket($1, $2::context_kind)).id", [name, context]));
}

/** Postgres error text of a probe that is expected to fail ("" when it succeeded). */
export function errorOf(result) {
  return result.ok ? "" : String(result.error?.message ?? result.error);
}
