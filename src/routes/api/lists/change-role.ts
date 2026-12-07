import { createFileRoute } from "@tanstack/react-router";
import { fromH3 } from "@/lib/h3-route.server";
import handler from "../../../../server/handlers/lists/change-role.post";

export const Route = createFileRoute("/api/lists/change-role")({
  server: { handlers: { POST: fromH3(handler) } },
});
