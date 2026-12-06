import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";

// The generated Supabase types do not know `profiles.cover_url` yet (migration
// 20261206120000_profile_cover_upload) and must not be hand-edited. Narrow escape hatch.
type CoverResult = { data: unknown; error: { message: string } | null };
type CoverBuilder = PromiseLike<CoverResult> & {
  select(columns: string): CoverBuilder;
  eq(column: string, value: string): CoverBuilder;
  maybeSingle(): CoverBuilder;
};
const profilesTable = () => (supabase as unknown as { from(table: string): CoverBuilder }).from("profiles");

/**
 * The cover photo the person uploaded (from the mobile app), or null for the preset theme.
 * Read on its own and treated as optional: a database without the column, or any error,
 * simply keeps the theme.
 */
export function useProfileCover() {
  const { user } = useSession();
  const enabled = Boolean(user?.id) && user?.app_metadata?.provider !== "demo";
  return useQuery({
    queryKey: ["profile-cover", user?.id ?? "none"],
    enabled,
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await profilesTable().select("cover_url").eq("id", user!.id).maybeSingle();
      if (error) return null;
      const url = (data as { cover_url?: unknown } | null)?.cover_url;
      return typeof url === "string" && url.length > 0 ? url : null;
    },
    staleTime: 15_000,
  });
}
