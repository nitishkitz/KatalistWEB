import { supabase } from "@/integrations/supabase/client";
import { callUngeneratedRpc } from "@/integrations/supabase/rpcs";
import type { Importance, Pace, ThingFile, WorkStatus } from "@/domain/thing";
import { isPreviewMode } from "@/lib/session-mode";
import { extractErrorMessage, isNetworkError } from "@/lib/domain-error";
import { toast } from "sonner";
import { authedFetch } from "@/lib/authed-fetch";
import { rpcAddThingReferences } from "@/features/thing-references/rpc";
import type { ThingReference } from "@/features/thing-references/thing-reference";
import { DEMO_ACTOR_BY_KEY } from "@/features/demo/identities";
import {
  NUDGE_SENT_RESULT,
  friendlyNudgeError,
  parseNudgeResult,
  type NudgeResult,
} from "./nudge-copy";
import {
  addCommentLocal,
  addListMemberLocal,
  addBucketRef,
  addThingFileLocal,
  catchLocal,
  changeListRoleLocal,
  createBucketLocal,
  createListLocal,
  deleteBucketLocal,
  getListById,
  getThing,
  nudgeLocal,
  patchThing,
  reassignLocal,
  removeBucketRef,
  removeListMemberLocal,
  renameBucketLocal,
  setDueLocal,
  setImportanceLocal,
  setPaceLocal,
  setCourtLaneLocal,
  setStatusLocal,
  reopenLocalThing,
  restoreLocal,
  shredLocal,
  snoozeLocal,
  unsnoozeLocal,
  tossLocalThing,
} from "./local-state";

