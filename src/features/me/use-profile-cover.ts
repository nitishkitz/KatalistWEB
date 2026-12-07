import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { getIdentityEpoch, isEpochCurrent } from "@/features/realtime/identity-cache-policy";
import { isMissingSchemaError } from "@/features/lists/chat-schema";

// The generated Supabase types do not know `profiles.cover_url` yet (migration
// 20261206120000_profile_cover_upload) and must not be hand-edited. Narrow escape hatch.
type CoverResult = { data: unknown; error: { message: string; code?: string } | null };
type CoverBuilder = PromiseLike<CoverResult> & {
  select(columns: string): CoverBuilder;
  update(values: Record<string, unknown>): CoverBuilder;
  eq(column: string, value: string): CoverBuilder;
  maybeSingle(): CoverBuilder;
};
const profilesTable = () => (supabase as unknown as { from(table: string): CoverBuilder }).from("profiles");

/** Same bucket rules as the migration: public read, own folder, 2 MB, JPEG/PNG/WebP. */
export const COVER_BUCKET = "profile-covers";
export const COVER_MAX_BYTES = 2 * 1024 * 1024;
const COVER_TYPES = ["image/jpeg", "image/png", "image/webp"];

/** Why this file cannot be a cover, or null when it can. */
export function coverFileProblem(file: { type: string; size: number }): string | null {
  if (!COVER_TYPES.includes(file.type)) return "Choose a JPEG, PNG or WebP image.";
  if (file.size > COVER_MAX_BYTES) return "Choose an image under 2 MB.";
  return null;
}

const coverQueryKey = (userId: string | undefined) => ["profile-cover", userId ?? "none"];

/** A missing column or bucket means the cover migration has not been applied here yet. */
function coverError(error: unknown): Error {
  const message = (error as { message?: unknown } | null)?.message;
  if (isMissingSchemaError(error) || (typeof message === "string" && /bucket not found/i.test(message))) {
    return new Error("Cover photos aren’t available yet.");
  }
  return error instanceof Error ? error : new Error(typeof message === "string" ? message : "Couldn’t save cover.");
}

/**
 * The cover photo the person uploaded, or null for the preset theme.
 * Read on its own and treated as optional: a database without the column, or any error,
 * simply keeps the theme.
 */
export function useProfileCover() {
  const { user } = useSession();
  const enabled = Boolean(user?.id) && user?.app_metadata?.provider !== "demo";
  return useQuery({
    queryKey: coverQueryKey(user?.id),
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

/** Uploads `<uid>/cover.<ext>` and saves a cache-busted public URL on the profile (as mobile does). */
export function useUploadCover() {
  const { user } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      if (!user?.id) throw new Error("Sign in with a live account to set a cover.");
      if (user.app_metadata?.provider === "demo") throw new Error("Covers aren’t saved in the demo.");
      const problem = coverFileProblem(file);
      if (problem) throw new Error(problem);
      const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const path = `${user.id}/cover.${ext}`;
      const { error: upErr } = await supabase.storage.from(COVER_BUCKET).upload(path, file, { upsert: true, contentType: file.type });
      if (upErr) throw coverError(upErr);
      const { data } = supabase.storage.from(COVER_BUCKET).getPublicUrl(path);
      const cover_url = `${data.publicUrl}?v=${Date.now()}`;
      const { error: rowErr } = await profilesTable().update({ cover_url }).eq("id", user.id);
      if (rowErr) throw coverError(rowErr);
      return cover_url;
    },
    onMutate: () => ({ epoch: getIdentityEpoch(qc).epoch }),
    onSuccess: (url, _file, mutationContext) => {
      if (!isEpochCurrent(qc, mutationContext.epoch)) return;
      qc.setQueryData(coverQueryKey(user?.id), url);
    },
  });
}

/** Goes back to the preset theme by clearing the photo. */
export function useRemoveCover() {
  const { user } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      if (!user?.id) throw new Error("Sign in with a live account to change the cover.");
      const { error } = await profilesTable().update({ cover_url: null }).eq("id", user.id);
      if (error) throw coverError(error);
    },
    onMutate: () => ({ epoch: getIdentityEpoch(qc).epoch }),
    onSuccess: (_data, _vars, mutationContext) => {
      if (!isEpochCurrent(qc, mutationContext.epoch)) return;
      qc.setQueryData(coverQueryKey(user?.id), null);
    },
  });
}
