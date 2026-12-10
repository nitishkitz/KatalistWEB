import { getApps, initializeApp, cert, type App, type ServiceAccount } from "firebase-admin/app";
import { getMessaging, type AndroidConfig, type ApnsConfig } from "firebase-admin/messaging";
import { outboundDeliveryEnabled } from "./reset-controls.server";

/**
 * Firebase Admin sender (server-only). Credentials come from the
 * FIREBASE_SERVICE_ACCOUNT env var (the service-account JSON, as a string).
 * If it isn't set, every call is a safe no-op so the app still works.
 */
function getAdminApp(): App | null {
  const existing = getApps();
  if (existing.length) return existing[0]!;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;
  try {
    // Accept the plain JSON used locally and base64 JSON, which is much less
    // error-prone to paste into deployment dashboards. Also repair escaped
    // newlines used by some secret managers for the PEM private key.
    const decoded = raw.trim().startsWith("{")
      ? raw
      : Buffer.from(raw.trim(), "base64").toString("utf8");
    const credJson = JSON.parse(decoded) as ServiceAccount & { private_key?: string; privateKey?: string };
    if (credJson.private_key) credJson.private_key = credJson.private_key.replace(/\\n/g, "\n");
    if (credJson.privateKey) credJson.privateKey = credJson.privateKey.replace(/\\n/g, "\n");
    return initializeApp({ credential: cert(credJson) });
  } catch (error) {
    console.error("[push] FIREBASE_SERVICE_ACCOUNT is invalid", error);
    return null;
  }
}

/** A ringing call is useless after this long, so devices may drop it. */
export const CALL_PUSH_TTL_MS = 30_000;

/**
 * Android notification channels the mobile app creates at start-up (MainActivity). The names must
 * match `NotificationChannels.kt`. A push that names a channel the device does not have yet is
 * shown on Android's default channel, so a missing channel never drops a notification.
 */
export const PUSH_CHANNELS = {
  messages: "katalist_messages",
  calls: "katalist_incoming_calls",
  coey: "katalist_coey",
} as const;

/** Which channel a push belongs to: calls ring, messages are conversation, the rest is Coey. */
export function pushChannelFor(kind: string | undefined): string {
  if (kind === "incoming_call") return PUSH_CHANNELS.calls;
  if (kind === "message" || kind === "mention") return PUSH_CHANNELS.messages;
  return PUSH_CHANNELS.coey;
}

/**
 * The conversation or Thing a push is about. iOS stacks pushes with the same thread id; Android
 * uses it as a tag only where a newer push should replace an older one (see below).
 */
export function pushThreadFor(data: Record<string, string> | undefined): string | undefined {
  if (data?.listId) return `list:${data.listId}`;
  if (data?.thingId) return `thing:${data.thingId}`;
  return undefined;
}

/**
 * Native delivery options for the mobile app. Calls ring at the highest
 * priority and expire quickly; everything else is a normal alert. Every push names its Android
 * channel and iOS thread. Android replaces an earlier notification with the same tag, which is
 * right for a repeated ring or a repeated nudge on one Thing, and wrong for chat, where each
 * message must stay visible; so only calls and Thing pushes carry a tag. These blocks are
 * ignored by web push tokens.
 */
export function nativePushOptions(
  data: Record<string, string> | undefined,
  now: number = Date.now(),
): { android: AndroidConfig; apns: ApnsConfig } {
  const isCall = data?.kind === "incoming_call";
  const thread = pushThreadFor(data);
  const replaces = isCall || (!!data?.thingId && !data?.listId);
  const notification = {
    channelId: pushChannelFor(data?.kind),
    ...(replaces && thread ? { tag: thread } : {}),
  };
  const threadAps = thread ? { "thread-id": thread } : {};
  if (isCall) {
    return {
      android: { priority: "high", ttl: CALL_PUSH_TTL_MS, notification },
      apns: {
        headers: {
          "apns-push-type": "alert",
          "apns-priority": "10",
          "apns-expiration": String(Math.floor((now + CALL_PUSH_TTL_MS) / 1000)),
        },
        payload: { aps: { sound: "default", "interruption-level": "time-sensitive", ...threadAps } },
      },
    };
  }
  return {
    android: { priority: "high", notification },
    apns: {
      headers: { "apns-push-type": "alert", "apns-priority": "10" },
      payload: { aps: { sound: "default", ...threadAps } },
    },
  };
}

