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
 * Native delivery options for the mobile app. Calls ring at the highest
 * priority and expire quickly; everything else is a normal alert. These blocks
 * are ignored by web push tokens and stay inactive until the mobile Firebase
 * config files are added to the app.
 */
export function nativePushOptions(
  data: Record<string, string> | undefined,
  now: number = Date.now(),
): { android: AndroidConfig; apns: ApnsConfig } {
  const isCall = data?.kind === "incoming_call";
  if (isCall) {
    return {
      android: { priority: "high", ttl: CALL_PUSH_TTL_MS },
      apns: {
        headers: {
          "apns-push-type": "alert",
          "apns-priority": "10",
          "apns-expiration": String(Math.floor((now + CALL_PUSH_TTL_MS) / 1000)),
        },
        payload: { aps: { sound: "default", "interruption-level": "time-sensitive" } },
      },
    };
  }
  return {
    android: { priority: "high" },
    apns: {
      headers: { "apns-push-type": "alert", "apns-priority": "10" },
      payload: { aps: { sound: "default" } },
    },
  };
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
    const res = await getMessaging(app).sendEachForMulticast({
      tokens: clean,
      notification,
      data,
      webpush: { fcmOptions: { link: data?.url || "/" } },
      ...nativePushOptions(data),
    });
    if (res.failureCount) {
      console.error("[push] FCM rejected notifications", res.responses
        .filter((response) => !response.success)
        .map((response) => response.error?.code ?? "unknown"));
    }
    return { sent: res.successCount, attempted: clean.length };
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
