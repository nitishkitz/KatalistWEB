import { createFileRoute } from "@tanstack/react-router";
import { fromH3 } from "@/lib/h3-route.server";
import handler from "../../../../server/handlers/lists/remove-member.post";

export const Route = createFileRoute("/api/lists/remove-member")({
  server: { handlers: { POST: fromH3(handler) } },
});
