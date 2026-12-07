import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { COURT_TOUR, firstStepIndex, stepNumber, tourSteps } from "@/features/tour/tour-steps";
import { computeCardLayout, needsScroll, placementOrder, spotlightBox } from "@/features/tour/tour-geometry";

const VP = { width: 1440, height: 900 };
const CARD = { width: 380, height: 220 };

test("desktop tour: welcome card, six counted stops, closing card", () => {
  const steps = COURT_TOUR;
  assert.equal(tourSteps("court"), COURT_TOUR);
  assert.equal(steps[0].kind, "intro");
  assert.equal(steps.at(-1).kind, "outro");
  assert.equal(steps.filter((s) => s.kind === "step").length, 6);
  assert.deepEqual(stepNumber(steps, 1), { n: 1, total: 6 });
  assert.deepEqual(stepNumber(steps, 6), { n: 6, total: 6 });
  assert.equal(stepNumber(steps, 0), null);
  assert.equal(stepNumber(steps, steps.length - 1), null);
  assert.equal(firstStepIndex(steps), 1);
});

test("the tour is desktop-only: no mobile tab-bar or mobile context-switch hooks", () => {
  const selectors = COURT_TOUR.flatMap((s) => s.targets.map((t) => t.selector)).join(" ");
  assert.doesNotMatch(selectors, /bottom-tabs|me-tab|primary-nav/);
  const provider = readFileSync(new URL("../../src/features/tour/TourProvider.tsx", import.meta.url), "utf8");
  assert.match(provider, /if \(!supported \|\| pathname !== TOUR_PATH/, "never auto-offered below the desktop breakpoint");
  assert.match(provider, /active && supported && pathname === TOUR_PATH/, "never rendered below the desktop breakpoint");
});

test("every step has copy, unique ids, and valid selectors; counted steps always point at something", () => {
  for (const [viewport, steps] of [["desktop", COURT_TOUR]]) {
    const ids = steps.map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length, `${viewport} ids are unique`);
    for (const step of steps) {
      assert.ok(step.title.trim().length > 0, `${viewport}/${step.id} has a title`);
      assert.ok(step.body.trim().length > 0, `${viewport}/${step.id} has a body`);
      assert.ok(step.body.length <= 140, `${viewport}/${step.id} body stays short`);
      if (step.kind === "step") assert.ok(step.targets.length > 0, `${viewport}/${step.id} has a target`);
      for (const t of step.targets) assert.match(t.selector, /^[.[#a-z]/, `${viewport}/${step.id} selector looks like CSS`);
    }
  }
});

test("only the Magic Box step is interactive, and its copy promises nothing is saved", () => {
  const interactive = COURT_TOUR.filter((s) => s.interactive);
  assert.deepEqual(interactive.map((s) => s.id), ["magic-box"]);
  assert.match(interactive[0].interactedBody, /Nothing is saved/);
});

test("the data-tour hooks the steps rely on exist in the shell components", () => {
  const topNav = readFileSync(new URL("../../src/components/layout/TopNav.tsx", import.meta.url), "utf8");
  for (const hook of ["catchup-capsule", "context-switch", "me-avatar"]) {
    assert.match(topNav, new RegExp(`data-tour="${hook}"`), hook);
  }
  // Court internals the tour reaches without editing them.
  const pane = readFileSync(new URL("../../src/features/court/CourtSidebarPane.tsx", import.meta.url), "utf8");
  assert.match(pane, /data-court-sidebar-pane=""/);
});

test("placement prefers the requested side, then its opposite", () => {
  assert.deepEqual(placementOrder("top"), ["top", "bottom", "right", "left"]);
  assert.deepEqual(placementOrder("left"), ["left", "right", "bottom", "top"]);
  assert.deepEqual(placementOrder(undefined), ["bottom", "top", "right", "left"]);
});

test("a bottom-docked Magic Box gets the card above it, with the arrow over its centre", () => {
  const target = { top: 820, left: 384, width: 672, height: 56 };
  const layout = computeCardLayout({ target, card: CARD, viewport: VP, preferred: "top" });
  assert.equal(layout.mode, "anchored");
  assert.equal(layout.placement, "top");
  assert.equal(layout.top, 820 - 14 - 220);
  assert.equal(layout.left + layout.arrowOffset, 384 + 336);
});

test("a nav control at the top flips to below when there is no room above", () => {
  const target = { top: 10, left: 1200, width: 156, height: 36 };
  const layout = computeCardLayout({ target, card: CARD, viewport: VP, preferred: "top" });
  assert.equal(layout.placement, "bottom");
  assert.ok(layout.left + CARD.width <= VP.width - 16, "card stays inside the right margin");
  assert.ok(layout.arrowOffset >= 22 && layout.arrowOffset <= CARD.width - 22);
});

test("a target too large for any side places the card inside it", () => {
  const target = { top: 120, left: 24, width: 1390, height: 760 };
  const layout = computeCardLayout({ target, card: CARD, viewport: VP });
  assert.equal(layout.mode, "inside");
  assert.ok(layout.top + CARD.height <= VP.height - 16);
});

test("no target centres the card", () => {
  const centred = computeCardLayout({ target: null, card: CARD, viewport: VP });
  assert.deepEqual(centred, { mode: "center", top: (900 - 220) / 2, left: (1440 - 380) / 2 });
});

test("spotlight is padded and clipped to the viewport; scrolling only when mostly off screen", () => {
  assert.deepEqual(spotlightBox({ top: 4, left: 4, width: 100, height: 40 }, 8, VP), { top: 0, left: 0, width: 112, height: 52 });
  assert.equal(needsScroll({ top: 100, left: 0, width: 100, height: 100 }, VP), false);
  assert.equal(needsScroll({ top: 880, left: 0, width: 100, height: 100 }, VP), true);
  assert.equal(needsScroll({ top: -2000, left: 0, width: 100, height: 100 }, VP), true);
});
