// Shared seeding helpers for tests/unit/backend/*.test.mjs (not a test file itself).
import { createHarness } from "../../support/supabase-rls-harness.mjs";

export { createHarness };

/** A requests, B accepts: an accepted explicit connection. */
export async function connect(h, a, b) {
  const req = await h.asUser(a.id, (s) => s.one("SELECT (send_contact_request($1)).*", [b.id]));
  await h.asUser(b.id, (s) => s.query("SELECT respond_contact_request($1, true)", [req.id]));
}

/**
 * Gives a person a calendar where every day is a working day for the whole day, and no quiet hours, so a manual
 * nudge to them is sent at once whatever the time of day (decision T-20). Uses the real set_my_calendar RPC and
 * clears any notification_prefs row.
 */
export async function openWorkingCalendar(h, user) {
  await h.asUser(user.id, (s) =>
    s.query("SELECT public.set_my_calendar($1::jsonb)", [JSON.stringify({ work_days: [0, 1, 2, 3, 4, 5, 6], work_start: 0, work_end: 1440, home_start: 0, home_end: 1440 })]));
  await h.asAdmin((s) => s.query("DELETE FROM public.notification_prefs WHERE profile_id = $1", [user.id]));
}

/** Owner creates a List; members are inserted directly as postgres (seeding never relies on add_list_member). */
export async function makeList(h, owner, members = [], { name = "Test List", context = "work" } = {}) {
  const id = await h.asUser(owner.id, (s) => s.value("SELECT (create_list($1, $2::context_kind, null, null)).id", [name, context]));
  for (const [member, role] of members) {
    await h.asAdmin((s) =>
      s.query("INSERT INTO public.list_members (list_id, profile_id, role, added_by_profile_id) VALUES ($1, $2, $3::list_role, $4)", [id, member.id, role, owner.id]),
    );
  }
  return id;
}

/** Owner creates a Thing (self-assigned unless assignee given), optionally in a List. */
export async function makeThing(h, owner, { title = "Test Thing", listId = null, assignee = null, pace = "now" } = {}) {
  return h.asUser(owner.id, (s) =>
    s.value("SELECT (create_thing($1, $2, null, null, null, $3::pace, null, false, $4)).id", [title, assignee?.actorId ?? null, pace, listId]),
  );
}

/** Profile + auth user but NO actor row (the state B-04 depends on). */
export async function userWithoutActor(h, name) {
  const u = await h.createUser(name);
  await h.asAdmin((s) => s.exec(`ALTER TABLE public.actors DISABLE TRIGGER USER; DELETE FROM public.actors WHERE profile_id = '${u.id}'; ALTER TABLE public.actors ENABLE TRIGGER USER;`));
  return { ...u, actorId: null };
}

export const errorOf = (r) => (r.ok ? null : r.error?.message ?? String(r.error));
