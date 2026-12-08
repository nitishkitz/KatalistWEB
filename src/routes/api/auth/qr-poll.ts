import { createFileRoute } from "@tanstack/react-router";
import { pollQrLogin } from "../../../../server/lib/qr-login";
import { getSupabaseAdmin } from "../../../../server/lib/supabase-admin";

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

/** The browser's poll: waiting, expired, or (once) a one-time sign-in hash for the approver. */
export const Route = createFileRoute("/api/auth/qr-poll")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: { id?: unknown; secret?: unknown } = {};
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return json({ error: "Invalid sign-in request.", code: "invalid" }, 400);
        }
        const result = await pollQrLogin({ admin: getSupabaseAdmin(), id: body.id, secret: body.secret });
        if (!result.ok) return json({ error: result.message, code: result.code }, result.status);
        return json(result.status === "approved"
          ? { status: "approved", token_hash: result.token_hash, email: result.email }
          : { status: result.status });
      },
    },
  },
});
