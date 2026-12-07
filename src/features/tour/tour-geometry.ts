import type { TourPlacement } from "./tour-steps";

/** Pure placement maths for the tour card -- no DOM, unit tested. */

export type Box = { top: number; left: number; width: number; height: number };
export type Size = { width: number; height: number };

export type CardLayout =
  | { mode: "anchored"; placement: TourPlacement; top: number; left: number; arrowOffset: number }
  | { mode: "inside" | "center"; top: number; left: number };

const OPPOSITE: Record<TourPlacement, TourPlacement> = { top: "bottom", bottom: "top", left: "right", right: "left" };
const ORDER: readonly TourPlacement[] = ["bottom", "top", "right", "left"];
const ARROW_INSET = 22;

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

export function placementOrder(preferred: TourPlacement | undefined): TourPlacement[] {
  if (!preferred) return [...ORDER];
  const rest = ORDER.filter((p) => p !== preferred && p !== OPPOSITE[preferred]);
  return [preferred, OPPOSITE[preferred], ...rest];
}

function fits(p: TourPlacement, t: Box, card: Size, vp: Size, gap: number, margin: number): boolean {
  switch (p) {
    case "top":
      return t.top - gap - card.height >= margin;
    case "bottom":
      return t.top + t.height + gap + card.height <= vp.height - margin;
    case "left":
      return t.left - gap - card.width >= margin;
    case "right":
      return t.left + t.width + gap + card.width <= vp.width - margin;
  }
}

/** Grows the target by `padding` and clips it to the viewport. */
export function spotlightBox(target: Box, padding: number, vp: Size): Box {
  const left = Math.max(0, target.left - padding);
  const top = Math.max(0, target.top - padding);
  const right = Math.min(vp.width, target.left + target.width + padding);
  const bottom = Math.min(vp.height, target.top + target.height + padding);
  return { top, left, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

export function computeCardLayout(input: {
  target: Box | null;
  card: Size;
  viewport: Size;
  preferred?: TourPlacement;
  gap?: number;
  margin?: number;
}): CardLayout {
  const { target, card, viewport: vp, preferred } = input;
  const gap = input.gap ?? 14;
  const margin = input.margin ?? 16;

  if (!target) {
    return {
      mode: "center",
      top: clamp((vp.height - card.height) / 2, margin, vp.height - margin - card.height),
      left: clamp((vp.width - card.width) / 2, margin, vp.width - margin - card.width),
    };
  }

  const cx = target.left + target.width / 2;
  const cy = target.top + target.height / 2;
  for (const p of placementOrder(preferred)) {
    if (!fits(p, target, card, vp, gap, margin)) continue;
    if (p === "top" || p === "bottom") {
      const left = clamp(cx - card.width / 2, margin, vp.width - margin - card.width);
      const top = p === "top" ? target.top - gap - card.height : target.top + target.height + gap;
      return { mode: "anchored", placement: p, top, left, arrowOffset: clamp(cx - left, ARROW_INSET, card.width - ARROW_INSET) };
    }
    const top = clamp(cy - card.height / 2, margin, vp.height - margin - card.height);
    const left = p === "left" ? target.left - gap - card.width : target.left + target.width + gap;
    return { mode: "anchored", placement: p, top, left, arrowOffset: clamp(cy - top, ARROW_INSET, card.height - ARROW_INSET) };
  }

  // Target too large for any side (e.g. the whole lanes region): sit inside
  // it, near the bottom of its visible part, without an arrow.
  const visibleBottom = Math.min(target.top + target.height, vp.height);
  return {
    mode: "inside",
    top: clamp(visibleBottom - card.height - 32, margin, vp.height - margin - card.height),
    left: clamp(cx - card.width / 2, margin, vp.width - margin - card.width),
  };
}

/** Whether a target needs scrolling to be fully (or mostly) on screen. */
export function needsScroll(target: Box, vp: Size): boolean {
  const visibleTop = Math.max(target.top, 0);
  const visibleBottom = Math.min(target.top + target.height, vp.height);
  const visible = Math.max(0, visibleBottom - visibleTop);
  return visible < Math.min(target.height, vp.height) * 0.6;
}
