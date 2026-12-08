import type { Plugin } from "vite";
import { defineConfig, loadEnv } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";
import { grokPwaPlugin } from "./tooling/vite/grok-pwa-plugin.mjs";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { maintenanceActive } from "./src/lib/reset-controls.server.ts";

function resetMaintenancePlugin(): Plugin {
  return {
    name: "katalist:reset-maintenance",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((_req, res, next) => {
        if (!maintenanceActive()) return next();
        res.statusCode = 503;
        res.setHeader("content-type", "application/json");
        res.setHeader("cache-control", "no-store");
        res.setHeader("retry-after", "300");
        res.end(JSON.stringify({ error: "maintenance" }));
      });
    },
  };
}

/**
 * Dev-middleware equivalent of server/lib/require-user.ts. Vite middleware
 * gets a raw Node req, not an H3Event, so this reads the Authorization
 * header directly instead of sharing that helper.
 */
async function requireUserFromReq(req: import("node:http").IncomingMessage) {
  const authHeader = req.headers["authorization"];
  const token = typeof authHeader === "string" && authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length)
    : null;
  if (!token) return null;

  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !anonKey) return null;

  const client = createSupabaseClient(url, anonKey, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const { data, error } = await client.auth.getUser(token);
  if (error || !data?.user) return null;

  return { userId: data.user.id, client };
}

/**
 * Finish PGLite bootstrap during dev-server setup (before traffic). Vite awaits
 * async `configureServer` hooks. Production: `src/lib/db` kicks `ensureDbReady`
 * on import.
 */
function pgliteBootstrapPlugin(): Plugin {
  return {
    name: "app-builder:pglite-bootstrap",
    apply: "serve",
    async configureServer(server) {
      try {
        const mod = (await server.ssrLoadModule("/src/lib/db.ts")) as {
          ensureDbReady?: () => Promise<void>;
        };
        if (typeof mod.ensureDbReady === "function") {
          await mod.ensureDbReady();
        }
      } catch (err) {
        console.error("[app-builder] DB bootstrap failed:", err);
        throw err;
      }
    },
  };
}

/**
 * Live-preview OAuth popup — handled HERE so the agent never has to create a
 * `/auth/popup` route (and cannot break it by scaffolding a React page that
 * paints the full app shell in the popup).
 *
 * `signIn` (client.ts) opens `/auth/popup?providerId=…` in a top-level window.
 * This middleware runs before TanStack Start, calls `handleAuthPopupRequest`,
 * and returns the 302 / completion HTML. Deployed apps do not use the popup
 * (full-page OAuth redirect), so `apply: "serve"` is enough.
 */
function authPopupPlugin(): Plugin {
  return {
    name: "app-builder:auth-popup",
    apply: "serve",
    configureServer(server) {
      // Register immediately (not in a returned post-hook) so we run BEFORE
      // TanStack Start / the SPA HTML fallback. A model-authored
      // `src/routes/auth/popup.tsx` React page must never win this path.
      server.middlewares.use(async (req, res, next) => {
        try {
          const rawUrl = req.url ?? "";
          const pathOnly = rawUrl.split("?", 1)[0] ?? "";
          if (pathOnly !== "/auth/popup") {
            next();
            return;
          }
          if ((req.method ?? "GET").toUpperCase() !== "GET") {
            res.statusCode = 405;
            res.setHeader("content-type", "text/plain; charset=utf-8");
            res.end("Method Not Allowed");
            return;
          }

          const host = String(
            req.headers["x-forwarded-host"] ?? req.headers.host ?? "localhost:8080",
          );
          const proto = String(
            req.headers["x-forwarded-proto"] ??
              ((req.socket as { encrypted?: boolean } | undefined)?.encrypted ? "https" : "http"),
          );
          const requestHeaders = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (value === undefined) continue;
            if (Array.isArray(value)) {
              for (const v of value) requestHeaders.append(key, v);
            } else {
              requestHeaders.set(key, value);
            }
          }
          // Ensure Host is the public preview host so Better Auth's dynamic
          // baseURL / redirect_uri match the popup origin.
          if (!requestHeaders.has("host")) requestHeaders.set("host", host);

          const request = new Request(`${proto}://${host}${rawUrl}`, {
            method: "GET",
            headers: requestHeaders,
          });

          const mod = (await server.ssrLoadModule("/src/lib/auth/popup.server.ts")) as {
            handleAuthPopupRequest: (req: Request) => Promise<Response>;
          };
          const response = await mod.handleAuthPopupRequest(request);

          res.statusCode = response.status;
          // Preserve multiple Set-Cookie headers (OAuth state + session).
          const setCookies =
            typeof response.headers.getSetCookie === "function"
              ? response.headers.getSetCookie()
              : [];
          response.headers.forEach((value, key) => {
            if (key.toLowerCase() === "set-cookie") return;
            res.setHeader(key, value);
          });
          for (const cookie of setCookies) {
            res.appendHeader("set-cookie", cookie);
          }
          const body = Buffer.from(await response.arrayBuffer());
          res.end(body);
        } catch (err) {
          console.error("[app-builder] /auth/popup handler failed:", err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader("content-type", "text/plain; charset=utf-8");
            res.end("auth popup failed");
          }
        }
      });
    },
  };
}

