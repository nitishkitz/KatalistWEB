import assert from "node:assert/strict";
import { mock, test } from "node:test";

/**
 * Step 3 (7 Dec review): server pushes carry Android and APNs blocks so the
 * mobile app rings for calls at high priority. Without a service account the
 * sender stays a safe no-op.
 */

const sent = [];
mock.module("firebase-admin/app", {
  namedExports: {
    getApps: () => [],
    initializeApp: () => ({ name: "test" }),
    cert: (value) => value,
  },
});
mock.module("firebase-admin/messaging", {
  namedExports: {
    getMessaging: () => ({
      sendEachForMulticast: async (message) => {
        sent.push(message);
        return { successCount: message.tokens.length, failureCount: 0, responses: [] };
      },
    }),
  },
});

const { nativePushOptions, sendPushDetailed, CALL_PUSH_TTL_MS } = await import("@/lib/fcm.server");

test("incoming calls ring at high priority and expire after the call window", () => {
  const now = 1_800_000_000_000;
  const options = nativePushOptions({ kind: "incoming_call", listId: "l1" }, now);
  assert.equal(options.android.priority, "high");
  assert.equal(options.android.ttl, CALL_PUSH_TTL_MS);
  assert.equal(options.apns.headers["apns-priority"], "10");
  assert.equal(options.apns.headers["apns-expiration"], String(Math.floor((now + CALL_PUSH_TTL_MS) / 1000)));
  assert.equal(options.apns.payload.aps["interruption-level"], "time-sensitive");
});

test("other notifications are plain alerts with no expiry", () => {
  const options = nativePushOptions({ kind: "mention" });
  assert.equal(options.android.priority, "high");
  assert.equal(options.android.ttl, undefined);
  assert.equal(options.apns.headers["apns-expiration"], undefined);
  assert.equal(options.apns.payload.aps.sound, "default");
});

test("sender is a no-op without a service account", async () => {
  const saved = { ...process.env };
  process.env.KATALIST_OUTBOUND_DELIVERY_ENABLED = "true";
  delete process.env.FIREBASE_SERVICE_ACCOUNT;
  try {
    const result = await sendPushDetailed(["t1"], { title: "a", body: "b" }, { kind: "incoming_call" });
    assert.deepEqual(result, { sent: 0, attempted: 1, reason: "not_configured" });
    assert.equal(sent.length, 0);
  } finally {
    process.env = saved;
  }
});

test("configured sender attaches web, Android and APNs blocks", async () => {
  const saved = { ...process.env };
  process.env.KATALIST_OUTBOUND_DELIVERY_ENABLED = "true";
  process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ project_id: "p", client_email: "e", private_key: "k" });
  try {
    const result = await sendPushDetailed(["t1", "t1", ""], { title: "Call", body: "Ringing" }, { kind: "incoming_call", url: "/lists/l1" });
    assert.equal(result.sent, 1);
    const message = sent.at(-1);
    assert.deepEqual(message.tokens, ["t1"]);
    assert.equal(message.webpush.fcmOptions.link, "/lists/l1");
    assert.equal(message.android.priority, "high");
    assert.equal(message.apns.headers["apns-priority"], "10");
  } finally {
    process.env = saved;
  }
});
