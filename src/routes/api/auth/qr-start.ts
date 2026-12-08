import { createFileRoute } from "@tanstack/react-router";
import { startQrLogin } from "../../../../server/lib/qr-login";
import { getSupabaseAdmin } from "../../../../server/lib/supabase-admin";
import { maintenanceActive } from "@/lib/reset-controls.server";

const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra } });

/** Right-most X-Forwarded-For hop (added by our proxy), for rate limiting only. */
function clientAddress(request: Request): string {
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const hops = (request.headers.get("x-forwarded-for") ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  return hops.length ? hops[hops.length - 1]! : "";
}

/** A new QR sign-in request: the id for the QR code and the browser-only secret. */
export const Route = createFileRoute("/api/auth/qr-start")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const result = await startQrLogin({
          admin: getSupabaseAdmin(),
          ip: clientAddress(request),
          userAgent: request.headers.get("user-agent"),
          maintenance: maintenanceActive(),
        });
        if (!result.ok) {
          return json({ error: result.message, code: result.code }, result.status,
            result.retryAfterSec ? { "retry-after": String(result.retryAfterSec) } : {});
        }
        return json({ id: result.id, secret: result.secret, expires_at: result.expiresAt, qr: result.qr });
      },
    },
  },
});