export type MutableWorkStatus = Extract<WorkStatus, "not_started" | "under_progress">;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value?: string | null): value is string {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

async function resolveToActorUuid(actorOrProfileOrKey: string): Promise<string | null> {
  const raw = (actorOrProfileOrKey || "").trim();
  if (!raw) return null;

  if (UUID_REGEX.test(raw)) {
    try {
      const { data: actor } = await supabase.from("actors").select("id").eq("id", raw).maybeSingle();
      if (actor?.id) return actor.id;
      const { data: byProfile } = await supabase.from("actors").select("id").eq("profile_id", raw).maybeSingle();
      if (byProfile?.id) return byProfile.id;
    } catch {
      // fallback
    }
    return raw;
  }

  const key = raw.replace(/^p-/, "").toLowerCase();
  const demoPersona = Object.values(DEMO_ACTOR_BY_KEY).find(
    (p) => p.id === raw || p.id === `p-${key}` || p.name.toLowerCase().includes(key),
  );
  const searchName = demoPersona ? demoPersona.name.split(" ")[0] : key;

  try {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, display_name")
      .ilike("display_name", `%${searchName}%`)
      .limit(5);

    if (profiles && profiles.length > 0) {
      const profileIds = profiles.map((p) => p.id);
      const { data: actors } = await supabase
        .from("actors")
        .select("id, profile_id")
        .in("profile_id", profileIds)
        .limit(1);
      if (actors && actors.length > 0) {
        return actors[0]!.id;
      }
    }

    const { data: assignable } = await supabase.rpc("list_assignable_people");
    if (assignable && assignable.length > 0) {
      const hit = assignable.find(
        (a) => a.actor_id === raw || a.display_name?.toLowerCase().includes(key),
      );
      if (hit?.actor_id) return hit.actor_id;
    }
  } catch {
    // ignore
  }

  return null;
}

type DirectoryPerson = { profile_id?: string | null; actor_id?: string | null };

/**
 * Assignment RPCs only accept actor ids, but List members, mentions and the
 * team directory frequently carry the person's profile id instead. Resolve
 * whatever id we were handed to the actor id the database expects; if nothing
 * resolves, return the original id and let the RPC report the real error.
 */
export async function resolveAssigneeActorId(id: string): Promise<string> {
  const raw = (id || "").trim();
  if (!raw) return raw;
  if (!isUuid(raw)) return (await resolveToActorUuid(raw)) ?? raw;
  try {
    const { data: assignable } = await supabase.rpc("list_assignable_people");
    if (assignable?.some((a) => a.actor_id === raw)) return raw;
  } catch {
    // fall through to direct lookups
  }
  try {
    const { data: actor } = await supabase.from("actors").select("id").eq("id", raw).maybeSingle();
    if (actor?.id) return actor.id;
    const { data: byProfile } = await supabase.from("actors").select("id").eq("profile_id", raw).maybeSingle();
    if (byProfile?.id) return byProfile.id;
  } catch {
    // actors is RLS-scoped to the caller; the server directory covers other people
  }
  try {
    const res = await authedFetch("/api/people/directory");
    if (res.ok) {
      const json = (await res.json()) as { people?: DirectoryPerson[] };
      const hit = json.people?.find((p) => p.profile_id === raw || p.actor_id === raw);
      if (hit?.actor_id) return hit.actor_id;
    }
  } catch {
    // fall through
  }
  return raw;
}

async function liveRpc<T>(fn: () => PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await fn();
  if (error) throw error;
  return data;
}

/** The local demo store is only a legitimate fallback in builds that explicitly enable demo mode. */
function demoBackendAllowed(): boolean {
  return (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_KATALIST_DEMO_MODE === "true";
}

async function runDomainMutation<T>(handlers: {
  live: () => Promise<T>;
  preview: () => T;
  thingId?: string;
  objectId?: string;
}): Promise<T> {
  if (isPreviewMode()) return handlers.preview();
  const idToCheck = handlers.thingId ?? handlers.objectId;
  if (idToCheck && !isUuid(idToCheck)) {
    return handlers.preview();
  }
  try {
    return await handlers.live();
  } catch (error: unknown) {
    // Against a real backend the local demo store knows nothing about the
    // caller's data, so falling back to it replaced the real failure (e.g.
    // "unknown assignee") with a misleading "That List isn't available."
    if (!demoBackendAllowed()) throw error;
    const msg = extractErrorMessage(error) ?? "";
    if (
      msg.includes("Thing not found") ||
      msg.includes("not found") ||
      msg.includes("invalid input syntax for type uuid") ||
      msg.includes("not authenticated") ||
      msg.includes("unknown assignee") ||
      msg.includes("already holds")
    ) {
      return handlers.preview();
    }
    throw error;
  }
}

export async function rpcCatchThing(thingId: string, pace: Pace = "next") {
  return runDomainMutation({
    thingId,
    live: () => liveRpc(() => supabase.rpc("catch_thing", { p_thing_id: thingId, p_personal_pace: pace })),
    preview: () => {
      catchLocal(thingId, pace);
      return null as never;
    },
  });
}

export async function rpcSetPersonalPace(thingId: string, pace: Pace) {
  return runDomainMutation({
    thingId,
    live: async () => {
      const write = () => liveRpc(() => supabase.rpc("set_personal_pace", { p_thing_id: thingId, p_personal_pace: pace }));
      try {
        return await write();
      } catch (error) {
        if (!isNetworkError(error)) throw error;
        // Setting a pace is idempotent, so one retry is safe when the
        // response was lost or the connection briefly dropped.
        await new Promise((resolve) => setTimeout(resolve, 300));
        return write();
      }
    },
    preview: () => {
      setPaceLocal(thingId, pace);
      return null as never;
    },
  });
}

export async function rpcSetOwnerImportance(thingId: string, importance: Importance) {
  return runDomainMutation({
    thingId,
    live: () =>
      liveRpc(() =>
        supabase.rpc("set_owner_importance", {
          p_thing_id: thingId,
          p_owner_importance: importance,
        }),
      ),
    preview: () => {
      setImportanceLocal(thingId, importance);
      return null as never;
    },
  });
}

export async function rpcSetWorkStatus(thingId: string, status: MutableWorkStatus) {
  return runDomainMutation({
    thingId,
    live: () => liveRpc(() => supabase.rpc("set_work_status", { p_thing_id: thingId, p_work_status: status })),
    preview: () => {
      setStatusLocal(thingId, status);
      return null as never;
    },
  });
}

/** The database has not had the migration that adds this function yet (PostgREST / Postgres codes). */
function isMissingFunction(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === "PGRST202" || code === "42883";
}

/**
 * Catch a Thing and immediately mark it In Progress. In the product model,
 * catching === starting work, so these always happen together.
 *
 * One transaction (`catch_and_start`). With no pace the personal lane follows
 * the owner's importance, the same rule as mobile (review 7 Dec 2026, D1/D2).
 * Databases without that migration fall back to the two separate calls.
 */
export async function rpcCatchAndStart(thingId: string, pace: Pace | null = null) {
  return runDomainMutation({
    thingId,
    live: async () => {
      const { error } = await callUngeneratedRpc("catch_and_start", { p_thing_id: thingId, p_personal_pace: pace });
      if (!error) return;
      if (!isMissingFunction(error)) throw error;
      await liveRpc(() => callUngeneratedRpc("catch_thing", { p_thing_id: thingId, p_personal_pace: pace }));
      await liveRpc(() => supabase.rpc("set_work_status", { p_thing_id: thingId, p_work_status: "under_progress" }));
    },
    preview: () => {
      catchLocal(thingId, pace ?? "next");
      setStatusLocal(thingId, "under_progress");
    },
  });
}

/** Pass `dueAt: null` to remove the due date; the time flag is then always false. */
export async function rpcSetDue(thingId: string, dueAt: string | null, dueHasTime: boolean) {
  const hasTime = dueAt === null ? false : dueHasTime;
  return runDomainMutation({
    thingId,
    live: () => liveRpc(() => supabase.rpc("set_due", { p_thing_id: thingId, p_due_at: dueAt, p_due_has_time: hasTime })),
    preview: () => {
      setDueLocal(thingId, dueAt, hasTime);
      return null as never;
    },
  });
}

/**
 * Snooze a Thing privately until a future time (June BRD v1.1 swipe-left).
 * Never mutates the shared Thing — writes only to the caller's thing_snooze row.
 */
export async function rpcSnoozeThing(thingId: string, snoozedUntil: Date) {
  return runDomainMutation({
    thingId,
    live: () =>
      liveRpc(() =>
        supabase.rpc("snooze_thing", {
          p_thing_id: thingId,
          p_snoozed_until: snoozedUntil.toISOString(),
        }),
      ),
    preview: () => {
      snoozeLocal(thingId, snoozedUntil.getTime());
      return null as never;
    },
  });
}

/** Wake a snoozed Thing early. */
export async function rpcUnsnoozeThing(thingId: string) {
  return runDomainMutation({
    thingId,
    live: () => liveRpc(() => supabase.rpc("unsnooze_thing", { p_thing_id: thingId })),
    preview: () => {
      unsnoozeLocal(thingId);
      return null as never;
    },
  });
}

export type NudgeReason = "waiting_for_catch" | "quiet" | "due_soon" | "stale" | "repeated_handoff";

/**
 * Nudge a Thing's holder (decision D25: one manual nudge per holder-local day; a second tap, or a
 * tap while the holder is off, is queued for their next working start). The result says which.
 * A refusal carries friendly copy when the server named a reason (`nudge_limit`, `not_connected`,
 * `nudge_blocked`, `thing_closed`).
 */
export async function rpcNudgeThing(thingId: string, reason?: NudgeReason): Promise<NudgeResult> {
  return runDomainMutation({
    thingId,
    live: async () => {
      let data: unknown;
      try {
        data = await liveRpc(() =>
          callUngeneratedRpc("nudge_thing_v2", {
            p_thing_id: thingId,
            ...(reason ? { p_reason: reason } : {}),
          }),
        );
      } catch (error) {
        throw friendlyNudgeError(error);
      }
      const result = parseNudgeResult(data);
      // Best-effort push to the assignee so they are notified even when the app
      // is closed. Only a nudge recorded now has anything to push, and a failed
      // push never blocks or rejects the nudge itself.
      if (result.status === "sent") {
        try {
          if (typeof window !== "undefined") {
            void authedFetch("/api/nudges/notify", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ thingId }),
            }).catch(() => {});
          }
        } catch {
          // push is best-effort
        }
      }
      return result;
    },
    preview: () => {
      nudgeLocal(thingId);
      return NUDGE_SENT_RESULT;
    },
  });
}

