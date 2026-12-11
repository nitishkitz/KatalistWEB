import { createFileRoute } from "@tanstack/react-router";
import { requireAssistantUser, assistantJson } from "@/lib/assistant-route.server";
import {
  readBoundedJson,
  checkRateLimit,
  PayloadTooLargeError,
  ASSISTANT_QUERY_LIMIT,
} from "../../../../server/lib/assistant-limits";
import { Workspace } from "../../../../server/lib/coey/agent/workspace";
import { prepareSetup } from "../../../../server/lib/coey/setup";
import { conversationHistory } from "@/domain/coey/conversation-history";
import { sanitizePreviousPlan } from "@/domain/coey/setup-plan";

/** One setup turn: read the conversation, return a validated plan and the next question. Never writes. */
export const Route = createFileRoute("/api/coey/setup")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const { userId, client } = await requireAssistantUser(request);
          if (!checkRateLimit(`setup:${userId}`, ASSISTANT_QUERY_LIMIT).ok)
            return assistantJson({ message: "Please wait a moment and try again." }, 429);
          const raw = (await readBoundedJson(request)) as { history?: unknown; plan?: unknown };
          const history = conversationHistory(raw?.history);
          if (!history.some((t) => t.role === "user"))
            return assistantJson({ error: "invalid_request", message: "Say what to set up first." }, 400);
          const ws = new Workspace(client, userId);
          await ws.load();
          const people = ws.people
            .filter((p) => !p.me)
            .map((p) => ({ id: p.profile_id, name: p.name, connected: p.connected }));
          const turn = await prepareSetup(history, sanitizePreviousPlan(raw?.plan), { people, timezone: ws.timezone, now: ws.now }, request.signal);
          return assistantJson(turn, 200);
        } catch (e) {
          if (e instanceof Response) return e;
          // Never return a provider or database message to the browser.
          if (e instanceof PayloadTooLargeError)
            return assistantJson({ error: "too_large", message: "That is too long." }, 413);
          if (e instanceof SyntaxError)
            return assistantJson({ error: "invalid_request", message: "Coey could not read that. Try rephrasing." }, 400);
          console.error("[coey/setup]", e);
          return assistantJson({ error: "setup_unavailable", message: "Coey could not prepare the setup right now." }, 502);
        }
      },
    },
  },
});
