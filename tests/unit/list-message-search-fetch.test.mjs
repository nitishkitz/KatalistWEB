import assert from "node:assert/strict";
import { test, mock, beforeEach } from "node:test";

/**
 * Catalogue 03 CHAT-025 / CHAT-026: the full-history chat search fetch
 * (searchListMessagesPage). The Supabase builder records each filter.
 */

let recorded;
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      from: (table) => {
        recorded.table = table;
        const node = {
          select: () => node,
          eq: (c, v) => (recorded.eq.push([c, v]), node),
          is: (c, v) => (recorded.is.push([c, v]), node),
          ilike: (c, v) => (recorded.ilike.push([c, v]), node),
          order: () => node,
          limit: (n) => (recorded.limit = n, node),
          or: (f) => (recorded.or.push(f), node),
          abortSignal: async () => ({ data: [], error: null }),
        };
        return node;
      },
      storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) },
    },
  },
});
mock.module("@/features/people/directory", { namedExports: { getProfileIdentities: async () => [] } });
mock.module("@/lib/telemetry", { namedExports: { logTelemetryEvent: () => {} } });

const { searchListMessagesPage } = await import("@/features/lists/fetch-list-message-pages");

beforeEach(() => { recorded = { table: null, eq: [], is: [], ilike: [], or: [], limit: null }; });

test("CHAT-026: a search over 80 characters is refused with 'Search must be 80 characters or less.'", async () => {
  await assert.rejects(searchListMessagesPage({}, "l1", "x".repeat(81), null), /Search must be 80 characters or less\./);
  assert.equal(recorded.table, null, "nothing is queried");
});

test("CHAT-025: a query under two characters returns nothing without a read", async () => {
  const page = await searchListMessagesPage({}, "l1", "  a ", null);
  assert.deepEqual(page, { rows: [], nextCursor: null });
  assert.equal(recorded.table, null);
});

test("CHAT-025: the search escapes LIKE metacharacters and stays within the List and undeleted rows", async () => {
  await searchListMessagesPage({}, "l1", "  50%_off\\now ", null);
  assert.equal(recorded.table, "list_messages");
  assert.deepEqual(recorded.ilike, [["body", "%50\\%\\_off\\\\now%"]]);
  assert.deepEqual(recorded.eq, [["list_id", "l1"]]);
  assert.deepEqual(recorded.is, [["deleted_at", null]]);
});

test("CHAT-025: the next page continues from the cursor", async () => {
  await searchListMessagesPage({}, "l1", "plan", { at: "2026-12-07T10:00:00.000Z", id: "9b2f6c1e-1d4a-4c2b-8f3e-2a1b3c4d5e6f" });
  assert.equal(recorded.or.length, 1);
  assert.match(recorded.or[0], /9b2f6c1e-1d4a-4c2b-8f3e-2a1b3c4d5e6f/);
});
