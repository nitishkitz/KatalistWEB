import { createFileRoute } from "@tanstack/react-router";
import { requireAssistantUser, assistantJson } from "@/lib/assistant-route.server";
import { coeyCapabilities } from "../../../../server/lib/coey/capabilities";
export const Route = createFileRoute("/api/coey/capabilities")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          await requireAssistantUser(request);
          return assistantJson({ capabilities: coeyCapabilities() }, 200);
        } catch (e) {
          if (e instanceof Response) return e;
          return assistantJson({ message: "Capabilities could not be loaded." }, 502);
        }
      },
    },
  },
});
