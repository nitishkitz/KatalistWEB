/** Nudge rows and groups for the Nudges screen. Shared by live data, demo data and the UI. */

export type NudgeGroup =
  | "waiting_for_catch"
  | "needs_a_tap"
  | "recently_nudged"
  | "caught_moving"
  | "stale";

export type NudgeRow = {
  id: string;
  title: string;
  person: string;
  reason: string;
  dbReason?: "waiting_for_catch" | "quiet" | "due_soon" | "stale" | "repeated_handoff";
  acknowledged: "Waiting" | "Caught" | "Open";
  workStatus: string;
  due: string;
  lastMovement: string;
  group: NudgeGroup;
  canNudge: boolean;
  /** G05: for the "All lists" filter -- null/absent for a standalone Thing (no List). */
  listId?: string | null;
  listName?: string | null;
};

export type RecentNudge = {
  id: string;
  title: string;
  person: string;
  when: string;
  state: string;
};
