import { createFileRoute } from "@tanstack/react-router";
import { fromH3 } from "@/lib/h3-route.server";
import handler from "../../../../server/handlers/people/directory.get";

export const Route = createFileRoute("/api/people/directory")({
  server: { handlers: { GET: fromH3(handler) } },
});
