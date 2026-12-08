/**
 * QR sign-in for the web, server side (20261208210000_qr_login.sql).
 *
 * start: the browser gets a request id (shown as a QR code) and a secret that
 *        never leaves it; only the secret's SHA-256 is stored.
 * poll:  the browser sends id + secret. Once the Katalist phone app approved the
 *        id, the request is claimed exactly once and the browser receives a
 *        one-time magic-link hash for the approver's account (the same contract
 *        as /api/auth/phone-login), which it exchanges with verifyOtp.
 */
import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { limiterKey, placeholderEmail } from "./phone-auth.ts";
import { withAuthNetworkRetry } from "./supabase-admin.ts";

export const QR_PREFIX = "katalist-login:";

export type QrStart = { ok: true; id: string; secret: string; expiresAt: string; qr: string } | QrFailure;
export type QrPoll =
  | { ok: true; status: "waiting" | "expired" }
  | { ok: true; status: "approved"; token_hash: string; email: string }
  | QrFailure;
export type QrFailure = { ok: false; status: number; code: string; message: string; retryAfterSec?: number };

const fail = (status: number, code: string, message: string, retryAfterSec?: number): QrFailure =>
  ({ ok: false, status, code, message, ...(retryAfterSec ? { retryAfterSec } : {}) });

export const hashSecret = (secret: string) => createHash("sha256").update(secret).digest("hex");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "Chrome on macOS" from a User-Agent; never the full string. */
export function browserLabel(userAgent: string | null | undefined): string {
  const ua = userAgent ?? "";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox"
    : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "A web browser";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android"
    : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

export async function startQrLogin(input: { admin: SupabaseClient; ip: string; userAgent: string | null; maintenance: boolean }): Promise<QrStart> {
  if (input.maintenance) return fail(503, "maintenance", "Katalist is being updated. Please try again shortly.");
  // Shares the persistent sign-in limiter: 30 per address per 15 minutes.
  const secret = randomBytes(32).toString("base64url");
  const { data: limit, error: limitError } = await input.admin.rpc("phone_login_attempt", {
    p_phone_key: limiterKey("phone", `qr:${secret}`),
    p_ip_key: limiterKey("ip", input.ip || "unknown"),
  });
  if (limitError) return fail(503, "unavailable", "Sign-in is temporarily unavailable. Try again.");
  const verdict = limit as { allowed: boolean; retry_after_s: number } | null;
  if (!verdict?.allowed) return fail(429, "rate_limited", "Too many attempts. Wait a few minutes and try again.", verdict?.retry_after_s ?? 900);

  const { data, error } = await input.admin.rpc("qr_login_create", {
    p_secret_hash: hashSecret(secret),
    p_browser_label: browserLabel(input.userAgent),
  });
  const row = (Array.isArray(data) ? data[0] : data) as { id?: string; expires_at?: string } | null;
  if (error || !row?.id || !row.expires_at) return fail(503, "unavailable", "Sign-in is temporarily unavailable. Try again.");
  return { ok: true, id: row.id, secret, expiresAt: row.expires_at, qr: `${QR_PREFIX}${row.id}` };
}

export async function pollQrLogin(input: { admin: SupabaseClient; id: unknown; secret: unknown }): Promise<QrPoll> {
  if (typeof input.id !== "string" || !UUID.test(input.id) || typeof input.secret !== "string" || input.secret.length < 20 || input.secret.length > 200) {
    return fail(400, "invalid", "Invalid sign-in request.");
  }
  const { data, error } = await input.admin.rpc("qr_login_claim", { p_id: input.id, p_secret_hash: hashSecret(input.secret) });
  if (error) return fail(503, "unavailable", "Sign-in is temporarily unavailable. Try again.");
  const row = (Array.isArray(data) ? data[0] : data) as { status?: string; profile_id?: string | null } | null;
  const status = row?.status;
  if (status === "waiting" || status === "expired") return { ok: true, status };
  if (status !== "approved" || !row?.profile_id) return fail(404, "unknown", "This code is no longer valid. Refresh to get a new one.");

  try {
    const { data: found, error: userError } = await input.admin.auth.admin.getUserById(row.profile_id);
    if (userError || !found.user) throw userError ?? new Error("no user");
    let email = found.user.email ?? "";
    if (!email) {
      // Phone-only accounts get the same placeholder address phone sign-in uses, so a link can be issued.
      const phone = found.user.phone ? `+${found.user.phone.replace(/\D/g, "")}` : "";
      if (!phone) throw new Error("account has no sign-in address");
      email = placeholderEmail(phone);
      const { error: updateError } = await input.admin.auth.admin.updateUserById(found.user.id, { email, email_confirm: true });
      if (updateError) throw updateError;
    }
    const link = await withAuthNetworkRetry(async () => {
      const { data: linkData, error: linkError } = await input.admin.auth.admin.generateLink({ type: "magiclink", email });
      if (linkError) throw linkError;
      return linkData;
    }, "generate-link");
    const tokenHash = link.properties?.hashed_token;
    if (!tokenHash) throw new Error("no token");
    return { ok: true, status: "approved", token_hash: tokenHash, email };
  } catch {
    console.error(JSON.stringify({ evt: "qr_login_failed" }));
    return fail(503, "unavailable", "Sign-in is temporarily unavailable. Try again.");
  }
}
