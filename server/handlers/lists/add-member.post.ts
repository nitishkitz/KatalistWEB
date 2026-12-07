import { defineEventHandler, readBody, createError } from "h3";
import { requireUser } from "../../lib/require-user";
import { resolvePersonToProfileId } from "../../lib/resolve-person";

/** Messages the add_list_member RPC raises on purpose. Anything else is a database message
 * and never reaches the client. */
const FRIENDLY_RPC_MESSAGES = new Set([
  "only the List Owner can add members",
  "unknown person",
  "Owner is not a member row",
]);
const CONNECT_FIRST = "connect in Team before adding this member";

export default defineEventHandler(async (event) => {
  const { client } = await requireUser(event);

  const body = (await readBody(event)) as {
    listId?: string;
    personId?: string;
    role?: "collaborator" | "view_only";
  } | null;

  const { listId, personId, role = "collaborator" } = body || {};

  if (!listId || !personId) {
    throw createError({ statusCode: 400, message: "listId and personId are required." });
  }

  // 1. Resolve personId to a profile id by exact id only (actor id or profile id), scoped to what
  // the caller can see. No name matching, no demo persona fallback, no account creation.
  const targetProfileId = await resolvePersonToProfileId(client, personId, { allowNameMatch: false });
  if (!targetProfileId) {
    throw createError({ statusCode: 404, message: "No Katalist account uses that number. Invite them first." });
  }

  // 2. Delegate the actual membership write to the secured RPC, which
  // enforces "only the List Owner may add members" and the connection rule via auth.uid() itself.
  const { data: member, error } = await client.rpc("add_list_member", {
    p_list_id: listId,
    p_profile_id: targetProfileId,
    p_role: role,
  });

  if (error) {
    if (error.message?.includes(CONNECT_FIRST)) {
      throw createError({ statusCode: 409, message: "Connect with them in Team first, then add them to this List." });
    }
    const friendly = FRIENDLY_RPC_MESSAGES.has(error.message) ? error.message : "Failed to add list member.";
    throw createError({ statusCode: 403, message: friendly });
  }

  return {
    ok: true,
    member,
    profileId: targetProfileId,
  };
});
