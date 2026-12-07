import { useMemo, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { keys } from "@/domain/query-keys";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { useAppContext } from "@/features/context/use-app-context";
import { isPreviewSession } from "@/lib/session-mode";
import { getBuckets } from "@/features/things/local-state";
import { useLocalVersion } from "@/features/things/use-local-version";
import { rpcCreateBucket, rpcDeleteBucket, rpcRenameBucket } from "@/features/things/rpc";
import { fetchBuckets } from "./fetch-buckets";
import type { BucketCard } from "@/domain/bucket";
import { getIdentityEpoch, isEpochCurrent } from "@/features/realtime/identity-cache-policy";
import { withReadDeadline } from "@/lib/read-request";

export function useBuckets() {
  const { session, user } = useSession();
  const { context } = useAppContext();
  const preview = isPreviewSession(session);
  const version = useLocalVersion();
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: keys.buckets(user?.id, context),
    queryFn: ({ signal }) => fetchBuckets(qc, context, user?.id ?? "", signal),
    enabled: Boolean(user) && !preview,
    staleTime: 15_000,
  });

  const buckets = useMemo(() => {
    void version;
    if (preview) return getBuckets(context);
    return query.data ?? [];
  }, [preview, query.data, version, context]);

  // React's pending flag updates on the next render. Coalesce writes even
  // when two submits arrive in the same event turn or from separate callers.
  const createsInFlight = useRef(new Map<string, Promise<Awaited<ReturnType<typeof rpcCreateBucket>>>>());
  const create = useMutation({
    retry: false,
    mutationFn: (name: string) => {
      const trimmed = name.trim();
      const key = JSON.stringify([user?.id, preview, getIdentityEpoch(qc).epoch, context, trimmed]);
      const existing = createsInFlight.current.get(key);
      if (existing) return existing;
      const request = Promise.resolve().then(() => rpcCreateBucket(trimmed, context));
      createsInFlight.current.set(key, request);
      const release = () => {
        if (createsInFlight.current.get(key) === request) createsInFlight.current.delete(key);
      };
      void request.then(release, release);
      return request;
    },
    // onMutate captures the epoch before mutationFn's own RPC dispatch --
    // no earlier point exists for a one-line mutationFn like this one --
    // and passes it to onSuccess via mutationContext.
    onMutate: () => ({ epoch: getIdentityEpoch(qc).epoch }),
    onSuccess: async (_data, _vars, mutationContext) => {
      if (!isEpochCurrent(qc, mutationContext.epoch)) return;
      await qc.invalidateQueries({ queryKey: keys.buckets(user?.id, context) });
    },
  });

  return {
    buckets,
    isLoading: !preview && query.isLoading,
    // See useLists' identical field: react-query's isLoading reads false
    // while a query is "paused" offline (never fetched, no error, no
    // data), which would otherwise look identical to a confirmed empty
    // result. query.data persists across later pauses/errors once
    // populated, so this stays true even through a later failed refetch.
    hasFetchedOnce: preview || query.data !== undefined,
    error: query.error,
    preview,
    create,
    refetch: query.refetch,
  };
}

export function useBucket(bucketId: string | undefined) {
  const { session, user } = useSession();
  const preview = isPreviewSession(session);
  useLocalVersion();
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: keys.bucket(bucketId ?? "none"),
    enabled: Boolean(bucketId) && Boolean(user) && !preview,
    queryFn: async ({ signal }): Promise<BucketCard | null> => {
      const { data, items } = await withReadDeadline(signal, async (combined) => {
        const { data, error } = await supabase
          .from("buckets")
          .select("id,name,context,updated_at")
          .eq("id", bucketId!)
          .abortSignal(combined)
          .maybeSingle();
        if (error) throw error;
        if (!data) return { data: null, items: null };
        const { data: items } = await supabase
          .from("bucket_items")
          .select("thing_id,list_id")
          .eq("bucket_id", data.id)
          .abortSignal(combined);
        return { data, items };
      });
      if (!data) return null;
      return {
        id: data.id,
        name: data.name,
        description: "Private focus space",
        color: "bg-violet-500",
        pinned: false,
        thingCount: (items ?? []).filter((r) => r.thing_id).length,
        listCount: (items ?? []).filter((r) => r.list_id).length,
        updatedAt: new Date(data.updated_at).toLocaleString(),
        context: (data.context === "home" ? "home" : "work") as "work" | "home",
        previews: [],
      };
    },
  });

  const rename = useMutation({
    mutationFn: (name: string) => rpcRenameBucket(bucketId!, name),
    onMutate: () => ({ epoch: getIdentityEpoch(qc).epoch }),
    onSuccess: (_data, _vars, mutationContext) => {
      if (!isEpochCurrent(qc, mutationContext.epoch)) return;
      void qc.invalidateQueries({ queryKey: ["bucket"] });
      void qc.invalidateQueries({ queryKey: ["buckets"] });
    },
  });
  const remove = useMutation({
    mutationFn: () => rpcDeleteBucket(bucketId!),
    onMutate: () => ({ epoch: getIdentityEpoch(qc).epoch }),
    onSuccess: (_data, _vars, mutationContext) => {
      if (!isEpochCurrent(qc, mutationContext.epoch)) return;
      void qc.invalidateQueries({ queryKey: ["bucket"] });
      void qc.invalidateQueries({ queryKey: ["buckets"] });
      void qc.invalidateQueries({ queryKey: ["bucket-items"] });
    },
  });

  if (preview) {
    const bucket = getBuckets().find((b) => b.id === bucketId);
    return { bucket, isLoading: false, error: null, preview: true, rename, remove, refetch: query.refetch };
  }
  return {
    bucket: query.data ?? undefined,
    isLoading: query.isLoading,
    error: query.error,
    preview: false,
    rename,
    remove,
    refetch: query.refetch,
  };
}
