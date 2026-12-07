import { createFileRoute } from "@tanstack/react-router";
import { fromH3 } from "@/lib/h3-route.server";
import handler from "../../../../server/handlers/things/reopen.post";

export const Route = createFileRoute("/api/things/reopen")({
  server: { handlers: { POST: fromH3(handler) } },
});