// `0.0.0.0:8080` is the live-preview contract — don't change host/port.
// Keep `nitro` out of `vite dev`: enabled there it opens a second port and
// breaks the single-port live preview. Include it for `vite build` (Vercel /
// Netlify) AND `vite preview` — Nitro never emits dist/server/server.js, so
// Start's preview plugin cannot serve a Nitro build on its own.
// Every HTTP endpoint is a TanStack Start route under `src/routes/api/`
// (Nitro-style handlers live in `server/handlers/` and are wrapped with
// `fromH3`), so dev and production serve the same code. Nitro only adds
// `server/routes/` (voice WebSocket, Supabase proxy) and `server/middleware/`.
export default defineConfig(({ command, isPreview, mode }) => {
  // Vite exposes only VITE_* to the browser, but private .env.local values
  // also need to reach API handlers in the local server process.
  const privateEnv = loadEnv(mode, process.cwd(), "");
  for (const [key, value] of Object.entries(privateEnv)) {
    if (process.env[key] === undefined && value !== undefined) {
      process.env[key] = value;
    }
  }
  return ({
  // Keep application dependency bundles separate from standalone design-preview
  // servers rooted in this repository; sharing a cache invalidates lazy routes.
  cacheDir: "node_modules/.vite-katalist-app",
  server: {
    host: "0.0.0.0",
    port: 8080,
    strictPort: true,
    proxy: {
      // Match the production Nitro proxy, which is absent from vite dev.
      "^/supabase/(auth|rest|storage|functions)/v1(/|$)": {
        target: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL ||
          loadEnv(mode, process.cwd(), "").SUPABASE_URL ||
          loadEnv(mode, process.cwd(), "").VITE_SUPABASE_URL,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/supabase/, ""),
        configure: (proxy) => {
          proxy.on("proxyReq", (request) => request.removeHeader("cookie"));
        },
      },
    },
  },
  preview: {
    host: "0.0.0.0",
    port: 8080,
    strictPort: true,
  },
  resolve: { tsconfigPaths: true },
  plugins: [
    resetMaintenancePlugin(),
    pgliteBootstrapPlugin(),
    // Before tanstackStart so /auth/popup never falls through to the SPA.
    authPopupPlugin(),
    // PWA head + ?install=1 tutorial page; runs before Start/Nitro.
    grokPwaPlugin(),
    tailwindcss(),
    tanstackStart(),
    ...(command === "build" || isPreview
      ? [
          nitro({
            preset: process.env.NITRO_PRESET || (process.env.NETLIFY ? "netlify" : "vercel"),
            // Auto-registers server/middleware/* (the PWA install page +
            // manifest + head-tag middleware). Nitro v3 defaults serverDir to
            // false, so removing this silently unwires /?install=1 on deploys.
            serverDir: "./server",
            // Coey voice relay (plan Task 6): WebSocket upgrade on the same deployment.
            features: { websocket: true },
          }),
        ]
      : []),
    viteReact(),
  ],
  });
});
