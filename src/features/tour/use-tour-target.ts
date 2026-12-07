import { useEffect, useRef, useState } from "react";
import type { TourStep, TourTarget } from "./tour-steps";
import { needsScroll, type Box } from "./tour-geometry";

/** How long to wait for a target to mount before falling back to a centred card. */
export const TARGET_TIMEOUT_MS = 1500;

function isVisible(el: Element): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return false;
  const check = (el as HTMLElement).checkVisibility;
  if (typeof check === "function") {
    return check.call(el, { checkOpacity: true, checkVisibilityCSS: true });
  }
  const style = window.getComputedStyle(el);
  return style.visibility !== "hidden" && style.display !== "none" && style.opacity !== "0";
}

export function resolveTourTarget(targets: readonly TourTarget[]): Element | null {
  for (const target of targets) {
    let nodes: NodeListOf<Element>;
    try {
      nodes = document.querySelectorAll(target.selector);
    } catch {
      continue;
    }
    for (const node of nodes) {
      if (node.closest("[data-tour-overlay]")) continue;
      if (target.text && !(node.textContent ?? "").toLowerCase().includes(target.text.toLowerCase())) continue;
      if (isVisible(node)) return node;
    }
  }
  return null;
}

function toBox(rect: DOMRect): Box {
  return { top: rect.top, left: rect.left, width: rect.width, height: rect.height };
}

function moved(a: Box | null, b: Box | null): boolean {
  if (!a || !b) return a !== b;
  return (
    Math.abs(a.top - b.top) > 0.5 ||
    Math.abs(a.left - b.left) > 0.5 ||
    Math.abs(a.width - b.width) > 0.5 ||
    Math.abs(a.height - b.height) > 0.5
  );
}

export type TrackedTarget = {
  element: Element | null;
  box: Box | null;
  /** True once we either found the target or gave up waiting for it. */
  settled: boolean;
  radius: number;
};

/**
 * Finds the step's target and follows it every animation frame while the
 * tour is open -- cheap (one rect read per frame) and robust to scrolling,
 * resizing, lane animations and late-mounting content alike.
 */
export function useTourTarget(step: TourStep | null, reduceMotion: boolean): TrackedTarget {
  const [tracked, setTracked] = useState<TrackedTarget>({ element: null, box: null, settled: false, radius: 12 });
  const trackedRef = useRef(tracked);
  trackedRef.current = tracked;

  useEffect(() => {
    if (!step) return;
    const initial: TrackedTarget = { element: null, box: null, settled: step.targets.length === 0, radius: 12 };
    setTracked(initial);
    trackedRef.current = initial;
    if (step.targets.length === 0) return;

    const startedAt = performance.now();
    let frame = 0;
    let element: Element | null = null;
    let scrolled = false;

    const tick = () => {
      if (!element || !element.isConnected || !isVisible(element)) {
        element = resolveTourTarget(step.targets);
        if (element && !scrolled) {
          scrolled = true;
          const box = toBox(element.getBoundingClientRect());
          if (needsScroll(box, { width: window.innerWidth, height: window.innerHeight })) {
            element.scrollIntoView({ block: "center", inline: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
          }
        }
      }
      const prev = trackedRef.current;
      if (element) {
        const box = toBox(element.getBoundingClientRect());
        if (prev.element !== element || moved(prev.box, box) || !prev.settled) {
          const radius = Number.parseFloat(window.getComputedStyle(element).borderTopLeftRadius) || 12;
          const next = { element, box, settled: true, radius };
          trackedRef.current = next;
          setTracked(next);
        }
      } else if (!prev.settled && performance.now() - startedAt > TARGET_TIMEOUT_MS) {
        const next = { element: null, box: null, settled: true, radius: 12 };
        trackedRef.current = next;
        setTracked(next);
      } else if (prev.element) {
        // Target disappeared mid-step; show the centred card until it returns.
        const next = { element: null, box: null, settled: true, radius: 12 };
        trackedRef.current = next;
        setTracked(next);
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [step, reduceMotion]);

  return tracked;
}
