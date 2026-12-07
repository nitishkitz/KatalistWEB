import { createFileRoute } from "@tanstack/react-router";
import { requireAssistantUser, assistantJson } from "@/lib/assistant-route.server";
import {
  readBoundedJson,
  checkRateLimit,
  ASSISTANT_QUERY_LIMIT,
} from "../../../../server/lib/assistant-limits";
import { findReferenceImages } from "../../../../server/lib/coey/reference-images";
export const Route = createFileRoute("/api/coey/reference-images")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const { userId } = await requireAssistantUser(request);
          if (!checkRateLimit(`reference-images:${userId}`, ASSISTANT_QUERY_LIMIT).ok)
            return assistantJson({ message: "Please wait before searching again." }, 429);
          const body = (await readBoundedJson(request)) as { query?: unknown };
          if (typeof body.query !== "string" || !body.query.trim() || body.query.length > 160)
            return assistantJson(
              { message: "Enter a public image topic up to 160 characters." },
              400,
            );
          return assistantJson({
            images: await findReferenceImages(body.query, request.signal),
            provider: "Wikimedia Commons",
          });
        } catch (e) {
          if (e instanceof Response) return e;
          return assistantJson(
            {
              message:
                "Reference images could not be loaded. Try another topic or try again later.",
            },
            502,
          );
        }
      },
    },
  },
});
