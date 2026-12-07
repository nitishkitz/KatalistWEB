import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { isPreviewSession } from "@/lib/session-mode";
import { getIdentityEpoch, isEpochCurrent } from "@/features/realtime/identity-cache-policy";
import { isMissingSchemaError } from "@/features/lists/chat-schema";

// list_my_blocks / unblock_contact (migration 20261013120000) are not in the generated types.
type LooseRpc = (name: string, params?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
const rpc = (name: string, params?: Record<string, unknown>) => (supabase.rpc as unknown as LooseRpc)(name, params);

export type BlockedPerson = { profileId: string; name: string; blockedAt: string | null };

/** PGRST202: PostgREST cannot find the function, so this database predates blocking. */
const isMissingFunction = (error: unknown) =>
  (error as { code?: unknown } | null)?.code === "PGRST202" || isMissingSchemaError(error);

export function mapBlocks(data: unknown): BlockedPerson[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((row) => {
    const r = row as { profile_id?: unknown; display_name?: unknown; blocked_at?: unknown };
    if (typeof r.profile_id !== "string") return [];
    const name = typeof r.display_name === "string" && r.display_name.trim() ? r.display_name.trim() : "Member";
    return [{ profileId: r.profile_id, name, blockedAt: typeof r.blocked_at === "string" ? r.blocked_at : null }];
  });
}

/** People I have blocked, newest first, and Unblock. */
export function useBlockedPeople() {
  const { session, user } = useSession();
  const qc = useQueryClient();
  const live = Boolean(user?.id) && !isPreviewSession(session) && user?.app_metadata?.provider !== "demo";
  const key = ["my-blocks", user?.id ?? "none"] as const;

  const query = useQuery({
    queryKey: key,
    enabled: live,
    staleTime: 15_000,
    queryFn: async (): Promise<{ people: BlockedPerson[]; available: boolean }> => {
      const { data, error } = await rpc("list_my_blocks");
      if (error) {
        if (isMissingFunction(error)) return { people: [], available: false };
        throw error;
      }
      return { people: mapBlocks(data), available: true };
    },
  });

  const unblock = useMutation({
    mutationFn: async (profileId: string) => {
      const { error } = await rpc("unblock_contact", { p_other_profile_id: profileId });
      if (error) throw error;
      return profileId;
    },
    onMutate: () => ({ epoch: getIdentityEpoch(qc).epoch }),
    onSuccess: (profileId, _vars, mutationContext) => {
      if (!isEpochCurrent(qc, mutationContext.epoch)) return;
      qc.setQueryData<{ people: BlockedPerson[]; available: boolean }>(key, (old) =>
        old ? { ...old, people: old.people.filter((p) => p.profileId !== profileId) } : old);
      void qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: ["hub-contacts"] });
    },
  });

  return {
    live,
    people: query.data?.people ?? [],
    available: query.data?.available ?? true,
    loading: live && query.isLoading,
    error: query.error,
    retry: query.refetch,
    unblock: unblock.mutateAsync,
    unblockingId: unblock.isPending ? unblock.variables : null,
  };
}
