import type { QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getProfileIdentities } from "@/features/people/directory";
import { HISTORY_PAGE_SIZE, historyCursorFilter, historyPage, type HistoryCursor, type HistoryPage } from "@/lib/history-pages";
import { withReadDeadline } from "@/lib/read-request";
import { sanitizeThingReferences } from "@/features/thing-references/thing-reference";
import type { ListChatMessage, ChatAttachment, ChatReaction, ChatMessageMeta, ChatPlaceRef } from "./use-list-messages";
import { chatSchema, isMissingSchemaError } from "./chat-schema";

const CHAT_BUCKET = "list-chat";
const SIGNED_URL_TTL_SECONDS = 3600;

type RawAttachment = { key?: string; name?: string; mime?: string | null; size?: number | null };
type RawMessage = {
  id: string;
  body: string;
  created_at: string;
  author_profile_id: string;
  kind: string | null;
  attachment: RawAttachment | null;
  pinned_at: string | null;
  mentioned_profile_ids: string[] | null;
  thing_reference_ids: string[] | null;
  reply_to_message_id?: string | null;
  meta?: ChatMessageMeta | null;
};

/** Keeps only well-formed refs; anything else in `meta` is ignored. */
function cleanMeta(meta: unknown): ChatMessageMeta | null {
  if (!meta || typeof meta !== "object") return null;
  const m = meta as Record<string, unknown>;
  const refs = Array.isArray(m.refs)
    ? m.refs.filter((r): r is ChatPlaceRef => {
        const ref = r as Partial<ChatPlaceRef> | null;
        return !!ref && (ref.type === "bucket" || ref.type === "list") && typeof ref.id === "string" && typeof ref.name === "string";
      })
    : [];
  const type = m.type === "code" || m.type === "checklist" ? m.type : undefined;
  if (!type && refs.length === 0) return null;
  return {
    type,
    language: typeof m.language === "string" ? m.language : undefined,
    checklist_id: typeof m.checklist_id === "string" ? m.checklist_id : undefined,
    refs,
  };
}

async function mapMessages(qc: QueryClient, rows: RawMessage[]): Promise<ListChatMessage[]> {
  const identities = await getProfileIdentities(qc);
  return Promise.all(rows.map(async (row) => {
    const person = identities.find((p) => p.id === row.author_profile_id);
    let attachment: ChatAttachment | null = null;
    if (row.attachment?.key) {
      const { data: signed } = await supabase.storage.from(CHAT_BUCKET).createSignedUrl(row.attachment.key, SIGNED_URL_TTL_SECONDS);
      attachment = {
        key: row.attachment.key,
        name: row.attachment.name ?? "file",
        mime: row.attachment.mime ?? null,
        size: row.attachment.size ?? null,
        url: signed?.signedUrl,
      };
    }
    return {
      id: row.id,
      body: row.body,
      author: person?.display_name ?? "Member",
      authorId: row.author_profile_id,
      avatarUrl: person?.avatar_url ?? null,
      at: row.created_at,
      kind: row.kind === "system" ? "system" : "message",
      attachment,
      pinnedAt: row.pinned_at,
      mentionedProfileIds: row.mentioned_profile_ids ?? [],
      thingReferences: sanitizeThingReferences((row.thing_reference_ids ?? []).map((thingId) => ({ version: 1, thingId }))),
      replyToId: row.reply_to_message_id ?? null,
      meta: cleanMeta(row.meta),
      delivery: "sent",
    } satisfies ListChatMessage;
  }));
}

const MESSAGE_COLUMNS = "id, body, created_at, author_profile_id, kind, attachment, pinned_at, mentioned_profile_ids, thing_reference_ids";

