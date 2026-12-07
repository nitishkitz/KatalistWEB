import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { callUngeneratedRpc } from "@/integrations/supabase/rpcs";
import { isPreviewMode } from "@/lib/session-mode";
import type { Conversation } from "./use-conversations";

/**
 * "Last read" timestamp per conversation. localStorage stays the immediate
 * source (and the fallback while the list_read_state migration is not
 * applied); the server copy (mark_list_read / my_list_read_state) carries a
 * read on one device to the user's other devices and to the mobile app. The
 * later of the two values always wins, so neither copy can move a mark back.
 *
 * Scoped by profile id: this browser/device can be shared by more than one
 * signed-in account (a shared machine, or preview mode followed by a real
 * sign-in), and an unscoped key would leak one profile's read/unread state
 * onto another's conversations. A pre-scoping build of this feature wrote a
 * single unscoped `${READ_STORAGE_PREFIX}${listId}` key; that legacy value is
 * never read as a fallback for a *different* profile (there is no way to
 * know which profile actually wrote it), so on first scoped read for a given
 * profile+conversation this treats it as unset and starts fresh rather than
 * crediting the legacy value to whichever account happens to sign in next.
 * The legacy key is opportunistically removed on the next write so it can't
 * keep resurfacing in a future scan of localStorage.
 */
const READ_STORAGE_PREFIX = "katalist_conversation_read_";
const LEGACY_UNSCOPED_PREFIX = "katalist_conversation_read_";
const READ_EVENT_NAME = "katalist-conversation-read";

function scopedKey(profileId: string, listId: string): string {
  return `${READ_STORAGE_PREFIX}${profileId}_${listId}`;
}

export function getConversationLastReadAt(listId: string, profileId: string | undefined): number {
  if (!profileId || typeof window === "undefined") return 0;
  try {
    const val = localStorage.getItem(scopedKey(profileId, listId));
    return val ? parseInt(val, 10) || 0 : 0;
  } catch {
    return 0;
  }
}

function writeLocalReadAt(listId: string, profileId: string, timestamp: number): boolean {
  try {
    if (timestamp <= getConversationLastReadAt(listId, profileId)) return false;
    localStorage.setItem(scopedKey(profileId, listId), String(timestamp));
    // Best-effort cleanup of the pre-scoping unscoped key -- never read, only removed.
    localStorage.removeItem(`${LEGACY_UNSCOPED_PREFIX}${listId}`);
    window.dispatchEvent(new CustomEvent(READ_EVENT_NAME, { detail: { listId, profileId, timestamp } }));
    return true;
  } catch {
    return false; // ignore local storage errors
  }
}

/**
 * Raises local marks to the server's where the server is later. Returns the
 * number of conversations whose mark moved. Rows with an unreadable time are
 * ignored.
 */
export function mergeServerReadState(
  rows: ReadonlyArray<{ list_id?: unknown; last_read_at?: unknown }>,
  profileId: string | undefined,
): number {
  if (!profileId || typeof window === "undefined") return 0;
  let moved = 0;
  for (const row of rows) {
    if (typeof row.list_id !== "string" || typeof row.last_read_at !== "string") continue;
    const stamp = Date.parse(row.last_read_at);
    if (Number.isFinite(stamp) && writeLocalReadAt(row.list_id, profileId, stamp)) moved += 1;
  }
  return moved;
}

/**
 * Pulls the signed-in user's server read marks into localStorage. Never
 * throws: a missing function (migration not applied), a network error or
 * preview mode simply leaves the local marks as they are.
 */
export async function syncConversationReadState(profileId: string | undefined, signal?: AbortSignal): Promise<number> {
  if (!profileId || typeof window === "undefined" || isPreviewMode()) return 0;
  try {
    const request = callUngeneratedRpc("my_list_read_state");
    const { data, error } = await (signal ? request.abortSignal(signal) : request);
    if (error || !Array.isArray(data)) return 0;
    return mergeServerReadState(data as Array<{ list_id?: unknown; last_read_at?: unknown }>, profileId);
  } catch {
    return 0;
  }
}

export function markConversationAsRead(listId: string | null | undefined, profileId: string | undefined) {
  if (!listId || !profileId || typeof window === "undefined") return;
  writeLocalReadAt(listId, profileId, Date.now());
  if (isPreviewMode()) return;
  // Best effort: the server keeps the later mark, and the returned time is
  // merged back so this device agrees with what other devices will read.
  void Promise.resolve()
    .then(() => callUngeneratedRpc("mark_list_read", { p_list_id: listId }))
    .then(({ data, error }) => {
      if (!error && typeof data === "string") mergeServerReadState([{ list_id: listId, last_read_at: data }], profileId);
    })
    .catch(() => undefined);
}

