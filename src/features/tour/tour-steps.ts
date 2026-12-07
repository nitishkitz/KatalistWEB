import type { TourId } from "./tour-state";

/**
 * Tour definitions -- data only. Targets are CSS selectors tried in order;
 * the first one that matches a VISIBLE element wins. An empty list (or no
 * visible match within the resolve timeout) shows a centred card instead,
 * so a step can never get stuck on a missing control.
 *
 * Prefer `[data-tour="..."]` hooks. A few Court internals are reached
 * through selectors they already expose (`.magic-box-scene`,
 * `.court-lanes-region`, `[data-court-lane]`, `[data-thing-id]`) so the
 * tour does not need to edit those components.
 */

export type TourTarget = {
  selector: string;
  /** Optional: only match elements whose text includes this (case-insensitive). */
  text?: string;
};

export type TourPlacement = "top" | "bottom" | "left" | "right";

export type TourStep = {
  id: string;
  kind: "intro" | "step" | "outro";
  title: string;
  body: string;
  targets: readonly TourTarget[];
  placement?: TourPlacement;
  /** The highlighted control stays usable (clicks and typing pass through). */
  interactive?: boolean;
  /** Shown on the card once the person has interacted with the target. */
  interactedBody?: string;
  /** Spotlight padding around the target, in px. */
  padding?: number;
};

/** Desktop only: matches Court's own breakpoint (CourtDesktop is `hidden lg:block`). */
export const DESKTOP_MIN_WIDTH = 1024;

const INTRO: TourStep = {
  id: "intro",
  kind: "intro",
  title: "Welcome to Katalist",
  body: "Take a one-minute look at how work moves here. You can skip at any point.",
  targets: [],
};

const OUTRO: TourStep = {
  id: "outro",
  kind: "outro",
  title: "You are all set",
  body: "Replay this tour anytime from Me, then Help & tours.",
  targets: [{ selector: '[data-tour="me-avatar"]' }],
  placement: "bottom",
  padding: 4,
};

const MAGIC_BOX: TourStep = {
  id: "magic-box",
  kind: "step",
  title: "Meet the Magic Box",
  body: "Capture a task or ask Coey a question. Press ⌘K from anywhere to bring it up. Try typing something.",
  interactedBody: "That is all it takes. Nothing is saved while the tour is running.",
  targets: [{ selector: ".magic-box-scene" }],
  placement: "top",
  interactive: true,
  padding: 6,
};

const CONTEXT_SWITCH: TourStep = {
  id: "context-switch",
  kind: "step",
  title: "Work and Home",
  body: "Switch spaces here. Each one keeps its own Things, Lists and Buckets.",
  targets: [{ selector: '[data-tour="context-switch"]' }],
  placement: "bottom",
  padding: 4,
};

export const COURT_TOUR: readonly TourStep[] = [
  INTRO,
  MAGIC_BOX,
  {
    id: "court-lanes",
    kind: "step",
    title: "Your Court",
    body: "Things are sorted into Now, Next and Later, so the most urgent work stays on top.",
    targets: [{ selector: ".court-lanes-region" }],
    padding: 4,
  },
  {
    id: "court-card",
    kind: "step",
    title: "Catch, then Sort",
    body: "Catch a Thing to start it, then mark it Sorted when it is handled. Drag a card onto a Bucket to file it.",
    targets: [
      { selector: '.court-lanes-region [data-court-lane="now"] [data-thing-id]' },
      { selector: ".court-lanes-region [data-court-lane] [data-thing-id]" },
      { selector: '.court-lanes-region [data-court-lane="now"]' },
    ],
    placement: "right",
    padding: 6,
  },
  {
    id: "with-others",
    kind: "step",
    title: "With Others",
    body: "Things you handed to someone else, and whether they have caught them yet.",
    targets: [
      { selector: "[data-court-sidebar-pane]" },
      { selector: ".court-desktop button[aria-pressed]", text: "With Others" },
    ],
    placement: "left",
    padding: 4,
  },
  {
    id: "catchup",
    kind: "step",
    title: "Catch Up",
    body: "Nudges, finished snoozes and follow-ups, collected in one place so nothing slips.",
    targets: [{ selector: '[data-tour="catchup-capsule"]' }],
    placement: "bottom",
    padding: 4,
  },
  CONTEXT_SWITCH,
  OUTRO,
];

export function tourSteps(id: TourId): readonly TourStep[] {
  switch (id) {
    case "court":
      return COURT_TOUR;
  }
}

/** "2 of 6" numbering; intro and outro cards are not counted. */
export function stepNumber(steps: readonly TourStep[], index: number): { n: number; total: number } | null {
  const step = steps[index];
  if (!step || step.kind !== "step") return null;
  const counted = steps.filter((s) => s.kind === "step");
  return { n: counted.indexOf(step) + 1, total: counted.length };
}

/** First counted step -- where a replay from Settings starts (no welcome card). */
export function firstStepIndex(steps: readonly TourStep[]): number {
  const i = steps.findIndex((s) => s.kind === "step");
  return i < 0 ? 0 : i;
}
