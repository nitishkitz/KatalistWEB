import { useEffect, useMemo, useState } from "react";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { keys } from "@/domain/query-keys";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { isPreviewSession } from "@/lib/session-mode";
import { isEpochCurrent } from "@/features/realtime/identity-cache-policy";

/** Snooze interval presets offered on swipe-left (June BRD v1.1). */
export type SnoozeOption = "1h" | "6h" | "next_day";

export type PersonalSnooze = {
  /** thingId -> snoozed_until ISO string (future only). */
  until: Map<string, string>;
};

export const EMPTY_PERSONAL_SNOOZE: PersonalSnooze = { until: new Map() };

/** Compute the wake time for a chosen preset. "Next day" means 9 AM local. */
export function snoozeUntilFor(option: SnoozeOption, from: Date = new Date()): Date {
  const d = new Date(from.getTime());
  if (option === "1h") {
    d.setHours(d.getHours() + 1);
  } else if (option === "6h") {
    d.setHours(d.getHours() + 6);
  } else {
    // Next day at 9:00 AM local (the BRD's "queue for tomorrow morning" convention).
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
  }
  return d;
}

export const SNOOZE_OPTIONS: { id: SnoozeOption; label: string }[] = [
  { id: "1h", label: "1 hour" },
  { id: "6h", label: "6 hours" },
  { id: "next_day", label: "Next day" },
];

export function personalSnoozeFromRows(
  rows: { thing_id: string; snoozed_until: string }[],
  nowMs: number = Date.now(),
): PersonalSnooze {
  const until = new Map<string, string>();
  for (const row of rows) {
    if (row.snoozed_until && new Date(row.snoozed_until).getTime() > nowMs) {
      until.set(row.thing_id, row.snoozed_until);
    }
  }
  return { until };
}

/** Hide Things that are currently snoozed for this person. */
export function excludeSnoozedThings<T extends { id: string }>(
  things: T[],
  snooze: PersonalSnooze,
): T[] {
  if (!snooze.until.size) return things;
  return things.filter((t) => !snooze.until.has(t.id));
}

export async function fetchPersonalSnooze(): Promise<PersonalSnooze> {
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from("thing_snooze")
    .select("thing_id, snoozed_until")
    .gt("snoozed_until", nowIso);
  if (error) throw error;
  return personalSnoozeFromRows(data ?? []);
}

/** Live personal Snooze lens. Demo/preview uses local-state instead. */
export function usePersonalSnooze(): PersonalSnooze {
  const { session, user } = useSession();
  const preview = isPreviewSession(session);
  const query = useQuery({
    queryKey: keys.snoozed(user?.id),
    enabled: Boolean(user) && !preview,
    queryFn: fetchPersonalSnooze,
    staleTime: 10_000,
  });
  const data = query.data ?? EMPTY_PERSONAL_SNOOZE;

  // The query only returns snoozes that were still running when it was read. Re-evaluate when
  // the soonest one ends, so a Thing comes back to Court without a manual reload (SNOOZE-007).
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let soonest = Infinity;
    const nowMs = Date.now();
    for (const iso of data.until.values()) {
      const at = new Date(iso).getTime();
      if (at > nowMs && at < soonest) soonest = at;
    }
    if (soonest === Infinity) return;
    // setTimeout cannot wait longer than a signed 32-bit number of milliseconds.
    const delay = Math.min(Math.max(soonest - nowMs, 0) + 50, 2 ** 31 - 1);
    const timer = setTimeout(() => setTick((n) => n + 1), delay);
    return () => clearTimeout(timer);
  }, [data, tick]);

  return useMemo(() => {
    if (!data.until.size) return data;
    const nowMs = Date.now();
    const still = new Map([...data.until].filter(([, iso]) => new Date(iso).getTime() > nowMs));
    return still.size === data.until.size ? data : { until: still };
    // tick is read only to re-run this when a snooze ends
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, tick]);
}

/**
 * Refresh every surface that a snooze can hide a Thing from. `epoch`
 * must be captured by the caller before any `await` -- see
 * invalidatePersonalSurfaces's identical contract in personal-shred.ts.
 */
export async function invalidateSnoozeSurfaces(qc: QueryClient, epoch: number) {
  if (!isEpochCurrent(qc, epoch)) return;
  await Promise.all([
    qc.invalidateQueries({ queryKey: ["snoozed"] }),
    qc.invalidateQueries({ queryKey: ["court"] }),
    qc.invalidateQueries({ queryKey: ["accessible-things"] }),
  ]);
}
