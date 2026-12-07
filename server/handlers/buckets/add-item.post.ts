import { defineEventHandler, readBody, createError } from "h3";
import { requireUser } from "../../lib/require-user";

const KNOWN_ERRORS: Record<string, number> = {
  "Bucket not found": 404,
  "Thing not found": 404,
  "List not found": 404,
  "add exactly one Thing or one List": 400,
};

export default defineEventHandler(async (event) => {
  const { client } = await requireUser(event);

  const body = (await readBody(event)) as {
    bucketId?: string;
    thingId?: string;
    listId?: string;
  } | null;

  const { bucketId, thingId, listId } = body || {};

  if (!bucketId || (!thingId && !listId)) {
    throw createError({ statusCode: 400, message: "bucketId and either thingId or listId are required." });
  }

  // add_to_bucket enforces bucket ownership and that the caller can already
  // view the referenced Thing/List before creating the reference.
  const { data: inserted, error } = await client.rpc("add_to_bucket", {
    p_bucket_id: bucketId,
    p_thing_id: thingId || null,
    p_list_id: listId || null,
  });

  if (error) {
    // Only the sentences the RPC raises on purpose reach the browser; anything else is generic.
    const known = KNOWN_ERRORS[(error.message ?? "").trim()];
    if (known) throw createError({ statusCode: known, message: error.message.trim() });
    console.error("[buckets/add-item]", error);
    throw createError({ statusCode: 403, message: "Could not add this. Try again." });
  }

  return { ok: true, data: inserted };
});
