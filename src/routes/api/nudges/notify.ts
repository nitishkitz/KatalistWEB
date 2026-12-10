import { createFileRoute } from "@tanstack/react-router";
import { isQuietHour } from "@/features/nudges/escalation-logic";

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

const DEFAULT_TIME_ZONE = "Asia/Kolkata";
/** A push only follows a nudge that was recorded moments ago. */
const RECENT_NUDGE_SECONDS = 120;
const PUSHED_TTL_MS = 10 * 60 * 1000;
const MAX_PUSH_BODY = 140;

/** Nudge ids that already produced a push, so a repeated call cannot push the same nudge twice. */
const pushedNudges = new Map<string, number>();

function alreadyPushed(nudgeId: string, now: number): boolean {
  for (const [id, at] of pushedNudges) {
    if (now - at > PUSHED_TTL_MS) pushedNudges.delete(id);
  }
  return pushedNudges.has(nudgeId);
}

function localHour(timeZone: string | null | undefined, now: Date): number {
  const format = (zone: string) =>
    Number(new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", hourCycle: "h23" }).format(now));
  try {
    return format(timeZone || DEFAULT_TIME_ZONE);
  } catch {
    return format(DEFAULT_TIME_ZONE);
  }
}

/** Coey's voice as drawn in Figma 46: "<Thing> just yawned. Pick it up?", sent under the title "Coey". */
const NUDGE_SUFFIX = " just yawned. Pick it up?";
function pushBody(title: string): string {
  const room = MAX_PUSH_BODY - NUDGE_SUFFIX.length;
  const name = title.length > room ? `${title.slice(0, Math.max(room - 1, 1))}…` : title;
  return `${name}${NUDGE_SUFFIX}`;
}

// Push a nudge to a Thing's current assignee (if they have device tokens),
// reaching them even when the app is closed. The nudge itself is recorded by the
// SECURITY DEFINER `nudge_thing_v2` RPC; this endpoint only sends the notification, and only
// for a nudge that was just recorded and outside the assignee's quiet hours.
export const Route = createFileRoute("/api/nudges/notify")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authHeader = request.headers.get("authorization");
        const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
        if (!token) return json({ error: "unauthorized" }, 401);

        let body: { thingId?: string } = {};
        try {
          body = (await request.json()) as { thingId?: string };
        } catch {
          body = {};
        }
        const thingId = body.thingId;
        if (!thingId) return json({ error: "thingId required" }, 400);

        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data: userData } = await supabaseAdmin.auth.getUser(token);
          const uid = userData?.user?.id;
          if (!uid) return json({ error: "unauthorized" }, 401);

          const { data: thing } = await supabaseAdmin
            .from("things")
            .select("id, title, current_assignee_actor_id, owner_actor_id")
            .eq("id", thingId)
            .maybeSingle();
          if (!thing) return json({ error: "not found" }, 404);

          // Only the owner may nudge; confirm the caller is the owner.
          const { data: myActor } = await supabaseAdmin
            .from("actors")
            .select("id")
            .eq("profile_id", uid)
            .maybeSingle();
          if (!myActor?.id || myActor.id !== thing.owner_actor_id) {
            return json({ error: "forbidden" }, 403);
          }

          // Resolve the assignee actor to a profile, and never notify yourself.
          const { data: assigneeActor } = await supabaseAdmin
            .from("actors")
            .select("profile_id")
            .eq("id", thing.current_assignee_actor_id)
            .maybeSingle();
          const assigneeProfile = assigneeActor?.profile_id;
          if (!assigneeProfile || assigneeProfile === uid) return json({ sent: 0 });

          // A nudge must have just been recorded for this caller and assignee. A caller who has
          // not nudged cannot make the server push.
          const since = new Date(Date.now() - RECENT_NUDGE_SECONDS * 1000).toISOString();
          const { data: recent } = await supabaseAdmin
            .from("nudges")
            .select("id")
            .eq("thing_id", thingId)
            .eq("from_actor_id", myActor.id)
            .eq("to_actor_id", thing.current_assignee_actor_id)
            .gte("created_at", since)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          const nudgeId = (recent as { id?: string } | null)?.id;
          if (!nudgeId) return json({ sent: 0 });

          // One push per nudge.
          const now = Date.now();
          if (alreadyPushed(nudgeId, now)) return json({ sent: 0 });

          // Quiet hours: the in-app notification already exists, so hold the push. A read error
          // or a missing row counts as "not quiet".
          const { data: prefs } = await supabaseAdmin
            .from("notification_prefs")
            .select("quiet_start, quiet_end")
            .eq("profile_id", assigneeProfile)
            .maybeSingle();
          const { data: assigneeRow } = await supabaseAdmin
            .from("profiles")
            .select("timezone")
            .eq("id", assigneeProfile)
            .maybeSingle();
          const quietStart = (prefs as { quiet_start?: number | null } | null)?.quiet_start;
          const quietEnd = (prefs as { quiet_end?: number | null } | null)?.quiet_end;
          if (
            typeof quietStart === "number" &&
            typeof quietEnd === "number" &&
            isQuietHour(
              localHour((assigneeRow as { timezone?: string | null } | null)?.timezone, new Date(now)),
              quietStart,
              quietEnd,
            )
          ) {
            return json({ sent: 0, held: "quiet" });
          }

          const { data: toks } = await supabaseAdmin
            .from("device_tokens")
            .select("token")
            .eq("profile_id", assigneeProfile);
          const tokens = (toks ?? []).map((t) => t.token).filter(Boolean) as string[];

          pushedNudges.set(nudgeId, now);
          const { sendPush } = await import("@/lib/fcm.server");
          const sent = await sendPush(
            tokens,
            { title: "Coey", body: pushBody(String(thing.title ?? "")) },
            { url: `/?thing=${thingId}`, kind: "nudge", thingId },
          );
          return json({ sent });
        } catch (error) {
          console.error("[nudges/notify]", error);
          return json({ error: "Could not send the nudge." }, 500);
        }
      },
    },
  },
});