/** Pushes the Android app draws itself, with the sender's photo: calls, messages and mentions. */
const AVATAR_PUSH_KINDS = new Set(["incoming_call", "message", "mention"]);

/**
 * Whether this push is sent data-only so the Android app can draw it with the sender's photo.
 * Off unless KATALIST_NATIVE_PUSH is "true": an app build without `KatalistMessagingService`
 * shows nothing for a data-only message, so turn this on only once the builds in use have it.
 */
export function nativeAvatarPush(data: Record<string, string> | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  return AVATAR_PUSH_KINDS.has(data?.kind ?? "") && env.KATALIST_NATIVE_PUSH === "true";
}

export type PushSendResult = {
  sent: number;
  attempted: number;
  reason?: "not_configured" | "no_tokens" | "send_failed" | "delivery_disabled";
};

export async function sendPushDetailed(
  tokens: string[],
  notification: { title: string; body: string },
  data?: Record<string, string>,
): Promise<PushSendResult> {
  if (!outboundDeliveryEnabled()) return { sent: 0, attempted: 0, reason: "delivery_disabled" };
  const clean = [...new Set(tokens.filter(Boolean))];
  if (clean.length === 0) return { sent: 0, attempted: 0, reason: "no_tokens" };
  const app = getAdminApp();
  if (!app) return { sent: 0, attempted: clean.length, reason: "not_configured" };
  try {
    const native = nativePushOptions(data);
    const dataOnly = nativeAvatarPush(data);
    const res = await getMessaging(app).sendEachForMulticast({
      tokens: clean,
      // A data-only message reaches the Android app, which draws it with the sender's photo.
      // iOS and web have no such path, so their alert is carried in their own blocks.
      ...(dataOnly ? {} : { notification }),
      data: dataOnly ? { ...data, title: notification.title, body: notification.body } : data,
      webpush: {
        ...(data?.kind === "incoming_call" ? { headers: { TTL: String(CALL_PUSH_TTL_MS / 1000), Urgency: "high" } } : {}),
        notification: {
          ...(dataOnly ? { title: notification.title, body: notification.body } : {}),
          icon: "/katalist-mark-app.png",
          badge: "/katalist-mark-app.png",
        },
        fcmOptions: { link: data?.url || "/" },
      },
      android: dataOnly ? { priority: native.android.priority, ttl: native.android.ttl } : native.android,
      apns: dataOnly
        ? {
            ...native.apns,
            // mutable-content lets an iOS notification service extension attach the sender's photo.
            payload: {
              aps: { ...native.apns.payload?.aps, alert: { title: notification.title, body: notification.body }, "mutable-content": 1 },
            },
          }
        : native.apns,
    });
    if (res.failureCount) {
      console.error("[push] FCM rejected notifications", res.responses
        .filter((response) => !response.success)
        .map((response) => response.error?.code ?? "unknown"));
    }
    return {
      sent: res.successCount,
      attempted: clean.length,
      ...(res.successCount === 0 ? { reason: "send_failed" } : {}),
    };
  } catch (error) {
    console.error("[push] FCM send failed", error);
    return { sent: 0, attempted: clean.length, reason: "send_failed" };
  }
}

export async function sendPush(
  tokens: string[],
  notification: { title: string; body: string },
  data?: Record<string, string>,
): Promise<number> {
  return (await sendPushDetailed(tokens, notification, data)).sent;
}