export async function rpcSortThing(thingId: string) {
  return runDomainMutation({
    thingId,
    live: () =>
      liveRpc(() =>
        supabase.rpc("sort_thing", {
          p_thing_id: thingId,
        }),
      ),
    preview: () => {
      setStatusLocal(thingId, "sorted");
      return null as never;
    },
  });
}

export async function rpcCancelThing(thingId: string, reason?: string) {
  return runDomainMutation({
    thingId,
    live: () =>
      liveRpc(() =>
        supabase.rpc("cancel_thing", {
          p_thing_id: thingId,
          p_reason: reason,
        }),
      ),
    preview: () => {
      setStatusLocal(thingId, "cancelled");
      return null as never;
    },
  });
}

export async function rpcReopenThing(thingId: string) {
  return runDomainMutation({
    thingId,
    live: async () => {
      try {
        if (typeof window !== "undefined") {
          const res = await authedFetch("/api/things/reopen", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ thingId }),
          });
          if (res.ok) return null as never;
        }
      } catch {
        // ignore and fallback to rpc
      }
      return liveRpc(() =>
        callUngeneratedRpc("reopen_thing", {
          p_thing_id: thingId,
        }),
      );
    },
    preview: () => {
      reopenLocalThing(thingId);
      return null as never;
    },
  });
}

