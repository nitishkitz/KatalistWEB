import { createFileRoute } from "@tanstack/react-router";
import { requireAssistantUser, assistantJson } from "@/lib/assistant-route.server";
import { readBoundedJson, PayloadTooLargeError } from "../../../../server/lib/assistant-limits";
import { explainFile, ExplainFileError } from "../../../../server/lib/coey/explain-file";

/** One short model call per request: a small file, one part of a large file, or the final combine step. */
export const Route = createFileRoute("/api/coey/explain-file")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const { userId } = await requireAssistantUser(request);
          const body = await readBoundedJson(request);
          return assistantJson(await explainFile(body, { userId, signal: request.signal }));
        } catch (e) {
          if (e instanceof Response) return e;
          if (e instanceof ExplainFileError) {
            const res = assistantJson({ message: e.message }, e.status);
            if (e.retryAfterSec) res.headers.set("retry-after", String(e.retryAfterSec));
            return res;
          }
          if (e instanceof PayloadTooLargeError) return assistantJson({ message: "That part is too long." }, 413);
          if (e instanceof SyntaxError) return assistantJson({ message: "The request body must be valid JSON." }, 400);
          // Never return a provider message to the browser.
          return assistantJson({ message: "File explanations are temporarily unavailable." }, 502);
        }
      },
    },
  },
});
