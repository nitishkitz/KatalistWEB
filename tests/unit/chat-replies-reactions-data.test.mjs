import assert from "node:assert/strict";
import { test, mock, beforeEach } from "node:test";
import { QueryClient } from "@tanstack/react-query";

/**
 * Chat replies and reactions (data layer). Both features ship with a
 * migration (20261207110000) that a database may not have yet, so every
 * read and write must fall back cleanly on a missing column or table:
 * the messages still load and still send, and the feature switches off.
 */

const calls = [];
let respond = () => ({ data: [], error: null });
let insertImpl = async () => ({ error: null });

function builder(table) {
  const call = { table, select: null, filters: [] };
  calls.push(call);
  const b = {
    select: (cols) => { call.select = cols; return b; },
    eq: (k, v) => { call.filters.push(["eq", k, v]); return b; },
    is: (k, v) => { call.filters.push(["is", k, v]); return b; },
    in: (k, v) => { call.filters.push(["in", k, v]); return b; },
    or: () => b,
    order: () => b,
    limit: () => b,
    abortSignal: async () => respond(call),
    maybeSingle: async () => ({ data: null, error: null }),
    insert: (row) => { call.insert = row; return insertImpl(row); },
  };
  return b;
}

mock.module("@/integrations/supabase/client", {
  namedExports: { supabase: {
    from: (table) => builder(table),
    storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: "u" } }) }) },
  } },
});
mock.module("@/features/people/directory", {
  namedExports: {
    getProfileIdentities: async () => [
      { id: "a", display_name: "Asha", avatar_url: null },
      { id: "b", display_name: "Bilal", avatar_url: null },
    ],
  },
});

const { fetchListMessagesPage } = await import("@/features/lists/fetch-list-message-pages");
const { submitChatOperation } = await import("@/features/lists/chat-operations");
const { chatSchema, resetChatSchema, isMissingSchemaError, reactionWrite } = await import("@/features/lists/chat-schema");

function row(id, extra = {}) {
  return {
    id, body: `body ${id}`, created_at: "2026-12-07T10:00:00Z", author_profile_id: "a", kind: "message",
    attachment: null, pinned_at: null, mentioned_profile_ids: [], thing_reference_ids: [], ...extra,
  };
}

const signal = new AbortController().signal;

beforeEach(() => {
  calls.length = 0;
  resetChatSchema();
  respond = () => ({ data: [], error: null });
  insertImpl = async () => ({ error: null });
});

test("missing-schema codes are recognised and other errors are not", () => {
  for (const code of ["42703", "42P01", "PGRST204", "PGRST205"]) assert.equal(isMissingSchemaError({ code }), true, code);
  assert.equal(isMissingSchemaError({ code: "42501", message: "permission denied" }), false);
  assert.equal(isMissingSchemaError(null), false);
});

test("a reply shows the quoted message from the same page", async () => {
  respond = (call) => {
    if (call.table === "list_message_reactions") return { data: [], error: null };
    return { data: [row("m2", { reply_to_message_id: "m1", author_profile_id: "b" }), row("m1")], error: null };
  };
  const page = await fetchListMessagesPage(new QueryClient(), "L", null, signal);
  const reply = page.rows.find((m) => m.id === "m2");
  assert.deepEqual(reply.replyTo, { id: "m1", author: "Asha", authorId: "a", body: "body m1", deleted: false });
  assert.match(calls[0].select, /reply_to_message_id/);
});

test("a quote outside the page is fetched by id, and a deleted original reads as deleted", async () => {
  respond = (call) => {
    if (call.table === "list_message_reactions") return { data: [], error: null };
    if (call.filters.some(([op, k]) => op === "in" && k === "id")) {
      return { data: [{ id: "old", author_profile_id: "b", body: "gone", attachment: null, deleted_at: "2026-12-06T00:00:00Z" }], error: null };
    }
    return { data: [row("m3", { reply_to_message_id: "old" }), row("m4", { reply_to_message_id: "missing" })], error: null };
  };
  const page = await fetchListMessagesPage(new QueryClient(), "L", null, signal);
  const byId = new Map(page.rows.map((m) => [m.id, m]));
  assert.deepEqual(byId.get("m3").replyTo, { id: "old", author: "Bilal", authorId: "b", body: "", deleted: true });
  assert.equal(byId.get("m4").replyTo.deleted, true, "an original the reader cannot see reads as deleted");
});

