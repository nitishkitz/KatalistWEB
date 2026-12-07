import { createFileRoute } from "@tanstack/react-router";
import { fromH3 } from "@/lib/h3-route.server";
import handler from "../../../../../server/handlers/qa/evidence/cleanup.post";

export const Route = createFileRoute("/api/qa/evidence/cleanup")({
  server: { handlers: { POST: fromH3(handler) } },
});