export async function rpcCreateThing(input: {
  title: string;
  context: "work" | "home";
  ownerImportance?: Importance;
  listId?: string;
  assigneeActorId?: string;
  dueAt?: string;
  dueHasTime?: boolean;
  files?: ThingFile[];
  /** Source Things this new Thing refers to. Read-only links: the sources are never changed. */
  references?: ThingReference[];
}) {
  return runDomainMutation({
    live: async () => {
      const assigneeActorId = input.assigneeActorId
        ? await resolveAssigneeActorId(input.assigneeActorId)
        : undefined;
      const created = await liveRpc(() =>
        supabase.rpc("create_thing", {
          p_title: input.title,
          p_context: input.context,
          p_owner_importance: input.ownerImportance ?? "next",
          p_list_id: input.listId,
          p_assignee_actor_id: assigneeActorId,
          p_due_at: input.dueAt,
          p_due_has_time: input.dueHasTime,
          p_notes: input.files?.length ? JSON.stringify({ files: input.files }) : undefined,
        }),
      );
      if (input.files?.length && created?.id && getThing(created.id)) {
        for (let i = 0; i < input.files.length; i++) {
          addThingFileLocal(created.id, input.files[i]);
        }
      }
      if (input.references?.length && created?.id) {
        // The Thing already exists, so a reference failure must not look like a failed create (a retry would duplicate it).
        try {
          await rpcAddThingReferences(created.id, input.references);
        } catch (err) {
          console.error("Could not save Thing references:", err);
          toast.error("The Thing was created, but its references could not be saved.");
        }
      }
      return created;
    },
    preview: () => {
      const created = tossLocalThing({
        title: input.title,
        context: input.context,
        ownerImportance: input.ownerImportance,
        listId: input.listId,
        assigneeId: input.assigneeActorId,
        dueAt: input.dueAt,
        dueHasTime: input.dueHasTime,
        files: input.files,
      });
      if (input.references?.length && created?.id) void rpcAddThingReferences(created.id, input.references);
      return created as never;
    },
  });
}

export async function rpcReassignThing(thingId: string, assigneeActorId: string) {
  return runDomainMutation({
    thingId,
    live: async () => {
      const targetActorId = await resolveAssigneeActorId(assigneeActorId);

      if (!isUuid(targetActorId)) {
        reassignLocal(thingId, assigneeActorId);
        return null as never;
      }

      return liveRpc(() =>
        supabase.rpc("reassign_thing", {
          p_thing_id: thingId,
          p_new_assignee_actor_id: targetActorId,
        }),
      );
    },
    preview: () => {
      reassignLocal(thingId, assigneeActorId);
      return null as never;
    },
  });
}

