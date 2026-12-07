import { createFileRoute } from "@tanstack/react-router";
import { fromH3 } from "@/lib/h3-route.server";
import handler from "../../../../server/handlers/buckets/add-item.post";

export const Route = createFileRoute("/api/buckets/add-item")({
  server: { handlers: { POST: fromH3(handler) } },
});
