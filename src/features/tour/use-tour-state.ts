import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { isPreviewSession } from "@/lib/session-mode";
import {
  EMPTY_TOUR_STATE,
  loadLocalTourState,
  mergeTourStates,
  parseTourState,
  sameTourState,
  saveLocalTourState,
  type TourState,
} from "./tour-state";

/**
 * Tour progress for the signed-in identity.
 *
 * - localStorage is always written (instant, and the only store for
 *   preview/demo sessions).
 * - `profiles.tour_state` is the cross-device copy for live accounts. If
 *   the column is missing (migration not applied yet) or the read fails,
 *   the hook quietly runs on localStorage alone.
 */
export function useTourState(): {
  state: TourState;
  /** False until we know enough not to offer a tour someone already finished elsewhere. */
  ready: boolean;
  save: (next: TourState, options?: { remote?: boolean }) => void;
} {
  const { session, user } = useSession();
  const identityId = user?.id ?? null;
  const live = Boolean(identityId) && !isPreviewSession(session);

  const [state, setState] = useState<TourState>(EMPTY_TOUR_STATE);
  const [localReady, setLocalReady] = useState(false);
  const remoteBroken = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    if (!identityId || typeof window === "undefined") {
      setLocalReady(false);
      return;
    }
    setState(loadLocalTourState(window.localStorage, identityId));
    setLocalReady(true);
  }, [identityId]);

  const remote = useQuery({
    queryKey: ["tour-state", identityId],
    enabled: live,
    staleTime: Infinity,
    retry: false,
    queryFn: async (): Promise<TourState | null> => {
      const { data, error } = await supabase
        .from("profiles")
        .select("tour_state" as never)
        .eq("id", identityId!)
        .maybeSingle();
      if (error) {
        remoteBroken.current = true;
        return null;
      }
      const raw = (data as { tour_state?: unknown } | null)?.tour_state;
      return raw == null ? null : parseTourState(raw);
    },
  });

  const writeRemote = useCallback(
    (next: TourState) => {
      if (!live || !identityId || remoteBroken.current) return;
      void supabase
        .from("profiles")
        .update({ tour_state: next } as never)
        .eq("id", identityId)
        .then(({ error }) => {
          if (error) remoteBroken.current = true;
        });
    },
    [live, identityId],
  );

  // Fold the database copy in once it arrives; push back anything only the
  // local copy knew (e.g. a legacy onboarding completion).
  useEffect(() => {
    if (!localReady || !identityId || remote.data == null) return;
    const merged = mergeTourStates(stateRef.current, remote.data);
    if (!sameTourState(merged, stateRef.current)) {
      setState(merged);
      saveLocalTourState(window.localStorage, identityId, merged);
    }
    if (!sameTourState(merged, remote.data)) writeRemote(merged);
  }, [remote.data, localReady, identityId, writeRemote]);

  const save = useCallback(
    (next: TourState, options?: { remote?: boolean }) => {
      setState(next);
      if (identityId && typeof window !== "undefined") saveLocalTourState(window.localStorage, identityId, next);
      if (options?.remote !== false) writeRemote(next);
    },
    [identityId, writeRemote],
  );

  const ready = localReady && (!live || remote.isFetched || remote.isError);
  return { state, ready, save };
}
