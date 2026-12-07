import { useCallback, useLayoutEffect, useRef } from "react";
import { useMotionPreference } from "@/hooks/use-motion-preference";
import type { BriefRect } from "./brief-genie-geometry";
import { createGenieRenderer, type GenieRenderer } from "./brief-genie-gl";
import { panelSignature, prewarmSnapshotFonts, snapshotPanel } from "./brief-genie-snapshot";

/*
 * Morning Brief open/close motion: a macOS-style genie in both directions.
 *
 * Why it is built this way (the earlier DOM-strip warp jittered):
 * - The warp runs on the GPU (brief-genie-gl): one texture, ~400 vertices
 *   rewritten per frame, one draw call. No DOM is cloned or laid out per frame.
 * - The texture is a picture of the live panel taken while the page is idle
 *   (after a quiet period with no DOM changes or scrolling), never in the
 *   click path. A signature check guarantees the picture matches the panel;
 *   a stale picture is never animated.
 * - On open with no matching picture, a fresh one gets SNAPSHOT_BUDGET_MS.
 *   If it is not ready in time the panel uses the scale-and-fade instead, so
 *   the user never waits long and never sees a stutter.
 * - At the end of an open the live panel appears under the canvas and the
 *   canvas fades out over REVEAL_MS, hiding small raster/text differences.
 *
 * Mobile, reduced motion, a hidden capsule and missing WebGL2 use the
 * scale-and-fade or a plain fade.
 */
const GENIE_MS = 520;
const REVEAL_MS = 90;
const SNAPSHOT_BUDGET_MS = 160;
const REFRESH_QUIET_MS = 600;
const OPEN_MS = 280;
const CLOSE_MS = 200;
const FADE_MS = 160;
const START_SCALE = 0.9;
const EASE_OUT = "cubic-bezier(0.2, 0, 0, 1)";
const EASE_IN = "cubic-bezier(0.3, 0, 0.8, 0.15)";
const MOTION_ATTR = "data-brief-motion";

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

type Genie = {
  direction: "open" | "close";
  progress: number;
  raf: number;
  rect: BriefRect;
  anchor: BriefRect;
};

type PendingClose =
  | { kind: "genie"; rect: BriefRect; anchor: BriefRect; from: number }
  | { kind: "clone"; clone: HTMLElement; toCapsule: boolean; restoreScroll: () => void };

function visibleRect(element: Element | null): BriefRect | null {
  if (!element) return null;
  const r = element.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
}

const anchorRect = () => visibleRect(document.querySelector("[data-brief-anchor]"));
const isAnimating = (node: HTMLElement) =>
  typeof node.getAnimations === "function" && node.getAnimations().length > 0;

function originFor(rect: BriefRect, anchor: BriefRect) {
  return `${anchor.x + anchor.width / 2 - rect.x}px ${anchor.y + anchor.height / 2 - rect.y}px`;
}

function whenIdle(callback: () => void) {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(callback, { timeout: 1500 });
    return () => window.cancelIdleCallback(id);
  }
  const id = setTimeout(callback, 0);
  return () => clearTimeout(id);
}

