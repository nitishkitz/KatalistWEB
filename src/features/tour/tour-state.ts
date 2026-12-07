/**
 * Product tour progress -- pure logic only (no React, no Supabase), so it
 * can be unit tested under node:test.
 *
 * Shape is stored as `profiles.tour_state` (jsonb) and mirrored to
 * localStorage. localStorage is the only store for preview/demo sessions,
 * and the fallback while the column migration has not been applied yet.
 */

export const TOUR_IDS = ["court"] as const;
export type TourId = (typeof TOUR_IDS)[number];

export type TourStatus = "not_started" | "in_progress" | "skipped" | "completed";

export type TourProgress = {
  status: TourStatus;
  /** Index into the tour's step list where the person stopped. */
  step: number;
  /** ISO timestamp of the last status change, or null when never started. */
  at: string | null;
};

export type TourState = {
  version: 1;
  tipsEnabled: boolean;
  tours: Partial<Record<TourId, TourProgress>>;
};

export const TOUR_STATE_VERSION = 1 as const;
export const EMPTY_TOUR_STATE: TourState = { version: TOUR_STATE_VERSION, tipsEnabled: true, tours: {} };
const NOT_STARTED: TourProgress = { status: "not_started", step: 0, at: null };
const STATUSES: readonly TourStatus[] = ["not_started", "in_progress", "skipped", "completed"];

function isTourId(value: string): value is TourId {
  return (TOUR_IDS as readonly string[]).includes(value);
}

function parseProgress(raw: unknown): TourProgress | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const status = STATUSES.includes(r.status as TourStatus) ? (r.status as TourStatus) : null;
  if (!status) return null;
  const step = Number.isInteger(r.step) && (r.step as number) >= 0 ? (r.step as number) : 0;
  const at = typeof r.at === "string" && !Number.isNaN(Date.parse(r.at)) ? r.at : null;
  return { status, step, at };
}

/** Never throws; anything unrecognised falls back to the empty state. */
export function parseTourState(raw: unknown): TourState {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return EMPTY_TOUR_STATE;
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return EMPTY_TOUR_STATE;
  const v = value as Record<string, unknown>;
  const tours: Partial<Record<TourId, TourProgress>> = {};
  if (v.tours && typeof v.tours === "object" && !Array.isArray(v.tours)) {
    for (const [id, progress] of Object.entries(v.tours as Record<string, unknown>)) {
      if (!isTourId(id)) continue;
      const parsed = parseProgress(progress);
      if (parsed) tours[id] = parsed;
    }
  }
  return {
    version: TOUR_STATE_VERSION,
    tipsEnabled: v.tipsEnabled !== false,
    tours,
  };
}

export function tourProgress(state: TourState, id: TourId): TourProgress {
  return state.tours[id] ?? NOT_STARTED;
}

export function withTourProgress(
  state: TourState,
  id: TourId,
  status: TourStatus,
  step: number,
  now: Date = new Date(),
): TourState {
  return {
    ...state,
    tours: { ...state.tours, [id]: { status, step: Math.max(0, Math.floor(step)), at: now.toISOString() } },
  };
}

/** Auto-offer exactly once: only a tour nobody has started, skipped or finished. */
export function shouldAutoOfferTour(state: TourState, id: TourId): boolean {
  return tourProgress(state, id).status === "not_started";
}

/** Settings shows Resume only for a tour left part-way. */
export function canResumeTour(state: TourState, id: TourId, totalSteps: number): boolean {
  const p = tourProgress(state, id);
  return (p.status === "skipped" || p.status === "in_progress") && p.step > 0 && p.step < totalSteps;
}

/** Clamps a saved step into the current step list (the list can shrink between releases). */
export function resumeStep(state: TourState, id: TourId, totalSteps: number): number {
  if (totalSteps <= 0) return 0;
  return Math.min(Math.max(tourProgress(state, id).step, 0), totalSteps - 1);
}

export function resetTours(state: TourState): TourState {
  return { ...state, tours: {} };
}

export function setTipsEnabled(state: TourState, enabled: boolean): TourState {
  return { ...state, tipsEnabled: enabled };
}

/**
 * The old full-page onboarding (katalist_onboarding_state:<id>) only ever
 * recorded `completed`. Someone who finished it is not offered the new tour
 * again (they can still replay it from Settings).
 */
export function migrateLegacyOnboarding(
  state: TourState,
  legacy: { completed?: boolean } | null | undefined,
  now: Date = new Date(),
): TourState {
  if (!legacy?.completed) return state;
  if (state.tours.court) return state;
  return withTourProgress(state, "court", "completed", 0, now);
}

/**
 * Two copies can disagree (local cache vs database). The more advanced,
 * then the more recent, record wins per tour, so a completed tour on one
 * device is never re-offered on another.
 */
export function mergeTourStates(a: TourState, b: TourState): TourState {
  const rank: Record<TourStatus, number> = { not_started: 0, in_progress: 1, skipped: 2, completed: 3 };
  const tours: Partial<Record<TourId, TourProgress>> = { ...a.tours };
  for (const id of TOUR_IDS) {
    const pa = a.tours[id];
    const pb = b.tours[id];
    if (!pb) continue;
    if (!pa) {
      tours[id] = pb;
      continue;
    }
    const ra = rank[pa.status];
    const rb = rank[pb.status];
    if (rb > ra) tours[id] = pb;
    else if (rb === ra && Date.parse(pb.at ?? "") > Date.parse(pa.at ?? "")) tours[id] = pb;
  }
  return { version: TOUR_STATE_VERSION, tipsEnabled: a.tipsEnabled && b.tipsEnabled, tours };
}

/** True when two states would persist to the same JSON. */
export function sameTourState(a: TourState, b: TourState): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export const TOUR_STORAGE_PREFIX = "katalist_tour_state:";
export const LEGACY_ONBOARDING_PREFIX = "katalist_onboarding_state:";

export type StorageLike = Pick<Storage, "getItem" | "setItem">;

export function loadLocalTourState(storage: StorageLike, identityId: string): TourState {
  try {
    const own = parseTourState(storage.getItem(`${TOUR_STORAGE_PREFIX}${identityId}`));
    const legacyRaw = storage.getItem(`${LEGACY_ONBOARDING_PREFIX}${identityId}`);
    const legacy = legacyRaw ? (JSON.parse(legacyRaw) as { completed?: boolean } | null) : null;
    return migrateLegacyOnboarding(own, legacy);
  } catch {
    return EMPTY_TOUR_STATE;
  }
}

export function saveLocalTourState(storage: StorageLike, identityId: string, state: TourState): void {
  try {
    storage.setItem(`${TOUR_STORAGE_PREFIX}${identityId}`, JSON.stringify(state));
  } catch {
    // Private browsing / quota: in-memory state still drives this session.
  }
}
