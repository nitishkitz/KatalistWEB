import { Workspace } from "../../../../server/lib/coey/agent/workspace";
import { createFileRoute } from "@tanstack/react-router";
import { requireAssistantUser, assistantJson } from "@/lib/assistant-route.server";
import {
  readBoundedJson,
  checkRateLimit,
  PayloadTooLargeError,
  ASSISTANT_QUERY_LIMIT,
} from "../../../../server/lib/assistant-limits";
import { conversationHistory } from "@/domain/coey/conversation-history";
import { prepareThought } from "../../../../server/lib/coey/prepare-thought";
export const Route = createFileRoute("/api/coey/prepare-thought")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const { userId, client } = await requireAssistantUser(request);
          if (!checkRateLimit(`thought:${userId}`, ASSISTANT_QUERY_LIMIT).ok)
            return assistantJson(
              { message: "Please wait a moment before preparing another thought." },
              429,
            );
          const raw = (await readBoundedJson(request)) as { history?: unknown };
          const history = conversationHistory(raw?.history);
          if (!history.length)
            return assistantJson(
              { error: "invalid_request", message: "Add a message before preparing a thought." },
              400,
            );
          const ws = new Workspace(client, userId);
          await ws.load();
          return assistantJson(
            {
              proposal: await prepareThought(history, request.signal, fetch, {
                people: ws.people
                  .filter((p) => p.me || p.connected)
                  .map((p) => ({ id: p.profile_id, name: p.me ? "Me" : p.name })),
                timezone: ws.timezone,
                now: new Date(ws.now).toISOString(),
              }),
            },
            200,
          );
        } catch (e) {
          if (e instanceof Response) return e;
          // Never return a provider or database message to the browser.
          if (e instanceof PayloadTooLargeError)
            return assistantJson({ error: "too_large", message: "That is too long." }, 413);
          if (e instanceof SyntaxError)
            return assistantJson(
              { error: "invalid_request", message: "The request body must be valid JSON." },
              400,
            );
          console.error("[coey/prepare-thought]", e);
          return assistantJson(
            { error: "interpretation_unavailable", message: "The thought could not be prepared." },
            502,
          );
        }
      },
    },
  },
});
