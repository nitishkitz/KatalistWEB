import { createFileRoute } from "@tanstack/react-router";
import { requireAssistantUser, assistantJson } from "@/lib/assistant-route.server";
import {
  readBoundedJson,
  checkRateLimit,
  ASSISTANT_QUERY_LIMIT,
} from "../../../../server/lib/assistant-limits";
import {
  durableConversationsEnabled,
  validConversationId,
  saveConversation,
  loadConversation,
} from "../../../../server/lib/coey/conversation-store";
const json = (value: unknown, status = 200) => assistantJson(value, status);
export const Route = createFileRoute("/api/coey/conversation")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const { userId, client } = await requireAssistantUser(request);
          if (!durableConversationsEnabled())
            return json(
              { message: "Discussion is kept for this signed-in session only.", durable: false },
              503,
            );
          const url = new URL(request.url),
            id = url.searchParams.get("id"),
            context = url.searchParams.get("context") === "home" ? "home" : "work";
          if (!validConversationId(id)) return json({ message: "Invalid conversation." }, 400);
          const data = await loadConversation(client, userId, id, context);
          return data ? json(data) : json({ message: "Conversation not found." }, 404);
        } catch (e) {
          if (e instanceof Response) return e;
          return json({ message: "The conversation could not be loaded." }, 502);
        }
      },
      POST: async ({ request }) => {
        try {
          const { userId, client } = await requireAssistantUser(request);
          if (!durableConversationsEnabled())
            return json({ message: "Durable conversation storage is not active." }, 503);
          if (!checkRateLimit(`conversation:${userId}`, ASSISTANT_QUERY_LIMIT).ok)
            return json({ message: "Please wait before saving again." }, 429);
          const body = (await readBoundedJson(request)) as Record<string, unknown>;
          if (
            !validConversationId(body.id) ||
            (body.context !== "work" && body.context !== "home") ||
            !Number.isInteger(body.revision) ||
            typeof body.state !== "object" ||
            !body.state ||
            Array.isArray(body.state)
          )
            return json({ message: "Invalid conversation." }, 400);
          return json(
            await saveConversation(client, {
              id: body.id,
              context: body.context,
              revision: body.revision as number,
              state: body.state as Record<string, unknown>,
            }),
          );
        } catch (e) {
          if (e instanceof Response) return e;
          return json(
            {
              message:
                e instanceof Error && e.message === "conversation_conflict"
                  ? "This discussion changed in another session. Reload before saving."
                  : "The conversation was not saved.",
            },
            e instanceof Error && e.message === "conversation_conflict" ? 409 : 502,
          );
        }
      },
      DELETE: async ({ request }) => {
        try {
          const { userId, client } = await requireAssistantUser(request);
          if (!durableConversationsEnabled())
            return json({ message: "Durable conversation storage is not active." }, 503);
          const id = new URL(request.url).searchParams.get("id");
          if (!validConversationId(id)) return json({ message: "Invalid conversation." }, 400);
          const { error } = await client
            .from("coey_conversations" as never)
            .delete()
            .eq("id", id)
            .eq("owner_profile_id", userId);
          if (error) throw error;
          return json({ deleted: true });
        } catch (e) {
          if (e instanceof Response) return e;
          return json({ message: "The conversation could not be deleted." }, 502);
        }
      },
    },
  },
});
