import { createFileRoute } from "@tanstack/react-router";

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });

const DEFAULT_STUN = ["stun:stun.l.google.com:19302"];

type IceServer = { urls: string | string[]; username?: string; credential?: string };

function list(value: string | undefined): string[] {
  return (value ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

/**
 * STUN and TURN servers for a call. The TURN credential is minted here, on the server, so that it
 * never ships in the browser bundle. Only a signed-in person receives it.
 *
 * Server environment (never prefixed with VITE_):
 *   TURN_URL, TURN_USERNAME, TURN_CREDENTIAL   static TURN credentials (comma-separated URLs)
 *   METERED_DOMAIN, METERED_API_KEY            Metered credentials, fetched at request time
 *   STUN_URLS                                  optional, comma-separated; defaults to Google STUN
 */
async function buildIceServers(): Promise<IceServer[]> {
  const stun = list(process.env.STUN_URLS);
  const base: IceServer[] = [{ urls: stun.length ? stun : DEFAULT_STUN }];

  const domain = process.env.METERED_DOMAIN?.trim();
  const apiKey = process.env.METERED_API_KEY?.trim();
  if (domain && apiKey) {
    try {
      const res = await fetch(`https://${domain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(apiKey)}`);
      if (res.ok) {
        const metered = (await res.json()) as IceServer[];
        if (Array.isArray(metered) && metered.length) return metered;
      }
    } catch {
      // fall through to the static TURN settings, then STUN only
    }
  }

  const turnUrls = list(process.env.TURN_URL);
  if (turnUrls.length) {
    base.push({
      urls: turnUrls,
      username: process.env.TURN_USERNAME?.trim() || undefined,
      credential: process.env.TURN_CREDENTIAL?.trim() || undefined,
    });
  }
  return base;
}

export const Route = createFileRoute("/api/calls/ice-servers")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const authHeader = request.headers.get("authorization");
        const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
        if (!token) return json({ error: "unauthorized" }, 401);

        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data: userData } = await supabaseAdmin.auth.getUser(token);
          if (!userData?.user?.id) return json({ error: "unauthorized" }, 401);

          return json({ iceServers: await buildIceServers() }, 200, { "cache-control": "private, max-age=300" });
        } catch (error) {
          console.error("[calls/ice-servers]", error);
          return json({ error: "Could not load call servers." }, 500);
        }
      },
    },
  },
});