/** Quotes for replies: the original message, from this page or fetched by id (even if deleted). */
async function attachReplyQuotes(qc: QueryClient, messages: ListChatMessage[], signal: AbortSignal): Promise<void> {
  const wanted = [...new Set(messages.flatMap((m) => (m.replyToId ? [m.replyToId] : [])))];
  if (!wanted.length) return;
  const byId = new Map(messages.map((m) => [m.id, m]));
  const missing = wanted.filter((id) => !byId.has(id));
  const fetched = new Map<string, { author_profile_id: string; body: string; deleted: boolean; hasAttachment: boolean }>();
  if (missing.length) {
    const { data } = await withReadDeadline(signal, async (combined) =>
      supabase.from("list_messages").select("id, author_profile_id, body, attachment, deleted_at").in("id", missing).abortSignal(combined));
    for (const row of (data ?? []) as Array<{ id: string; author_profile_id: string; body: string; attachment: unknown; deleted_at: string | null }>) {
      fetched.set(row.id, { author_profile_id: row.author_profile_id, body: row.body, deleted: Boolean(row.deleted_at), hasAttachment: Boolean(row.attachment) });
    }
  }
  const identities = fetched.size ? await getProfileIdentities(qc) : [];
  for (const message of messages) {
    if (!message.replyToId) continue;
    const local = byId.get(message.replyToId);
    if (local) {
      message.replyTo = { id: local.id, author: local.author, authorId: local.authorId, body: local.body || (local.attachment ? local.attachment.name : ""), deleted: false };
      continue;
    }
    const remote = fetched.get(message.replyToId);
    message.replyTo = remote
      ? {
          id: message.replyToId,
          author: identities.find((p) => p.id === remote.author_profile_id)?.display_name ?? "Member",
          authorId: remote.author_profile_id,
          body: remote.deleted ? "" : remote.body || (remote.hasAttachment ? "Attachment" : ""),
          deleted: remote.deleted,
        }
      : { id: message.replyToId, author: "", authorId: null, body: "", deleted: true };
  }
}

/** Reactions for a page of messages, grouped by emoji in first-reacted order. */
async function attachReactions(messages: ListChatMessage[], signal: AbortSignal): Promise<void> {
  if (!chatSchema.reactions || !messages.length) return;
  const ids = messages.map((m) => m.id);
  const { data, error } = await withReadDeadline(signal, async (combined) =>
    supabase.from("list_message_reactions" as never).select("message_id, profile_id, emoji, created_at").in("message_id", ids).order("created_at", { ascending: true }).abortSignal(combined));
  if (error) {
    if (isMissingSchemaError(error)) chatSchema.reactions = false;
    return; // Reactions are decoration: a failed read never hides the messages.
  }
  const byMessage = new Map<string, ChatReaction[]>();
  for (const row of (data ?? []) as unknown as Array<{ message_id: string; profile_id: string; emoji: string }>) {
    const list = byMessage.get(row.message_id) ?? [];
    const group = list.find((r) => r.emoji === row.emoji);
    if (group) group.profileIds.push(row.profile_id);
    else list.push({ emoji: row.emoji, profileIds: [row.profile_id] });
    byMessage.set(row.message_id, list);
  }
  for (const message of messages) message.reactions = byMessage.get(message.id) ?? [];
}

