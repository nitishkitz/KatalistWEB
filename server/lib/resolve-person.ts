import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Resolves a personId (actor id, profile id, or - unless `allowNameMatch` is
 * false - a display-name fragment) to a profile id, scoped through whatever
 * client is passed in - a user-scoped client naturally limits results to what
 * that caller can see. Membership writes that add people pass
 * `allowNameMatch: false`: they accept an exact id only.
 */
export async function resolvePersonToProfileId(
  client: SupabaseClient,
  personId: string,
  { allowNameMatch = true }: { allowNameMatch?: boolean } = {},
): Promise<string | null> {
  const { data: actor } = await client.from("actors").select("id, profile_id").eq("id", personId).maybeSingle();
  if (actor?.profile_id) return actor.profile_id;

  const { data: prof } = await client.from("profiles").select("id").eq("id", personId).maybeSingle();
  if (prof?.id) return prof.id;

  if (!allowNameMatch) return null;

  const { data: byName } = await client.from("profiles").select("id").ilike("display_name", `%${personId}%`).limit(1);
  if (byName?.[0]?.id) return byName[0].id;

  return null;
}
