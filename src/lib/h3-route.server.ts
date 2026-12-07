import { H3, type EventHandler } from "h3";

/**
 * Serves an h3 event handler from a TanStack Start server route.
 *
 * The handlers in `server/handlers/**` were written for Nitro's file router.
 * Nitro no longer scans that folder, so every endpoint is registered once, as a
 * Start route, and behaves the same under `vite dev` and in production.
 * h3 utilities used inside the handler (`requireUser(event)`, `readBody`,
 * `getQuery`, `setHeader`, `createError`) keep working, and thrown h3 errors
 * become JSON responses with their status code.
 */
export function fromH3(handler: EventHandler) {
  const app = new H3().all("/**", handler);
  return ({ request }: { request: Request }): Promise<Response> => Promise.resolve(app.fetch(request));
}