export async function fetchListMessagesPage(
  qc: QueryClient,
  listId: string,
  cursor: HistoryCursor | null,
  signal: AbortSignal,
): Promise<HistoryPage<ListChatMessage>> {
  const read = (withReplies: boolean, withMeta: boolean) => withReadDeadline(signal, async (combined) => {
    const columns = `${MESSAGE_COLUMNS}${withReplies ? ", reply_to_message_id" : ""}${withMeta ? ", meta" : ""}`;
    let request = supabase.from("list_messages")
      .select(columns)
      .eq("list_id", listId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(HISTORY_PAGE_SIZE + 1);
    if (cursor) request = request.or(historyCursorFilter(cursor));
    return request.abortSignal(combined);
  });
  let { data, error } = await read(chatSchema.replies, chatSchema.meta);
  // Older databases: drop meta first, then replies.
  if (error && chatSchema.meta && isMissingSchemaError(error)) {
    chatSchema.meta = false;
    ({ data, error } = await read(chatSchema.replies, false));
  }
  if (error && chatSchema.replies && isMissingSchemaError(error)) {
    chatSchema.replies = false;
    ({ data, error } = await read(false, false));
  }
  if (error) throw error;
  const messages = await mapMessages(qc, (data ?? []) as unknown as RawMessage[]);
  await Promise.all([attachReplyQuotes(qc, messages, signal), attachReactions(messages, signal)]);
  return historyPage(messages);
}

/** Searches every authorized message, including pages the client has not loaded. */
export async function searchListMessagesPage(
  qc: QueryClient,
  listId: string,
  rawSearch: string,
  cursor: HistoryCursor | null,
  signal?: AbortSignal,
): Promise<HistoryPage<ListChatMessage>> {
  const search = rawSearch.trim();
  if (search.length < 2) return { rows: [], nextCursor: null };
  if (search.length > 80) throw new Error("Search must be 80 characters or less.");
  // Escape LIKE metacharacters; the resulting pattern is still parameterized
  // by PostgREST, and RLS remains the authority boundary.
  const pattern = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
  const { data, error } = await withReadDeadline(signal, async (combined) => {
    let request = supabase.from("list_messages")
      .select("id, body, created_at, author_profile_id, kind, attachment, pinned_at, mentioned_profile_ids, thing_reference_ids")
      .eq("list_id", listId)
      .is("deleted_at", null)
      .ilike("body", pattern)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(HISTORY_PAGE_SIZE + 1);
    if (cursor) request = request.or(historyCursorFilter(cursor));
    return request.abortSignal(combined);
  });
  if (error) throw error;
  return historyPage(await mapMessages(qc, (data ?? []) as RawMessage[]));
}

/** File history is independent of the chat timeline's currently loaded page. */
export async function fetchListAttachmentPage(
  qc: QueryClient,
  listId: string,
  cursor: HistoryCursor | null,
  signal: AbortSignal,
): Promise<HistoryPage<ListChatMessage>> {
  const { data, error } = await withReadDeadline(signal, async (combined) => {
    let request = supabase.from("list_messages")
      .select("id, body, created_at, author_profile_id, kind, attachment, pinned_at, mentioned_profile_ids, thing_reference_ids")
      .eq("list_id", listId)
      .is("deleted_at", null)
      .not("attachment", "is", null)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(HISTORY_PAGE_SIZE + 1);
    if (cursor) request = request.or(historyCursorFilter(cursor));
    return request.abortSignal(combined);
  });
  if (error) throw error;
  return historyPage(await mapMessages(qc, (data ?? []) as RawMessage[]));
}

export async function fetchListSystemPage(
  qc: QueryClient,
  listId: string,
  cursor: HistoryCursor | null,
  signal: AbortSignal,
): Promise<HistoryPage<ListChatMessage>> {
  const { data, error } = await withReadDeadline(signal, async (combined) => {
    let request = supabase.from("list_messages")
      .select("id, body, created_at, author_profile_id, kind, attachment, pinned_at, mentioned_profile_ids, thing_reference_ids")
      .eq("list_id", listId)
      .eq("kind", "system")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(HISTORY_PAGE_SIZE + 1);
    if (cursor) request = request.or(historyCursorFilter(cursor));
    return request.abortSignal(combined);
  });
  if (error) throw error;
  return historyPage(await mapMessages(qc, (data ?? []) as RawMessage[]));
}

export async function fetchPinnedListMessagesPage(
  qc: QueryClient,
  listId: string,
  cursor: HistoryCursor | null,
  signal: AbortSignal,
): Promise<HistoryPage<ListChatMessage>> {
  const { data, error } = await withReadDeadline(signal, async (combined) => {
    let request = supabase.from("list_messages")
      .select("id, body, created_at, author_profile_id, kind, attachment, pinned_at, mentioned_profile_ids, thing_reference_ids")
      .eq("list_id", listId)
      .is("deleted_at", null)
      .not("pinned_at", "is", null)
      .order("pinned_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(HISTORY_PAGE_SIZE + 1);
    if (cursor) request = request.or(historyCursorFilter(cursor, "pinned_at"));
    return request.abortSignal(combined);
  });
  if (error) throw error;
  const mapped = await mapMessages(qc, (data ?? []) as RawMessage[]);
  const rows = mapped.slice(0, HISTORY_PAGE_SIZE);
  const last = rows.at(-1);
  return {
    rows,
    nextCursor: mapped.length > HISTORY_PAGE_SIZE && last?.pinnedAt ? { at: last.pinnedAt, id: last.id } : null,
  };
}