test("without the reply column the page loads again without it and replies switch off", async () => {
  respond = (call) => {
    if (call.table === "list_message_reactions") return { data: [], error: null };
    if (call.select?.includes("reply_to_message_id")) return { data: null, error: { code: "42703", message: "column list_messages.reply_to_message_id does not exist" } };
    return { data: [row("m1")], error: null };
  };
  const page = await fetchListMessagesPage(new QueryClient(), "L", null, signal);
  assert.equal(page.rows.length, 1);
  assert.equal(chatSchema.replies, false);
  const messageReads = calls.filter((c) => c.table === "list_messages");
  assert.equal(messageReads.length, 2);
  assert.doesNotMatch(messageReads[1].select, /reply_to_message_id/);
});

test("other read errors still fail the page", async () => {
  respond = () => ({ data: null, error: { code: "42501", message: "permission denied" } });
  await assert.rejects(fetchListMessagesPage(new QueryClient(), "L", null, signal), (e) => e.code === "42501");
  assert.equal(chatSchema.replies, true);
});

test("reactions are grouped by emoji in first-reacted order", async () => {
  respond = (call) => {
    if (call.table === "list_message_reactions") {
      return { data: [
        { message_id: "m1", profile_id: "a", emoji: "❤️" },
        { message_id: "m1", profile_id: "b", emoji: "👍" },
        { message_id: "m1", profile_id: "c", emoji: "❤️" },
      ], error: null };
    }
    return { data: [row("m1"), row("m2")], error: null };
  };
  const page = await fetchListMessagesPage(new QueryClient(), "L", null, signal);
  const byId = new Map(page.rows.map((m) => [m.id, m]));
  assert.deepEqual(byId.get("m1").reactions, [
    { emoji: "❤️", profileIds: ["a", "c"] },
    { emoji: "👍", profileIds: ["b"] },
  ]);
  assert.deepEqual(byId.get("m2").reactions, []);
});

test("without the reactions table messages still load and reactions switch off", async () => {
  respond = (call) => {
    if (call.table === "list_message_reactions") return { data: null, error: { code: "PGRST205", message: "Could not find the table" } };
    return { data: [row("m1")], error: null };
  };
  const page = await fetchListMessagesPage(new QueryClient(), "L", null, signal);
  assert.equal(page.rows.length, 1);
  assert.equal(chatSchema.reactions, false);

  calls.length = 0;
  await fetchListMessagesPage(new QueryClient(), "L", null, signal);
  assert.equal(calls.some((c) => c.table === "list_message_reactions"), false, "no further reaction reads this session");
});

function sendInput(extra = {}) {
  return {
    id: crypto.randomUUID(), listId: crypto.randomUUID(), authorId: "a", epoch: 0, body: "Hi", kind: "message",
    attachment: null, mentionedProfileIds: [], draftRevision: 1, ...extra,
  };
}

test("a reply is sent with reply_to_message_id", async () => {
  const rows = [];
  insertImpl = async (r) => { rows.push(r); return { error: null }; };
  await submitChatOperation(new QueryClient(), sendInput({ replyToMessageId: "m1" }));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].reply_to_message_id, "m1");
});

test("a plain message never sends reply_to_message_id", async () => {
  const rows = [];
  insertImpl = async (r) => { rows.push(r); return { error: null }; };
  await submitChatOperation(new QueryClient(), sendInput());
  assert.equal("reply_to_message_id" in rows[0], false);
});

test("without the reply column the message is sent again without the quote", async () => {
  const rows = [];
  insertImpl = async (r) => {
    rows.push(r);
    return "reply_to_message_id" in r
      ? { error: { code: "PGRST204", message: "Could not find the 'reply_to_message_id' column" } }
      : { error: null };
  };
  const result = await submitChatOperation(new QueryClient(), sendInput({ replyToMessageId: "m1" }));
  assert.equal(result.inserted, true);
  assert.equal(rows.length, 2);
  assert.equal("reply_to_message_id" in rows[1], false);
  assert.equal(chatSchema.replies, false);
});

test("one reaction per person: the same emoji removes it, another emoji replaces it", () => {
  const reactions = [{ emoji: "👍", profileIds: ["me", "b"] }, { emoji: "❤️", profileIds: ["b"] }];
  assert.equal(reactionWrite(reactions, "me", "👍"), "remove");
  assert.equal(reactionWrite(reactions, "me", "❤️"), "set");
  assert.equal(reactionWrite(undefined, "me", "👍"), "set");
  assert.equal(reactionWrite(reactions, "c", "👍"), "set");
});
