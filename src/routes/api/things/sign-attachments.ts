import { createFileRoute } from "@tanstack/react-router";
import { fromH3 } from "@/lib/h3-route.server";
import handler from "../../../../server/handlers/things/sign-attachments.post";

export const Route = createFileRoute("/api/things/sign-attachments")({
  server: { handlers: { POST: fromH3(handler) } },
});
