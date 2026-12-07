// Catalogue 04 · FEED-010 and FEED-012 (web notification model). The viewer's
// local zone is pinned to Asia/Kolkata so day boundaries are deterministic.
process.env.TZ = "Asia/Kolkata";
import test from "node:test";
import assert from "node:assert/strict";
import { groupNotifications, notificationActions } from "../../src/features/notifications/notification-model.ts";

const chat = (id, createdAt) => ({ id, title: "New message in Team", body: "hi", read: false, createdAt, kind: "list_message", thingId: null, listId: "chat-a", actorId: null });
const thing = (changes = {}) => ({ id: "thing-a", title: "Review", owner_actor_id: "owner", current_assignee_actor_id: "holder", acknowledgement: "caught", work_status: "under_progress", cancelled_at: null, ...changes });

test("FEED-010: chat notifications at 23:00 and 00:00 IST on consecutive local days form two day groups", () => {
  // 2026-12-07 23:00 IST and 2026-12-08 00:00 IST share the UTC date 2026-12-07.
  const rows = groupNotifications([chat("late", "2026-12-07T18:30:00Z"), chat("early", "2026-12-07T17:30:00Z")]);
  assert.equal(rows.length, 2, "notifications from two local days were merged into one group");
});

test("FEED-010: chat notifications at 01:30 and 07:30 IST on the same local day form one group", () => {
  // Same IST date (8 Dec), different UTC dates (7 and 8 Dec).
  const rows = groupNotifications([chat("b", "2026-12-08T02:00:00Z"), chat("a", "2026-12-07T20:00:00Z")]);
  assert.equal(rows.length, 1, "notifications from one local day were split into two groups");
});

test("FEED-012: a coey_nudge on an active Thing the viewer holds needs attention", () => {
  const item = { id: "n1", title: "A Thing is waiting in your court", body: "", read: false, createdAt: "2026-12-07T05:00:00Z", kind: "coey_nudge", thingId: "thing-a", listId: null, actorId: null };
  assert.equal(notificationActions(item, thing(), "holder").needsAttention, true);
  assert.equal(notificationActions(item, thing({ work_status: "sorted" }), "holder").needsAttention, false, "a sorted Thing never needs attention");
});