export async function rpcAssignThing(thingId: string, assigneeActorId: string) {
  return runDomainMutation({
    thingId,
    live: async () => {
      const targetActorId = await resolveAssigneeActorId(assigneeActorId);

      if (!isUuid(targetActorId)) {
        reassignLocal(thingId, assigneeActorId);
        return null as never;
      }

      return liveRpc(() =>
        supabase.rpc("assign_thing", {
          p_thing_id: thingId,
          p_assignee_actor_id: targetActorId,
        }),
      );
    },
    preview: () => {
      reassignLocal(thingId, assigneeActorId);
      return null as never;
    },
  });
}

export async function rpcAssignOutsideKatalist(input: {
  thingId: string;
  displayName: string;
  email?: string;
  phone?: string;
}): Promise<{ actorId: string; token: string; expiresAt: string; path: string }> {
  if (isPreviewMode()) {
    throw new Error("Assign outside Katalist needs a live session.");
  }
  const displayName = input.displayName.trim();
  const email = input.email?.trim() || undefined;
  const phone = input.phone?.trim() || undefined;
  if (!displayName) throw new Error("A display name is required.");
  if (!email && !phone) throw new Error("An email or phone number is required.");

  const issued = await liveRpc(() =>
    supabase.rpc("assign_outside_katalist", {
      p_thing_id: input.thingId,
      p_display_name: displayName,
      p_email: email,
      p_phone_e164: phone,
    }),
  );
  const row = Array.isArray(issued) ? issued[0] : issued;
  if (!row?.token || !row.actor_id) throw new Error("Couldn’t open a Bridge for this Thing.");
  return {
    actorId: row.actor_id,
    token: row.token,
    expiresAt: row.expires_at,
    path: `/bridge/${row.token}`,
  };
}

export async function rpcCreateList(input: {
  name: string;
  context: "work" | "home";
  description?: string | null;
}): Promise<{ id: string }> {
  const { name, context, description } = input;
  const params: Record<string, unknown> = { p_name: name, p_context: context };
  if (description && description.trim()) params.p_description = description.trim();
  return runDomainMutation<{ id: string }>({
    live: () => liveRpc(() => supabase.rpc("create_list", params as never)) as Promise<{ id: string }>,
    preview: () => createListLocal(name, context, description ?? undefined) as unknown as { id: string },
  });
}

/**
 * Attach (or clear) a List cover after creation. The cover path must be
 * '<listId>/<filename>' to satisfy the lists_cover_private_path constraint,
 * so this can only run once the List exists.
 */
export async function rpcSetListCover(listId: string, coverStoragePath: string | null) {
  return runDomainMutation({
    live: () =>
      liveRpc(() =>
        supabase.rpc("set_list_cover", { p_list_id: listId, p_cover_storage_path: coverStoragePath ?? "" }),
      ),
    preview: () => null as never,
  });
}

/** Update a List's description after creation (owner only). */
export async function rpcSetListDescription(listId: string, description: string | null) {
  return runDomainMutation({
    live: () =>
      liveRpc(() =>
        supabase.rpc("set_list_description", { p_list_id: listId, p_description: description ?? "" }),
      ),
    preview: () => null as never,
  });
}

export async function rpcCreateBucket(name: string, context: "work" | "home") {
  return runDomainMutation({
    live: () => liveRpc(() => supabase.rpc("create_bucket", { p_name: name, p_context: context })),
    preview: () => createBucketLocal(name, context) as never,
  });
}

export async function rpcRenameBucket(bucketId: string, name: string) {
  return runDomainMutation({
    objectId: bucketId,
    live: async () => {
      if (!isUuid(bucketId)) {
        renameBucketLocal(bucketId, name);
        return null as never;
      }
      return liveRpc(() => supabase.rpc("rename_bucket", { p_bucket_id: bucketId, p_name: name }));
    },
    preview: () => {
      renameBucketLocal(bucketId, name);
      return null as never;
    },
  });
}

