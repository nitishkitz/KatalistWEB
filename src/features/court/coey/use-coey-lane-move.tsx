import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getThingCapabilities } from "@/domain/capabilities";
import type { Thing, Pace } from "@/domain/thing";
import { runThingAction } from "@/features/things/run-thing-action";
import { domainErrorMessage } from "@/lib/domain-error";
import { getIdentityEpoch, isEpochCurrent } from "@/features/realtime/identity-cache-policy";
import type { CourtLaneId } from "../court-view-model";

/** The event the app shell listens for to open a Thing in the detail modal (AssignedThingAlerts.tsx).
 *  Repeated here rather than imported, because that module imports the detail modal, which imports this hook. */
const OPEN_THING_EVENT = "katalist:open-assigned-thing";

/** D21: the server refuses to lower a sender-Urgent Thing and says so with the hint `promise_instead`. */
export function isPromiseInstead(error: unknown): boolean {
  const e = error as { hint?: unknown; details?: unknown; message?: unknown } | null;
  if (!e || typeof e !== "object") return false;
  if (e.hint === "promise_instead" || e.details === "promise_instead") return true;
  return typeof e.message === "string" && /promise a date instead/i.test(e.message);
}

/** Personal organization never calls coey_set_pace/coey_promise or Catch. */
export function useCoeyLaneMove({ myActorId, onMoved }: { myActorId: string | null; onMoved: () => unknown }) {
  const qc = useQueryClient();
  const move = async (thing: Thing, lane: CourtLaneId | null): Promise<boolean> => {
    if (!getThingCapabilities(thing, myActorId).canSetCourtLane) {
      toast.error("Only the current assignee can place this active Thing in their Court.");
      return true;
    }
    const epoch = getIdentityEpoch(qc).epoch;
    const result = await runThingAction(qc, { kind: "set_court_lane", thingId: thing.id, lane: lane as Pace | null }, { dismissGhost: async () => {} });
    if (!isEpochCurrent(qc, epoch)) return true;
    if (result.status === "failed") {
      if (isPromiseInstead(result.error)) {
        // D21: the card stays where it is. "Promise" opens the Thing, where the holder's "Promise a date" panel lives.
        toast("The sender marked this Urgent. Promise a date instead?", {
          action: { label: "Promise", onClick: () => window.dispatchEvent(new CustomEvent(OPEN_THING_EVENT, { detail: { thingId: thing.id } })) },
        });
        return true;
      }
      toast.error(domainErrorMessage(result.error));
      return true;
    }
    if (result.status !== "performed") return true;
    toast.success(lane ? `Moved to ${lane[0].toUpperCase() + lane.slice(1)} in your Court` : "Following Coey placement", {
      description: "Sender’s pace and due date are unchanged.",
    });
    await Promise.all([
      ...["court", "thing", "accessible-things", "list-things", "bucket-items", "assistant"].map(key => qc.invalidateQueries({ queryKey: [key] })),
      Promise.resolve(onMoved()),
    ]).catch(() => {
      if (isEpochCurrent(qc, epoch)) toast.info("Saved. Your Court will refresh when Katalist reconnects.");
    });
    return true;
  };
  // Kept for existing consumers; lane moves no longer require a promise dialog.
  return { move, dialog: null };
}
