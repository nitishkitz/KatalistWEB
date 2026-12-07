import { createFileRoute } from "@tanstack/react-router";
import { fromH3 } from "@/lib/h3-route.server";
import handler from "../../../../server/handlers/lists/resolve-names.post";

export const Route = createFileRoute("/api/lists/resolve-names")({
  server: { handlers: { POST: fromH3(handler) } },
});