export async function rpcDeleteBucket(bucketId: string) {
  return runDomainMutation({
    objectId: bucketId,
    live: async () => {
      if (!isUuid(bucketId)) {
        deleteBucketLocal(bucketId);
        return null as never;
      }
      return liveRpc(() => supabase.rpc("delete_bucket", { p_bucket_id: bucketId }));
    },
    preview: () => {
      deleteBucketLocal(bucketId);
      return null as never;
    },
  });
}

export async function rpcAddToBucket(bucketId: string, thingId?: string, listId?: string) {
  const isBucketUuid = isUuid(bucketId);
  const isThingUuid = !thingId || isUuid(thingId);
  const isListUuid = !listId || isUuid(listId);

  return runDomainMutation({
    live: async () => {
      if (!isBucketUuid || !isThingUuid || !isListUuid) {
        throw new Error("This Thing or Bucket has an invalid ID. Refresh and try again.");
      }

      const res = await authedFetch("/api/buckets/add-item", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ bucketId, thingId, listId }),
      });

      if (res.ok) {
        const json = await res.json().catch(() => ({ ok: true }));
        return json as never;
      }

      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.error || errJson.message || `Failed to add to bucket (${res.status})`);
    },
    preview: () => {
      if (thingId) {
        const t = getThing(thingId);
        addBucketRef(bucketId, { thingId, title: t?.title ?? thingId, kind: "thing" });
      }
      if (listId) {
        const list = getListById(listId);
        addBucketRef(bucketId, { listId, title: list?.name ?? listId, kind: "list" });
      }
      return null as never;
    },
  });
}

export async function rpcRemoveFromBucket(bucketId: string, thingId?: string, listId?: string) {
  const isBucketUuid = isUuid(bucketId);
  const isThingUuid = !thingId || isUuid(thingId);
  const isListUuid = !listId || isUuid(listId);

  return runDomainMutation({
    live: async () => {
      if (!isBucketUuid || !isThingUuid || !isListUuid) {
        throw new Error("This Thing or Bucket has an invalid ID. Refresh and try again.");
      }
      return liveRpc(() =>
        supabase.rpc("remove_from_bucket", {
          p_bucket_id: bucketId,
          p_thing_id: thingId || undefined,
          p_list_id: listId || undefined,
        }),
      );
    },
    preview: () => {
      removeBucketRef(bucketId, thingId, listId);
      return null as never;
    },
  });
}

export async function rpcShred(objectId: string, objectType: "thing" | "list" | "bucket" = "thing") {
  return runDomainMutation({
    live: () => liveRpc(() => supabase.rpc("shred_for_me", { p_object_id: objectId, p_object_type: objectType })),
    preview: () => {
      if (objectType === "bucket") throw new Error("Buckets can’t be shredded.");
      shredLocal(objectId, objectType === "list" ? "list" : "thing");
      return null as never;
    },
  });
}

export async function rpcRestore(objectId: string, objectType: "thing" | "list" | "bucket" = "thing") {
  return runDomainMutation({
    live: () => liveRpc(() => supabase.rpc("restore_for_me", { p_object_id: objectId, p_object_type: objectType })),
    preview: () => {
      if (objectType === "bucket") return null as never;
      restoreLocal(objectId, objectType === "list" ? "list" : "thing");
      return null as never;
    },
  });
}

const actorIdByProfileCache = new Map<string, string>();

export async function rpcAddThingFile(thingId: string, file: ThingFile) {
  if (getThing(thingId)) {
    addThingFileLocal(thingId, file);
  }
  if (!isPreviewMode() && isUuid(thingId)) {
    try {
      const { data: existing } = await supabase.from("things").select("notes").eq("id", thingId).maybeSingle();
      let files: ThingFile[] = [];
      if (existing?.notes) {
        try {
          const parsed = JSON.parse(existing.notes);
          if (Array.isArray(parsed.files)) files = parsed.files;
        } catch {
          // ignore
        }
      }
      files.push(file);
      await supabase.from("things").update({ notes: JSON.stringify({ files }) }).eq("id", thingId);
    } catch {
      // ignore
    }
  }
}

