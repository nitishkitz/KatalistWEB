import { createFileRoute } from "@tanstack/react-router";
import { fromH3 } from "@/lib/h3-route.server";
import handler from "../../../../../server/handlers/qa/credentials/status.get";

export const Route = createFileRoute("/api/qa/credentials/status")({
  server: { handlers: { GET: fromH3(handler) } },
});
