import { supabase } from "@/integrations/supabase/client";
import { rpcSetListCover } from "@/features/things/rpc";

/**
 * Upload a cover under `<listId>/<random>.<ext>` and attach it. The path must start with the List id
 * (lists_cover_private_path), so this only runs after the List exists. Throws on failure.
 */
export async function uploadListCover(listId: string, file: File): Promise<void> {
  const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
  const path = `${listId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage
    .from("list-covers")
    .upload(path, file, { cacheControl: "3600", upsert: false, contentType: file.type });
  if (error) throw error;
  await rpcSetListCover(listId, path);
}
