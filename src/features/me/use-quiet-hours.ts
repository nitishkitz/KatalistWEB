import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { isPreviewSession } from "@/lib/session-mode";
import { getIdentityEpoch, isEpochCurrent } from "@/features/realtime/identity-cache-policy";
import { isMissingSchemaError } from "@/features/lists/chat-schema";

/**
 * Quiet hours: the `public.notification_prefs` row (`quiet_start`, `quiet_end`, whole hours 0–23,
 * read in the profile timezone by `katalist_priv.in_quiet_hours`). No row, or start = end, means
 * no quiet window. The table allows insert and update of your own row but not delete, so "Off" is
 * saved as start = end = 0, exactly as the mobile app does.
 */
export type QuietWindow = { start: number; end: number };

/** The window the switch turns on with: the table defaults. */
export const DEFAULT_QUIET_WINDOW: QuietWindow = { start: 21, end: 8 };

const isHour = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 23;

export function quietWindowFromRow(row: { quiet_start?: unknown; quiet_end?: unknown } | null | undefined): QuietWindow | null {
  if (!row || !isHour(row.quiet_start) || !isHour(row.quiet_end)) return null;
  return row.quiet_start === row.quiet_end ? null : { start: row.quiet_start, end: row.quiet_end };
}

export function quietRow(profileId: string, window: QuietWindow | null) {
  return {
    profile_id: profileId,
    quiet_start: window?.start ?? 0,
    quiet_end: window?.end ?? 0,
    updated_at: new Date().toISOString(),
  };
}

/** "9 pm", "12 am", "12 pm". */
export function formatHour(hour: number): string {
  const suffix = hour < 12 ? "am" : "pm";
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h} ${suffix}`;
}

type QuietState = { window: QuietWindow | null; available: boolean };

export function useQuietHours() {
  const { session, user } = useSession();
  const qc = useQueryClient();
  const live = Boolean(user?.id) && !isPreviewSession(session) && user?.app_metadata?.provider !== "demo";
  const key = ["notification-prefs", user?.id ?? "none"] as const;

  const query = useQuery({
    queryKey: key,
    enabled: live,
    staleTime: 60_000,
    queryFn: async (): Promise<QuietState> => {
      const { data, error } = await supabase.from("notification_prefs")
        .select("quiet_start,quiet_end").eq("profile_id", user!.id).maybeSingle();
      if (error) {
        if (isMissingSchemaError(error)) return { window: null, available: false };
        throw error;
      }
      return { window: quietWindowFromRow(data), available: true };
    },
  });

  const save = useMutation({
    mutationFn: async (window: QuietWindow | null) => {
      if (!user?.id) throw new Error("Sign in to set quiet hours.");
      if (window && (!isHour(window.start) || !isHour(window.end))) throw new Error("Choose whole hours.");
      if (window && window.start === window.end) throw new Error("Choose different start and end hours.");
      const { error } = await supabase.from("notification_prefs")
        .upsert(quietRow(user.id, window), { onConflict: "profile_id" });
      if (error) {
        if (isMissingSchemaError(error)) throw new Error("Quiet hours aren’t available yet.");
        throw error;
      }
      return window;
    },
    onMutate: () => ({ epoch: getIdentityEpoch(qc).epoch }),
    onSuccess: (window, _vars, mutationContext) => {
      if (!isEpochCurrent(qc, mutationContext.epoch)) return;
      qc.setQueryData<QuietState>(key, { window, available: true });
    },
  });

  return {
    live,
    window: query.data?.window ?? null,
    available: query.data?.available ?? true,
    loading: live && query.isLoading,
    error: query.error,
    save: save.mutateAsync,
    saving: save.isPending,
  };
}