export async function rpcComment(
  thingId: string,
  body: string,
  attachments?: ThingFile[],
  mentionIds?: string[],
  thingReferenceIds?: string[],
  /** One token per send. A caller that retries the same send passes the same token back (CMT-004). */
  clientToken: string = crypto.randomUUID(),
) {
  if (isPreviewMode()) {
    addCommentLocal(thingId, body, undefined, attachments, thingReferenceIds);
    return;
  }
  if (attachments?.some((file) => !file.storageKey)) {
    throw new Error("Reattach this file before sending. Its temporary preview link cannot be saved.");
  }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error("Sign in to comment.");

  let actorId = actorIdByProfileCache.get(auth.user.id);
  if (!actorId) {
    const { data: actor, error: actorError } = await supabase
      .from("actors")
      .select("id")
      .eq("profile_id", auth.user.id)
      .maybeSingle();
    if (actorError) throw actorError;
    if (!actor?.id) throw new Error("Couldn’t resolve your actor.");
    actorId = actor.id;
    actorIdByProfileCache.set(auth.user.id, actorId);
  }

  const persistedAttachments = attachments?.map((file) => ({
    id: file.id,
    name: file.name,
    type: file.type,
    sizeLabel: file.sizeLabel,
    mimeType: file.mimeType,
    storageKey: file.storageKey,
  }));
  const fullBody = persistedAttachments?.length
    ? `${body}\n<!--attachments:${JSON.stringify(persistedAttachments)}-->`
    : body;

  const { data: inserted, error } = await supabase
    .from("thing_comments")
    .insert({
      thing_id: thingId,
      body: fullBody,
      author_actor_id: actorId,
      // client_token is newer than the generated column types.
      ...({ client_token: clientToken } as object),
      ...(mentionIds?.length ? { mention_ids: [...new Set(mentionIds)] } : {}),
      ...(thingReferenceIds?.length ? { thing_reference_ids: thingReferenceIds } : {}),
    })
    .select("id")
    .single();
  // A unique violation on the token means an earlier try of this same send already landed.
  if (error?.code === "23505") return;
  if (error) throw error;
  // The in-app notification is created by a database trigger in the same
  // transaction as the comment. This only asks the server to deliver the push
  // for it; best effort, and the server claims each notification once.
  if (mentionIds?.length && inserted?.id) {
    void authedFetch("/api/things/notify-mention", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ commentId: inserted.id }),
    }).catch(() => {});
  }
}

export function starLocal(thingId: string, starred: boolean) {
  patchThing(thingId, { starred });
}

async function resolveToProfileUuid(actorOrProfileOrKey: string): Promise<string | null> {
  const raw = (actorOrProfileOrKey || "").trim();
  if (!raw) return null;

  if (UUID_REGEX.test(raw)) {
    try {
      const { data: profile } = await supabase.from("profiles").select("id").eq("id", raw).maybeSingle();
      if (profile?.id) return profile.id;
      const { data: actor } = await supabase.from("actors").select("profile_id").eq("id", raw).maybeSingle();
      if (actor?.profile_id) return actor.profile_id;
    } catch {
      // fallback
    }
    return raw;
  }

  const key = raw.replace(/^p-/, "").toLowerCase();
  const demoPersona = Object.values(DEMO_ACTOR_BY_KEY).find(
    (p) => p.id === raw || p.id === `p-${key}` || p.name.toLowerCase().includes(key),
  );
  const searchName = demoPersona ? demoPersona.name.split(" ")[0] : key;

  try {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, display_name")
      .ilike("display_name", `%${searchName}%`)
      .limit(5);

    if (profiles && profiles.length > 0) {
      return profiles[0].id;
    }
  } catch {
    // fallback
  }

  try {
    const { data: identities } = await supabase
      .from("public_identities")
      .select("id, display_name")
      .ilike("display_name", `%${searchName}%`)
      .limit(5);
    if (identities && identities.length > 0) {
      return identities[0].id;
    }
  } catch {
    // fallback
  }

  return null;
}

