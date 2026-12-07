import { defineEventHandler, readBody, createError } from "h3";
import { requireUser } from "../../lib/require-user";

export default defineEventHandler(async (event) => {
  const { client, userId } = await requireUser(event);

  const body = (await readBody(event)) as {
    thingId?: string;
  } | null;

  const thingId = body?.thingId;
  if (!thingId) {
    throw createError({ statusCode: 400, message: "thingId is required." });
  }

  // Early, friendly refusals. The `reopen_thing` RPC repeats every one of these checks on the
  // server, so they are a convenience and not the security boundary.
  const { data: actorRow, error: actorErr } = await client
    .from("actors")
    .select("id")
    .eq("profile_id", userId)
    .eq("kind", "user")
    .maybeSingle();

  if (actorErr || !actorRow) {
    throw createError({ statusCode: 403, message: "Could not resolve caller identity." });
  }

  const { data: thing, error: thingErr } = await client
    .from("things")
    .select("id, owner_actor_id, work_status")
    .eq("id", thingId)
    .maybeSingle();

  if (thingErr || !thing) {
    throw createError({ statusCode: 404, message: "Thing not found." });
  }

  if (thing.owner_actor_id !== actorRow.id) {
    throw createError({ statusCode: 403, message: "Only the Thing Owner can reopen it." });
  }

  if (thing.work_status !== "cancelled" && thing.work_status !== "sorted") {
    throw createError({ statusCode: 400, message: "Only a Cancelled Thing can be reopened." });
  }

  // `things` has no UPDATE policy and the transition trigger freezes a closed Thing, so the
  // reopen happens inside the SECURITY DEFINER RPC, called with the caller's own session. The
  // admin client is never used for this write.
  const { data, error } = await client.rpc("reopen_thing", { p_thing_id: thingId });

  if (error) {
    const raw = typeof error.message === "string" ? error.message : "";
    if (error.code === "42501") {
      throw createError({ statusCode: 403, message: "Only the sender can reopen this." });
    }
    if (raw.includes("Thing not found")) {
      throw createError({ statusCode: 404, message: "Thing not found." });
    }
    if (raw.includes("This is still open.")) {
      throw createError({ statusCode: 409, message: "This is still open." });
    }
    console.error("[things/reopen]", error);
    throw createError({ statusCode: 500, message: "Could not reopen this. Try again." });
  }

  return { ok: true, thing: data };
});