export function useBriefGenie(open: boolean) {
  const { reduceMotion } = useMotionPreference();
  const reduceMotionRef = useRef(reduceMotion);
  useLayoutEffect(() => {
    reduceMotionRef.current = reduceMotion;
  }, [reduceMotion]);

  const nodeRef = useRef<HTMLDivElement | null>(null);
  const rectRef = useRef<BriefRect | null>(null);
  const rendererRef = useRef<GenieRenderer | null | false>(null);
  const layerRef = useRef<HTMLElement | null>(null);
  const textureSigRef = useRef<string | null>(null);
  const snapshotRef = useRef<Promise<boolean> | null>(null);
  const genieRef = useRef<Genie | null>(null);
  const fallbackRef = useRef<Animation[]>([]);
  const ghostRef = useRef<HTMLElement | null>(null);
  const pendingCloseRef = useRef<PendingClose | null>(null);
  const generationRef = useRef(0);
  const budgetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelIdleRef = useRef<(() => void) | null>(null);
  const watchRef = useRef<(() => void) | null>(null);

  const renderer = () => {
    if (rendererRef.current === null) {
      try {
        rendererRef.current = createGenieRenderer() ?? false;
      } catch {
        rendererRef.current = false;
      }
    }
    return rendererRef.current || null;
  };

  const genieAllowed = () => !reduceMotionRef.current && window.innerWidth >= 1024;

  /** Rect of the panel's layout box (a running scale animation would distort a live read). */
  const layoutRect = (node: HTMLElement) => {
    if (isAnimating(node) && rectRef.current) return rectRef.current;
    const rect = visibleRect(node);
    if (rect) rectRef.current = rect;
    return rect;
  };

  // ---- layers -------------------------------------------------------------

  const removeLayer = () => {
    layerRef.current?.getAnimations?.().forEach((animation) => animation.cancel());
    layerRef.current?.remove();
    layerRef.current = null;
  };

  const showLayer = (gl: GenieRenderer) => {
    if (!layerRef.current) {
      const layer = document.createElement("div");
      layer.className = "brief-genie-layer";
      layer.inert = true;
      layer.setAttribute("aria-hidden", "true");
      layer.append(gl.canvas);
      document.body.append(layer);
      layerRef.current = layer;
    }
    layerRef.current.getAnimations?.().forEach((animation) => animation.cancel());
    return layerRef.current;
  };

  const stopFallback = () => {
    fallbackRef.current.forEach((animation) => animation.cancel());
    fallbackRef.current = [];
    ghostRef.current?.remove();
    ghostRef.current = null;
    const node = nodeRef.current;
    node?.style.removeProperty("transform-origin");
    node?.style.removeProperty("will-change");
  };

  const reveal = (node: HTMLElement | null) => node?.removeAttribute(MOTION_ATTR);

  /** Ends any genie loop. `revealLive` shows the live panel if it was hidden for an open. */
  const stopGenie = (revealLive: boolean) => {
    const genie = genieRef.current;
    if (genie) cancelAnimationFrame(genie.raf);
    genieRef.current = null;
    removeLayer();
    if (revealLive) reveal(nodeRef.current);
  };

  // ---- fallback motion (scale-and-fade / fade) ------------------------------

  const track = (animation: Animation, done: () => void) => {
    fallbackRef.current.push(animation);
    void animation.finished.then(
      () => {
        if (fallbackRef.current.includes(animation)) done();
      },
      () => undefined,
    );
  };

  const fallbackOpen = (node: HTMLElement, rect: BriefRect | null, anchor: BriefRect | null) => {
    stopFallback();
    reveal(node);
    if (typeof node.animate !== "function") return;
    const toCapsule = Boolean(rect && anchor && genieAllowed());
    const fade = node.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: toCapsule ? OPEN_MS * 0.6 : FADE_MS,
      easing: "ease-out",
      fill: "backwards",
    });
    if (!toCapsule) {
      track(fade, stopFallback);
      return;
    }
    fallbackRef.current.push(fade);
    node.style.transformOrigin = originFor(rect!, anchor!);
    node.style.willChange = "transform, opacity";
    track(
      node.animate([{ transform: `scale(${START_SCALE})` }, { transform: "none" }], {
        duration: OPEN_MS,
        easing: EASE_OUT,
        fill: "backwards",
      }),
      () => {
        stopFallback();
        scheduleRefresh();
      },
    );
  };

  /** Static copy for the fallback close (Radix unmounts the live panel at once). */
  const cloneForClose = (node: HTMLElement): PendingClose | null => {
    const computed = getComputedStyle(node);
    const transform = computed.transform && computed.transform !== "none" ? computed.transform : "none";
    const opacity = node.hasAttribute(MOTION_ATTR) ? "0" : computed.opacity || "1";
    const rect = layoutRect(node);
    stopFallback();
    if (!rect) return null;
    const anchor = anchorRect();
    const toCapsule = Boolean(anchor && genieAllowed());
    const clone = node.cloneNode(true) as HTMLElement;
    for (const attr of ["role", "aria-modal", "id", "data-state", MOTION_ATTR]) clone.removeAttribute(attr);
    clone.querySelectorAll("[id]").forEach((child) => child.removeAttribute("id"));
    clone.inert = true;
    clone.setAttribute("aria-hidden", "true");
    Object.assign(clone.style, {
      position: "fixed",
      left: `${rect.x}px`,
      top: `${rect.y}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      maxWidth: "none",
      maxHeight: "none",
      margin: "0",
      translate: "none",
      transform,
      opacity,
      transformOrigin: toCapsule ? originFor(rect, anchor!) : "50% 50%",
      pointerEvents: "none",
      willChange: "transform, opacity",
    });
    const originals = [node, ...node.querySelectorAll<HTMLElement>("*")];
    const copies = [clone, ...clone.querySelectorAll<HTMLElement>("*")];
    const positions = originals.map((child) => ({ top: child.scrollTop, left: child.scrollLeft }));
    const restoreScroll = () =>
      positions.forEach((position, i) => {
        if (!position.top && !position.left) return;
        copies[i].scrollTop = position.top;
        copies[i].scrollLeft = position.left;
      });
    return { kind: "clone", clone, toCapsule, restoreScroll };
  };

  const fallbackClose = (pending: Extract<PendingClose, { kind: "clone" }>) => {
    stopFallback();
    const ghost = document.createElement("div");
    ghost.className = "brief-fade-ghost";
    ghost.inert = true;
    ghost.setAttribute("aria-hidden", "true");
    ghost.append(pending.clone);
    document.body.append(ghost);
    ghostRef.current = ghost;
    pending.restoreScroll();
    const { clone, toCapsule } = pending;
    if (typeof clone.animate !== "function") {
      stopFallback();
      return;
    }
    const opacity = clone.style.opacity || "1";
    track(
      toCapsule
        ? clone.animate(
            [
              { transform: clone.style.transform || "none", opacity },
              { transform: `scale(${START_SCALE})`, opacity: 0 },
            ],
            { duration: CLOSE_MS, easing: EASE_IN, fill: "forwards" },
          )
        : clone.animate([{ opacity }, { opacity: 0 }], { duration: FADE_MS, easing: "ease-in", fill: "forwards" }),
      stopFallback,
    );
  };

  // ---- genie ----------------------------------------------------------------

  /**
   * `holdFrames` keeps the first (invisible, fully-collapsed) frame on screen
   * for a couple of frames before the timeline starts. Used right after a new
   * picture is uploaded so the GPU finishes the upload before anything moves.
   */
  const runGenie = (
    direction: Genie["direction"],
    rect: BriefRect,
    anchor: BriefRect,
    from: number,
    holdFrames = 0,
  ) => {
    const gl = renderer();
    if (!gl?.hasTexture()) return false;
    const previous = genieRef.current;
    if (previous) cancelAnimationFrame(previous.raf);
    showLayer(gl);
    gl.resize();
    gl.draw(rect, anchor, from);
    const to = direction === "open" ? 0 : 1;
    const duration = Math.max(1, GENIE_MS * Math.abs(to - from));
    let startedAt = performance.now();
    const genie: Genie = { direction, progress: from, raf: 0, rect, anchor };
    genieRef.current = genie;
    const finish = () => {
      genieRef.current = null;
      if (direction === "close") {
        removeLayer();
        return;
      }
      // Live panel appears under the canvas; the canvas fades out on top.
      reveal(nodeRef.current);
      const layer = layerRef.current;
      if (!layer || typeof layer.animate !== "function") {
        removeLayer();
        return;
      }
      const fade = layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: REVEAL_MS, easing: "linear", fill: "forwards" });
      void fade.finished.then(
        () => {
          if (layerRef.current === layer && !genieRef.current) removeLayer();
          scheduleRefresh();
        },
        () => undefined,
      );
    };
    const tick = (now: number) => {
      if (genieRef.current !== genie) return;
      const t = Math.min(1, Math.max(0, (now - startedAt) / duration));
      genie.progress = from + (to - from) * easeInOut(t);
      gl.draw(rect, anchor, genie.progress);
      if (t < 1) genie.raf = requestAnimationFrame(tick);
      else finish();
    };
    let held = 0;
    const hold = () => {
      if (genieRef.current !== genie) return;
      if (held++ < holdFrames) {
        genie.raf = requestAnimationFrame(hold);
        return;
      }
      startedAt = performance.now();
      genie.raf = requestAnimationFrame(tick);
    };
    hold();
    return true;
  };

  // ---- picture of the panel -------------------------------------------------

  /** Takes a picture if the current one is stale. Resolves true when a matching texture is on the GPU. */
  const takeSnapshot = (node: HTMLElement): Promise<boolean> => {
    if (snapshotRef.current) return snapshotRef.current;
    const gl = renderer();
    const rect = layoutRect(node);
    if (!gl || !rect) return Promise.resolve(false);
    const before = panelSignature(node, rect);
    if (gl.hasTexture() && textureSigRef.current === before) return Promise.resolve(true);
    const job = snapshotPanel(node, rect)
      .then((picture) => {
        try {
          if (nodeRef.current !== node) return false;
          // The panel changed while we were drawing it: the picture is already stale.
          if (panelSignature(node, rect) !== before) {
            scheduleRefresh();
            return false;
          }
          // Never swap the texture under a running genie.
          if (genieRef.current) {
            scheduleRefresh();
            return false;
          }
          if (!gl.setTexture(picture)) return false;
          textureSigRef.current = before;
          return true;
        } finally {
          if ("close" in picture) picture.close(); // the GPU keeps its own copy
        }
      })
      .catch(() => false)
      .finally(() => {
        snapshotRef.current = null;
      });
    snapshotRef.current = job;
    return job;
  };

  const scheduleRefresh = () => {
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    cancelIdleRef.current?.();
    cancelIdleRef.current = null;
    if (!genieAllowed() || renderer() === null) return;
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null;
      cancelIdleRef.current = whenIdle(() => {
        cancelIdleRef.current = null;
        const node = nodeRef.current;
        if (!node || !node.isConnected) return;
        if (genieRef.current || node.hasAttribute(MOTION_ATTR) || isAnimating(node)) {
          scheduleRefresh();
          return;
        }
        void takeSnapshot(node);
      });
    }, REFRESH_QUIET_MS);
  };

  /** Re-take the picture after the panel settles following any change or scroll. */
  const watch = (node: HTMLElement) => {
    watchRef.current?.();
    const onChange = () => scheduleRefresh();
    const observer =
      typeof MutationObserver === "function"
        ? new MutationObserver((records) => {
            const relevant = records.some(
              (record) =>
                !(record.target === node && (record.attributeName === MOTION_ATTR || record.attributeName === "style")),
            );
            if (relevant) onChange();
          })
        : null;
    observer?.observe(node, { subtree: true, childList: true, attributes: true, characterData: true });
    node.addEventListener("scroll", onChange, { capture: true, passive: true });
    watchRef.current = () => {
      observer?.disconnect();
      node.removeEventListener("scroll", onChange, { capture: true });
      watchRef.current = null;
    };
  };

  const clearTimers = () => {
    if (budgetTimerRef.current) clearTimeout(budgetTimerRef.current);
    budgetTimerRef.current = null;
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = null;
    cancelIdleRef.current?.();
    cancelIdleRef.current = null;
  };

  // ---- open -----------------------------------------------------------------

  /** Runs when Radix attaches the panel, before the first paint. */
  const panelRef = useCallback((node: HTMLDivElement | null) => {
    nodeRef.current = node;
    if (!node) {
      watchRef.current?.();
      clearTimers();
      return;
    }
    if (node.getAttribute("data-state") === "closed") return;
    const generation = ++generationRef.current;
    pendingCloseRef.current = null;
    stopFallback();
    const rect = visibleRect(node);
    rectRef.current = rect;
    const anchor = anchorRect();
    const gl = genieAllowed() && rect && anchor ? renderer() : null;
    if (!gl || !rect || !anchor) {
      stopGenie(false);
      fallbackOpen(node, rect, anchor);
      return;
    }
    watch(node);
    node.setAttribute(MOTION_ATTR, "pending");

    // Matching picture already on the GPU: genie straight away (or reverse a close mid-flight).
    if (gl.hasTexture() && textureSigRef.current === panelSignature(node, rect)) {
      const closing = genieRef.current;
      runGenie("open", rect, anchor, closing?.direction === "close" ? closing.progress : 1);
      return;
    }

    // No matching picture: give a fresh one a short budget, then fall back.
    stopGenie(false);
    let settled = false;
    const fallback = () => {
      if (settled || generation !== generationRef.current) return;
      settled = true;
      fallbackOpen(node, rect, anchor);
    };
    budgetTimerRef.current = setTimeout(fallback, SNAPSHOT_BUDGET_MS);
    void takeSnapshot(node).then((ready) => {
      if (settled || generation !== generationRef.current || nodeRef.current !== node) return;
      if (budgetTimerRef.current) clearTimeout(budgetTimerRef.current);
      budgetTimerRef.current = null;
      if (!ready || !runGenie("open", rect, anchorRect() ?? anchor, 1, 4)) {
        fallback();
        return;
      }
      settled = true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- helpers only read refs
  }, []);

  // ---- close ----------------------------------------------------------------

  /** Called just before the dialog closes, while the live panel still exists. */
  const capture = useCallback(() => {
    const node = nodeRef.current;
    pendingCloseRef.current = null;
    if (!node) return;
    generationRef.current++;
    if (budgetTimerRef.current) clearTimeout(budgetTimerRef.current);
    budgetTimerRef.current = null;

    const genie = genieRef.current;
    if (genie?.direction === "open") {
      pendingCloseRef.current = { kind: "genie", rect: genie.rect, anchor: genie.anchor, from: genie.progress };
      return;
    }
    removeLayer(); // an open's reveal fade may still be running

    const gl = rendererRef.current || null;
    const anchor = anchorRect();
    const settled = !node.hasAttribute(MOTION_ATTR) && !isAnimating(node);
    if (gl?.hasTexture() && anchor && settled && genieAllowed()) {
      const rect = layoutRect(node);
      if (rect && textureSigRef.current === panelSignature(node, rect)) {
        pendingCloseRef.current = { kind: "genie", rect, anchor, from: 0 };
        return;
      }
    }
    pendingCloseRef.current = cloneForClose(node);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- helpers only read refs
  }, []);

  useLayoutEffect(() => {
    if (open) return;
    const pending = pendingCloseRef.current;
    pendingCloseRef.current = null;
    if (!pending) return;
    if (pending.kind === "genie") {
      if (!runGenie("close", pending.rect, pending.anchor, pending.from)) stopGenie(false);
      return;
    }
    stopGenie(false);
    fallbackClose(pending);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- helpers only read refs
  }, [open]);

  // ---- resize / unmount -----------------------------------------------------

  useLayoutEffect(() => {
    const onResize = () => {
      // Geometry and the picture's size no longer match the panel.
      stopGenie(true);
      stopFallback();
      textureSigRef.current = null;
      rectRef.current = null;
      if (nodeRef.current) scheduleRefresh();
    };
    window.addEventListener("resize", onResize);
    // While idle: fetch the panel's web fonts and create the WebGL context
    // (shader compile, buffer allocation) so the first open pays for neither.
    const cancelPrewarm = whenIdle(() => {
      if (!genieAllowed()) return;
      void prewarmSnapshotFonts("morning-brief").catch(() => undefined);
      renderer()?.resize();
    });
    return () => {
      cancelPrewarm();
      window.removeEventListener("resize", onResize);
      clearTimers();
      watchRef.current?.();
      stopGenie(false);
      stopFallback();
      const gl = rendererRef.current;
      if (gl) gl.dispose();
      rendererRef.current = null;
      textureSigRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount/unmount only
  }, []);

  return { panelRef, capture };
}