export async function rpcAddListMember(
  listId: string,
  profileOrActorId: string,
  role: "collaborator" | "view_only" = "collaborator",
) {
  return runDomainMutation({
    objectId: listId,
    live: async () => {
      if (!isUuid(listId)) {
        addListMemberLocal(listId, profileOrActorId, role);
        return null as never;
      }

      // 1. First try API endpoint backed by service role to properly resolve actors/demo personas
      try {
        const res = await authedFetch("/api/lists/add-member", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ listId, personId: profileOrActorId, role }),
        });
        if (res.ok) {
          const json = await res.json();
          return json.member as never;
        }
      } catch {
        // fallback to direct Supabase RPC
      }

      // 2. Direct Supabase RPC
      const profId = await resolveToProfileUuid(profileOrActorId);
      if (profId && isUuid(profId)) {
        const { data, error } = await supabase.rpc("add_list_member", {
          p_list_id: listId,
          p_profile_id: profId,
          p_role: role,
        });

        if (!error && data) {
          return data as never;
        }

        if (error) {
          const { error: upsertError } = await supabase.from("list_members").upsert(
            {
              list_id: listId,
              profile_id: profId,
              role,
            },
            { onConflict: "list_id,profile_id" },
          );
          if (!upsertError) {
            return null as never;
          }
        }
      }

      throw new Error("Unable to add team member to this list.");
    },
    preview: () => {
      addListMemberLocal(listId, profileOrActorId, role);
      return null as never;
    },
  });
}

export async function rpcChangeListRole(
  listId: string,
  profileOrActorId: string,
  role: "collaborator" | "view_only",
) {
  return runDomainMutation({
    objectId: listId,
    live: async () => {
      if (!isUuid(listId)) {
        changeListRoleLocal(listId, profileOrActorId, role);
        return null as never;
      }

      // 1. First try API endpoint
      try {
        const res = await authedFetch("/api/lists/change-role", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ listId, personId: profileOrActorId, role }),
        });
        if (res.ok) {
          const json = await res.json();
          return json.member as never;
        }
      } catch {
        // fallback to direct RPC
      }

      // 2. Direct Supabase RPC
      const profId = await resolveToProfileUuid(profileOrActorId);
      if (profId && isUuid(profId)) {
        const { data, error } = await supabase.rpc("change_list_role", {
          p_list_id: listId,
          p_profile_id: profId,
          p_role: role,
        });
        if (!error && data) return data as never;

        if (error) {
          const { error: updateError } = await supabase
            .from("list_members")
            .update({ role })
            .match({ list_id: listId, profile_id: profId });
          if (!updateError) return null as never;
        }
      }

      throw new Error("Unable to change member role.");
    },
    preview: () => {
      changeListRoleLocal(listId, profileOrActorId, role);
      return null as never;
    },
  });
}

export async function rpcRemoveListMember(listId: string, profileOrActorId: string) {
  return runDomainMutation({
    objectId: listId,
    live: async () => {
      if (!isUuid(listId)) {
        removeListMemberLocal(listId, profileOrActorId);
        return null as never;
      }

      // 1. First try API endpoint
      try {
        const res = await authedFetch("/api/lists/remove-member", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ listId, personId: profileOrActorId }),
        });
        if (res.ok) {
          return true as never;
        }
      } catch {
        // fallback to direct RPC
      }

      // 2. Direct Supabase RPC
      const profId = await resolveToProfileUuid(profileOrActorId);
      if (profId && isUuid(profId)) {
        const { data, error } = await supabase.rpc("remove_list_member", {
          p_list_id: listId,
          p_profile_id: profId,
        });
        if (!error) return data as never;

        if (error) {
          const { error: deleteError } = await supabase
            .from("list_members")
            .delete()
            .match({ list_id: listId, profile_id: profId });
          if (!deleteError) return null as never;
        }
      }

      throw new Error("Unable to remove member from list.");
    },
    preview: () => {
      removeListMemberLocal(listId, profileOrActorId);
      return null as never;
    },
  });
}

/** Changes only the authenticated holder's private Court placement. Null restores Coey. */
export async function rpcSetMyCourtLane(thingId: string, lane: Pace | null): Promise<void> {
  if (isPreviewMode()) { setCourtLaneLocal(thingId, lane); return; }
  const { error } = await callUngeneratedRpc("set_my_court_lane", { p_thing_id: thingId, p_lane: lane });
  if (error) throw error;
}
