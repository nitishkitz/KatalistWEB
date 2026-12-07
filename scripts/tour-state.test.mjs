import assert from "node:assert/strict";
import test from "node:test";
import {
  EMPTY_TOUR_STATE,
  canResumeTour,
  loadLocalTourState,
  mergeTourStates,
  migrateLegacyOnboarding,
  parseTourState,
  resetTours,
  resumeStep,
  saveLocalTourState,
  shouldAutoOfferTour,
  tourProgress,
  withTourProgress,
} from "@/features/tour/tour-state";

const T0 = new Date("2026-12-01T10:00:00.000Z");
const T1 = new Date("2026-12-02T10:00:00.000Z");

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), map };
}

test("parseTourState never throws and drops anything it does not recognise", () => {
  assert.deepEqual(parseTourState(null), EMPTY_TOUR_STATE);
  assert.deepEqual(parseTourState("not json"), EMPTY_TOUR_STATE);
  assert.deepEqual(parseTourState([1, 2]), EMPTY_TOUR_STATE);
  const parsed = parseTourState({
    tipsEnabled: false,
    tours: {
      court: { status: "skipped", step: 3, at: T0.toISOString() },
      unknown: { status: "completed", step: 1 },
      lists: "nope",
    },
  });
  assert.equal(parsed.tipsEnabled, false);
  assert.deepEqual(Object.keys(parsed.tours), ["court"]);
  assert.deepEqual(parsed.tours.court, { status: "skipped", step: 3, at: T0.toISOString() });
  assert.equal(parseTourState({ tours: { court: { status: "weird" } } }).tours.court, undefined);
  assert.equal(parseTourState({ tours: { court: { status: "in_progress", step: -4, at: "x" } } }).tours.court.step, 0);
});

test("parseTourState accepts the JSON string form stored in localStorage", () => {
  const raw = JSON.stringify({ tours: { court: { status: "completed", step: 7, at: T0.toISOString() } } });
  assert.equal(parseTourState(raw).tours.court.status, "completed");
});

test("the tour is auto-offered only to someone who never started, skipped or finished it", () => {
  assert.equal(shouldAutoOfferTour(EMPTY_TOUR_STATE, "court"), true);
  for (const status of ["in_progress", "skipped", "completed"]) {
    assert.equal(shouldAutoOfferTour(withTourProgress(EMPTY_TOUR_STATE, "court", status, 2, T0), "court"), false, status);
  }
});

test("resume is offered only for a tour left part-way, and the step is clamped to the current list", () => {
  const skipped = withTourProgress(EMPTY_TOUR_STATE, "court", "skipped", 3, T0);
  assert.equal(canResumeTour(skipped, "court", 8), true);
  assert.equal(canResumeTour(withTourProgress(EMPTY_TOUR_STATE, "court", "skipped", 0, T0), "court", 8), false);
  assert.equal(canResumeTour(withTourProgress(EMPTY_TOUR_STATE, "court", "completed", 3, T0), "court", 8), false);
  assert.equal(resumeStep(withTourProgress(EMPTY_TOUR_STATE, "court", "skipped", 12, T0), "court", 6), 5);
  assert.equal(resumeStep(EMPTY_TOUR_STATE, "court", 0), 0);
});

test("a completed legacy onboarding marks the Court tour completed, but never overrides newer tour state", () => {
  const migrated = migrateLegacyOnboarding(EMPTY_TOUR_STATE, { completed: true, step: 2 }, T0);
  assert.equal(tourProgress(migrated, "court").status, "completed");
  assert.deepEqual(migrateLegacyOnboarding(EMPTY_TOUR_STATE, { completed: false }), EMPTY_TOUR_STATE);
  assert.deepEqual(migrateLegacyOnboarding(EMPTY_TOUR_STATE, null), EMPTY_TOUR_STATE);
  const skipped = withTourProgress(EMPTY_TOUR_STATE, "court", "skipped", 1, T1);
  assert.equal(tourProgress(migrateLegacyOnboarding(skipped, { completed: true }, T0), "court").status, "skipped");
});

test("merging keeps the more advanced status, then the more recent record", () => {
  const completedOld = withTourProgress(EMPTY_TOUR_STATE, "court", "completed", 7, T0);
  const skippedNew = withTourProgress(EMPTY_TOUR_STATE, "court", "skipped", 2, T1);
  assert.equal(mergeTourStates(skippedNew, completedOld).tours.court.status, "completed");
  assert.equal(mergeTourStates(completedOld, skippedNew).tours.court.status, "completed");
  const inProgressOld = withTourProgress(EMPTY_TOUR_STATE, "court", "in_progress", 1, T0);
  const inProgressNew = withTourProgress(EMPTY_TOUR_STATE, "court", "in_progress", 4, T1);
  assert.equal(mergeTourStates(inProgressOld, inProgressNew).tours.court.step, 4);
  assert.equal(mergeTourStates(EMPTY_TOUR_STATE, inProgressOld).tours.court.step, 1);
});

test("reset clears every tour but keeps preferences", () => {
  const state = { ...withTourProgress(EMPTY_TOUR_STATE, "court", "completed", 7, T0), tipsEnabled: false };
  const reset = resetTours(state);
  assert.deepEqual(reset.tours, {});
  assert.equal(reset.tipsEnabled, false);
  assert.equal(shouldAutoOfferTour(reset, "court"), true);
});

test("local storage is scoped per identity and folds in the legacy onboarding key", () => {
  const storage = memoryStorage({
    "katalist_onboarding_state:user-a": JSON.stringify({ step: 2, completed: true, skipped: false }),
  });
  assert.equal(tourProgress(loadLocalTourState(storage, "user-a"), "court").status, "completed");
  assert.equal(tourProgress(loadLocalTourState(storage, "user-b"), "court").status, "not_started");

  saveLocalTourState(storage, "user-b", withTourProgress(EMPTY_TOUR_STATE, "court", "skipped", 3, T0));
  assert.equal(tourProgress(loadLocalTourState(storage, "user-b"), "court").step, 3);
  assert.equal(tourProgress(loadLocalTourState(storage, "user-a"), "court").status, "completed");
});

test("storage failures fall back to the empty state instead of throwing", () => {
  const broken = {
    getItem() {
      throw new Error("denied");
    },
    setItem() {
      throw new Error("quota");
    },
  };
  assert.deepEqual(loadLocalTourState(broken, "user-a"), EMPTY_TOUR_STATE);
  assert.doesNotThrow(() => saveLocalTourState(broken, "user-a", EMPTY_TOUR_STATE));
});
