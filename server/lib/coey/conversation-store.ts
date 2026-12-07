import type { SupabaseClient } from "@supabase/supabase-js";
export const durableConversationsEnabled = () =>
  process.env.KATALIST_COEY_CONVERSATION_ENABLED === "true" &&
  process.env.KATALIST_COEY_RETENTION_READY === "true";
export function validConversationId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)
  );
}
export async function saveConversation(
  client: SupabaseClient,
  input: { id: string; context: "work" | "home"; revision: number; state: Record<string, unknown> },
) {
  if (
    !validConversationId(input.id) ||
    !Number.isInteger(input.revision) ||
    input.revision < 0 ||
    JSON.stringify(input.state).length > 64000
  )
    throw new Error("invalid_conversation");
  const { data, error } = await client.rpc(
    "coey_save_conversation" as never,
    {
      p_id: input.id,
      p_context: input.context,
      p_expected_revision: input.revision,
      p_state: input.state,
    } as never,
  );
  if (error)
    throw new Error(error.code === "40001" ? "conversation_conflict" : "conversation_save_failed");
  return data;
}
export async function loadConversation(
  client: SupabaseClient,
  userId: string,
  id: string,
  context: "work" | "home",
) {
  const { data, error } = await client
    .from("coey_conversations" as never)
    .select("id,context,revision,state,expires_at")
    .eq("id", id)
    .eq("owner_profile_id", userId)
    .eq("context", context)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error) throw new Error("conversation_load_failed");
  return data;
}
