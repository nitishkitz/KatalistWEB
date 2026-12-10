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

const { nativePushOptions, sendPushDetailed, CALL_PUSH_TTL_MS, PUSH_CHANNELS, pushChannelFor, nativeAvatarPush } = await import("@/lib/fcm.server");
const { coeyPushText } = await import("@/lib/coey-push-text");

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

test("each kind of push names its Android channel", () => {
  assert.equal(pushChannelFor("incoming_call"), PUSH_CHANNELS.calls);
  assert.equal(pushChannelFor("message"), PUSH_CHANNELS.messages);
  assert.equal(pushChannelFor("mention"), PUSH_CHANNELS.messages);
  for (const kind of ["nudge", "coey_nudge", "auto_nudge_stale", "morning_brief", "test", undefined]) {
    assert.equal(pushChannelFor(kind), PUSH_CHANNELS.coey);
  }
  assert.equal(nativePushOptions({ kind: "message", listId: "l1" }).android.notification.channelId, "katalist_messages");
});

test("calls and Thing pushes replace an earlier one; chat messages never do", () => {
  const call = nativePushOptions({ kind: "incoming_call", listId: "l1" });
  assert.equal(call.android.notification.tag, "list:l1");
  assert.equal(call.apns.payload.aps["thread-id"], "list:l1");

  const nudge = nativePushOptions({ kind: "nudge", thingId: "t1" });
  assert.equal(nudge.android.notification.tag, "thing:t1");
  assert.equal(nudge.apns.payload.aps["thread-id"], "thing:t1");

  const message = nativePushOptions({ kind: "message", listId: "l1" });
  assert.equal(message.android.notification.tag, undefined, "a tag would hide earlier messages");
  assert.equal(message.apns.payload.aps["thread-id"], "list:l1", "iOS stacks by thread without losing any");

  const plain = nativePushOptions({ kind: "test" });
  assert.equal(plain.android.notification.tag, undefined);
  assert.equal(plain.apns.payload.aps["thread-id"], undefined);
});

test("Coey pushes read as Figma 46 draws them", () => {
  assert.deepEqual(coeyPushText("Meera sent you a Thing", "Review the Orion sample invoice"), {
    title: "Coey",
    body: "Meera sent you a Thing · Review the Orion sample invoice",
  });
  assert.equal(coeyPushText("Morning!", "3 need you, 13 can wait.").body, "Morning! 3 need you, 13 can wait.");
  assert.equal(coeyPushText("Gone cold", null).body, "Gone cold");
  assert.equal(coeyPushText("x", "y".repeat(300)).body.length, 140);
});

test("the native push is off unless the switch is on, and only for calls, messages and mentions", () => {
  assert.equal(nativeAvatarPush({ kind: "incoming_call" }, {}), false);
  assert.equal(nativeAvatarPush({ kind: "incoming_call" }, { KATALIST_NATIVE_PUSH: "false" }), false);
  assert.equal(nativeAvatarPush({ kind: "incoming_call" }, { KATALIST_NATIVE_PUSH: "true" }), true);
  assert.equal(nativeAvatarPush({ kind: "message" }, { KATALIST_NATIVE_PUSH: "true" }), true);
  assert.equal(nativeAvatarPush({ kind: "mention" }, { KATALIST_NATIVE_PUSH: "true" }), true);
  assert.equal(nativeAvatarPush({ kind: "message" }, {}), false);
  assert.equal(nativeAvatarPush({ kind: "nudge" }, { KATALIST_NATIVE_PUSH: "true" }), false);
  assert.equal(nativeAvatarPush(undefined, { KATALIST_NATIVE_PUSH: "true" }), false);
});

test("a native call push is data-only for Android, with the alert carried for iOS and web", async () => {
  const saved = { ...process.env };
  process.env.KATALIST_OUTBOUND_DELIVERY_ENABLED = "true";
  process.env.KATALIST_NATIVE_PUSH = "true";
  process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ project_id: "p", client_email: "a@b.c", private_key: "k" });
  sent.length = 0;
  try {
    await sendPushDetailed(["t1"], { title: "Incoming call", body: "Ravi started a call in Clinic rollout" }, {
      kind: "incoming_call", listId: "l1", fromAvatarUrl: "https://example.test/a.png",
    });
    const message = sent.at(-1);
    assert.equal(message.notification, undefined, "a notification block would make Android draw it without the photo");
    assert.equal(message.data.title, "Incoming call");
    assert.equal(message.data.body, "Ravi started a call in Clinic rollout");
    assert.equal(message.data.fromAvatarUrl, "https://example.test/a.png");
    assert.equal(message.android.priority, "high");
    assert.equal(message.android.ttl, CALL_PUSH_TTL_MS);
    assert.equal(message.android.notification, undefined, "android.notification would also make it a display message");
    assert.deepEqual(message.apns.payload.aps.alert, { title: "Incoming call", body: "Ravi started a call in Clinic rollout" });
    assert.equal(message.apns.payload.aps["interruption-level"], "time-sensitive");
    assert.equal(message.apns.headers["apns-priority"], "10");
    assert.equal(message.webpush.notification.title, "Incoming call");
    assert.equal(message.apns.payload.aps["mutable-content"], 1, "lets an iOS extension attach the photo");

    // With the switch off, the same call keeps today's shape.
    process.env.KATALIST_NATIVE_PUSH = "false";
    await sendPushDetailed(["t1"], { title: "Incoming call", body: "x" }, { kind: "incoming_call", listId: "l1" });
    const plain = sent.at(-1);
    assert.deepEqual(plain.notification, { title: "Incoming call", body: "x" });
    assert.equal(plain.android.notification.channelId, "katalist_incoming_calls");
  } finally {
    process.env = saved;
  }
});
