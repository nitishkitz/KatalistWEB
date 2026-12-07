import { createFileRoute } from "@tanstack/react-router";
import { fromH3 } from "@/lib/h3-route.server";
import handler from "../../../../../server/handlers/qa/evidence/abort.post";

export const Route = createFileRoute("/api/qa/evidence/abort")({
  server: { handlers: { POST: fromH3(handler) } },
});