/** Re-renders callers whenever any conversation is marked read. */
export function useConversationReadState() {
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const bump = () => setVersion((v) => v + 1);
    // The CustomEvent above only fires in the tab that called
    // markConversationAsRead -- the native "storage" event is what fires in
    // every *other* tab sharing this origin when localStorage actually
    // changes (never in the writing tab). Both together are what makes a
    // read in one tab update unread badges in another.
    const onStorage = (e: StorageEvent) => {
      if (e.key && e.key.startsWith(READ_STORAGE_PREFIX)) bump();
    };
    window.addEventListener(READ_EVENT_NAME, bump);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(READ_EVENT_NAME, bump);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return version;
}

/** True once a conversation's latest message is newer than its local
 *  last-read mark and wasn't sent by me. */
export function isConversationUnread(c: Conversation, myId: string | undefined, lastReadAt: number): boolean {
  if (!c.lastAt || !c.lastAuthorId || c.lastAuthorId === myId) return false;
  return new Date(c.lastAt).getTime() > lastReadAt;
}

/** Exact unread count for one conversation — a lightweight head-count query,
 *  only fired while that conversation is actually flagged unread. Shared by
 *  the chat-heads bubble and the Team Hub sidebar so both surfaces agree. */
export function useConversationUnreadCount(conversation: Conversation, myId: string | undefined): number | "unknown" {
  useConversationReadState();
  const lastReadAt = getConversationLastReadAt(conversation.id, myId);
  const unread = isConversationUnread(conversation, myId, lastReadAt);
  const pageCountIsCurrent = conversation.readWatermark === lastReadAt && typeof conversation.unreadCount === "number";
  const pageCountUnavailable = conversation.readWatermark === lastReadAt && conversation.unreadCount === "unknown";
  const query = useQuery({
    queryKey: ["conversation-unread-count", conversation.id, lastReadAt, conversation.lastAt],
    enabled: unread && !pageCountIsCurrent && !pageCountUnavailable,
    staleTime: 10_000,
    queryFn: async () => {
      const { count, error } = await supabase
        .from("list_messages")
        .select("id", { count: "exact", head: true })
        .eq("list_id", conversation.id)
        .is("deleted_at", null)
        .gt("created_at", new Date(lastReadAt).toISOString())
        .neq("author_profile_id", myId ?? "");
      if (error) throw error;
      return count ?? 0;
    },
  });
  if (pageCountIsCurrent) return conversation.unreadCount as number;
  if (pageCountUnavailable) return "unknown";
  if (!unread) return 0;
  if (query.isError) return "unknown";
  return query.data ?? 1; // optimistic "1" while the exact count is still loading
}

/** How many unread messages in this conversation actually @mention me — a
 *  strict subset of the unread count above. Same gating (only queries while
 *  the conversation is flagged unread at all) to avoid a query per
 *  conversation on every render. */
/** `"unknown"` once the exact-count lookup has genuinely failed (retries
 *  exhausted) — distinct from both "0 real mentions" and "still loading",
 *  so a failed lookup can never render as a fabricated confirmed zero. */
export function useConversationMentionCount(
  conversation: Conversation,
  myId: string | undefined,
): number | "unknown" {
  useConversationReadState();
  const lastReadAt = getConversationLastReadAt(conversation.id, myId);
  const unread = isConversationUnread(conversation, myId, lastReadAt);
  const pageCountIsCurrent = conversation.readWatermark === lastReadAt && typeof conversation.mentionCount === "number";
  const pageCountUnavailable = conversation.readWatermark === lastReadAt && conversation.mentionCount === "unknown";
  const query = useQuery({
    queryKey: ["conversation-mention-count", conversation.id, lastReadAt, conversation.lastAt, myId],
    enabled: unread && Boolean(myId) && !pageCountIsCurrent && !pageCountUnavailable,
    staleTime: 10_000,
    queryFn: async () => {
      const { count, error } = await supabase
        .from("list_messages")
        .select("id", { count: "exact", head: true })
        .eq("list_id", conversation.id)
        .is("deleted_at", null)
        .gt("created_at", new Date(lastReadAt).toISOString())
        .neq("author_profile_id", myId ?? "")
        .contains("mentioned_profile_ids", [myId]);
      if (error) throw error;
      return count ?? 0;
    },
  });
  if (pageCountIsCurrent) return conversation.mentionCount as number;
  if (pageCountUnavailable) return "unknown";
  if (!unread || !myId) return 0;
  // Loading still waits for the real number (a mention is specific enough
  // to wait for), but a query that has actually failed must not collapse
  // to the same "0" as a genuinely empty result.
  if (query.isError) return "unknown";
  return query.data ?? 0;
}
