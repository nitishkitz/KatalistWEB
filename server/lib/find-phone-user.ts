import type { SupabaseClient, User } from "@supabase/supabase-js";
import { withAuthNetworkRetry } from "./supabase-admin.ts";

const USERS_PER_PAGE = 1_000;
const MAX_USER_PAGES = 100;

/** E.164 for comparison. Spaces, dashes and brackets are dropped and a leading "+" is kept.
 * A bare ten-digit number is an Indian mobile (+91). Anything else is treated as a number that
 * already carries its country code, which is how Supabase Auth stores `phone` (no "+"). */
function normalizeForLookup(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const digits = value.replace(/\D/g, "");
  if (!digits) return null;
  if (value.trim().startsWith("+")) return `+${digits}`;
  if (digits.length === 10) return `+91${digits}`;
  return `+${digits}`;
}

/** Exact match on the normalised E.164 number, never a suffix match. Returns null when no account
 * has the number or when more than one account does, so a number is never guessed.
 *
 * The profile phone field is checked first, but a profile hit never counts when the Auth user's own
 * (verified) phone is a different number: a profile row alone does not prove ownership. A legacy
 * paginated Auth scan covers older accounts whose profile was never filled in. */
export async function findAuthUserByPhone(admin: SupabaseClient, phone: string): Promise<User | null> {
  const target = normalizeForLookup(phone);
  if (!target) return null;

  const profile = await withAuthNetworkRetry(async () => {
    const { data, error } = await admin
      .from("profiles")
      .select("id")
      .eq("phone_e164", target)
      .maybeSingle();
    // PGRST116: more than one row. Ambiguous means no match.
    if (error && error.code !== "PGRST116") throw error;
    return { id: data?.id ?? null, ambiguous: Boolean(error) };
  }, "lookup-profile");
  if (profile.ambiguous) return null;

  const profileId = profile.id;
  if (profileId) {
    const user = await withAuthNetworkRetry(async () => {
      const { data, error } = await admin.auth.admin.getUserById(profileId);
      if (error) throw error;
      return data.user;
    }, "lookup-user");
    // A user whose Auth phone is a different number is never returned. A legacy account with no Auth phone at
    // all keeps matching through its profile; the profile guard now stops anyone from claiming a number there.
    if (user && (!user.phone || normalizeForLookup(user.phone) === target)) return user;
  }

  let found: User | null = null;
  for (let page = 1; page <= MAX_USER_PAGES; page += 1) {
    const data = await withAuthNetworkRetry(async () => {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: USERS_PER_PAGE });
      if (error) throw error;
      return data;
    }, "lookup-legacy-user");
    for (const candidate of data.users) {
      // The Auth phone is authoritative. user_metadata is writable by the account holder, so it
      // counts only for a legacy account that has no Auth phone at all. Every account made by phone
      // sign-in has an Auth phone, so nobody can claim another person's number through metadata.
      const authPhone = normalizeForLookup(candidate.phone);
      const matches = authPhone
        ? authPhone === target
        : normalizeForLookup(candidate.user_metadata?.phone) === target;
      if (!matches) continue;
      if (found && found.id !== candidate.id) return null;
      found = candidate;
    }
    if (data.users.length < USERS_PER_PAGE) return found;
  }

  throw new Error("The account lookup reached its safety limit. Please try again.");
}
