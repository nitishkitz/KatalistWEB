import { toCanvas } from "html-to-image";
import type { BriefRect } from "./brief-genie-geometry";
import { briefGenieRow, renderBriefGenie } from "./brief-genie-renderer";

const DOM_STRIPS = 48;
const KEYFRAMES = 16;

function easeInOut(t: number) {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}

function attachShade(root: HTMLElement) {
  const shade = document.createElement("div");
  shade.className = "brief-genie-shade";
  root.append(shade);
}

/** Hide the live Dialog for the life of this ghost — body classes get cleared by HMR/effects. */
function attachLivePanelHide(root: HTMLElement) {
  document.body.classList.add("brief-genie-active");
  const style = document.createElement("style");
  style.setAttribute("data-brief-genie-hide", "true");
  // Only the live Dialog — never clones inside .brief-genie-ghost.
  style.textContent =
    'body.brief-genie-active [role="dialog"].morning-brief{opacity:0!important;visibility:hidden!important;pointer-events:none!important;animation:none!important}';
  document.head.append(style);
  const prev = (root as HTMLElement & { __genieHide?: () => void }).__genieHide;
  (root as HTMLElement & { __genieHide?: () => void }).__genieHide = () => {
    style.remove();
    document.body.classList.remove("brief-genie-active");
    prev?.();
  };
}

function releaseLivePanelHide(root: HTMLElement) {
  const hide = (root as HTMLElement & { __genieHide?: () => void }).__genieHide;
  hide?.();
  document.querySelectorAll("style[data-brief-genie-hide]").forEach((node) => node.remove());
  document.body.classList.remove("brief-genie-active");
}

/**
 * Sync DOM-strip warp of the real Morning Brief content (findings: no html-to-image
 * on the click path). Trapezoid matrix3d per strip toward the Catch Up capsule.
 */
function createDomStripWarp(surface: HTMLElement, rect: BriefRect, anchor: BriefRect) {
  const count = DOM_STRIPS;
  const rowHeight = rect.height / count;
  const bounds = new Map<Element, DOMRect>();
  for (const node of [surface, ...surface.querySelectorAll("*")]) {
    bounds.set(node, node.getBoundingClientRect());
  }

  const root = document.createElement("div");
  root.className = "brief-genie-ghost";
  root.inert = true;
  root.setAttribute("aria-hidden", "true");
  attachShade(root);
  attachLivePanelHide(root);

  const scrolls: { clone: HTMLElement; top: number; left: number }[] = [];

  const cloneBranch = (node: Node, top: number, bottom: number): Node => {
    if (!(node instanceof HTMLElement)) return node.cloneNode(true);
    const r = bounds.get(node)!;
    const clone = node.cloneNode(false) as HTMLElement;
    clone.removeAttribute("id");
    clone.removeAttribute("data-brief-motion");
    clone.removeAttribute("role");
    clone.removeAttribute("aria-modal");
    const outside = node !== surface && r.height > 0 && (r.bottom < top || r.top > bottom);
    if (outside) {
      Object.assign(clone.style, {
        height: `${r.height}px`,
        minHeight: `${r.height}px`,
        width: `${r.width}px`,
        boxSizing: "border-box",
        visibility: "hidden",
      });
      return clone;
    }
    if (node.tagName === "IMG") {
      const img = node as HTMLImageElement;
      const src = img.currentSrc || img.src;
      if (src) {
        Object.assign(clone.style, {
          display: "block",
          width: `${Math.max(1, r.width)}px`,
          height: `${Math.max(1, r.height)}px`,
          backgroundImage: `url("${src}")`,
          backgroundSize: img.style.objectFit === "contain" ? "contain" : "cover",
          backgroundPosition: "center",
          backgroundRepeat: "no-repeat",
        });
        return clone;
      }
    }
    for (const child of node.childNodes) clone.append(cloneBranch(child, top, bottom));
    if (node.scrollTop || node.scrollLeft) scrolls.push({ clone, top: node.scrollTop, left: node.scrollLeft });
    return clone;
  };

  const bands: HTMLElement[] = [];
  for (let i = 0; i < count; i++) {
    const band = document.createElement("div");
    band.className = "brief-genie-band";
    Object.assign(band.style, {
      position: "absolute",
      left: "0",
      top: "0",
      zIndex: "1",
      width: `${rect.width}px`,
      height: `${rowHeight + 1}px`,
      overflow: "hidden",
      transformOrigin: "top left",
      willChange: "transform",
      pointerEvents: "none",
    });
    const content = cloneBranch(
      surface,
      rect.y + i * rowHeight - 1,
      rect.y + (i + 1) * rowHeight + 1,
    ) as HTMLElement;
    // Drop Dialog chrome (fixed centering, animate-in opacity) — keep child UI classes.
    content.className = "brief-genie-surface";
    content.removeAttribute("role");
    content.removeAttribute("data-state");
    content.removeAttribute("data-brief-motion");
    Object.assign(content.style, {
      position: "absolute",
      left: "0px",
      top: `${-i * rowHeight}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      maxWidth: "none",
      maxHeight: "none",
      transform: "none",
      translate: "none",
      animation: "none",
      opacity: "1",
      visibility: "visible",
      margin: "0",
      filter: "none",
      boxShadow: "0 16px 50px rgba(48,16,77,.2)",
      borderRadius: "18px",
      background: "#fff",
      overflow: "hidden",
      pointerEvents: "none",
    });
    band.append(content);
    root.append(band);
    bands.push(band);
  }
  document.body.append(root);
  scrolls.forEach(({ clone, top, left }) => {
    clone.scrollTop = top;
    clone.scrollLeft = left;
  });

  /** Rectangular scanlines (geniejs-style) — avoid matrix3d shear that reads as a broken parallelogram. */
  const styleAt = (i: number, progress: number) => {
    const row = briefGenieRow(rect, anchor, i / count, progress);
    const next = briefGenieRow(rect, anchor, (i + 1) / count, progress);
    const width = Math.max(0.5, row.width);
    const height = Math.max(1, next.y - row.y + 1);
    const scaleX = width / rect.width;
    return {
      transform: `translate(${row.left}px, ${row.y}px) scaleX(${scaleX})`,
      height: `${height}px`,
    };
  };

  const animations: Animation[] = [];
  return {
    draw(progress: number) {
      bands.forEach((band, i) => {
        Object.assign(band.style, styleAt(i, progress));
      });
    },
    animate(from: number, to: number, duration: number) {
      for (const [i, band] of bands.entries()) {
        const frames = Array.from({ length: KEYFRAMES }, (_, step) => {
          const t = step / (KEYFRAMES - 1);
          const style = styleAt(i, from + (to - from) * easeInOut(t));
          return { offset: t, transform: style.transform, height: style.height };
        });
        animations.push(band.animate(frames, { duration, easing: "linear", fill: "both" }));
      }
      return Promise.all(animations.map((animation) => animation.finished));
    },
    sample(from: number, to: number, duration: number, startedAt: number) {
      const t = Math.min(1, (performance.now() - startedAt) / duration);
      return from + (to - from) * easeInOut(t);
    },
    dispose: () => {
      animations.forEach((animation) => animation.cancel());
      releaseLivePanelHide(root);
      root.remove();
    },
  };
}

/** 1px canvas scanlines — used when a full-fidelity texture is already warm. */
function createCanvasWarp(
  texture: HTMLCanvasElement,
  rect: BriefRect,
  anchor: BriefRect,
) {
  const pixelRatio = Math.min(2, window.devicePixelRatio || 1);
  const root = document.createElement("div");
  root.className = "brief-genie-ghost";
  root.inert = true;
  root.setAttribute("aria-hidden", "true");
  attachShade(root);
  attachLivePanelHide(root);

  const canvas = document.createElement("canvas");
  canvas.className = "brief-genie-canvas";
  const cssW = window.innerWidth;
  const cssH = window.innerHeight;
  canvas.width = Math.max(1, Math.round(cssW * pixelRatio));
  canvas.height = Math.max(1, Math.round(cssH * pixelRatio));
  Object.assign(canvas.style, {
    position: "absolute",
    inset: "0",
    zIndex: "1",
    width: "100%",
    height: "100%",
  });
  root.append(canvas);
  document.body.append(root);

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    root.remove();
    throw new Error("brief-genie-no-2d");
  }
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  let raf = 0;
  let cancelled = false;
  const draw = (progress: number) => {
    renderBriefGenie(ctx, texture, rect, anchor, progress, cssW, cssH);
  };

  return {
    draw,
    animate(from: number, to: number, duration: number) {
      return new Promise<void>((resolve) => {
        const t0 = performance.now();
        const tick = (now: number) => {
          if (cancelled) {
            resolve();
            return;
          }
          const t = Math.min(1, (now - t0) / duration);
          draw(from + (to - from) * easeInOut(t));
          if (t < 1) raf = requestAnimationFrame(tick);
          else resolve();
        };
        draw(from);
        raf = requestAnimationFrame(tick);
      });
    },
    sample(from: number, to: number, duration: number, startedAt: number) {
      const t = Math.min(1, (performance.now() - startedAt) / duration);
      return from + (to - from) * easeInOut(t);
    },
    dispose: () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      releaseLivePanelHide(root);
      root.remove();
    },
  };
}

/** Full-fidelity snapshot while the brief is idle (close / second open prefer this). */
export function prewarmBriefGenieTexture(surface: HTMLElement, rect: BriefRect): Promise<HTMLCanvasElement> {
  const pixelRatio = Math.min(1.5, window.devicePixelRatio || 1);
  return toCanvas(surface, {
    skipFonts: true,
    pixelRatio,
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    style: {
      opacity: "1",
      visibility: "visible",
      transform: "none",
      translate: "none",
      filter: "none",
      pointerEvents: "none",
      margin: "0",
      maxWidth: "none",
      maxHeight: "none",
    },
  });
}

/**
 * Prefer warm 1px canvas scanlines; otherwise sync DOM strips of the real window
 * so open/close never wait on html-to-image.
 */
export function createBriefGenieWarp(
  surface: HTMLElement,
  rect: BriefRect,
  anchor: BriefRect,
  texture?: HTMLCanvasElement | null,
) {
  if (texture && texture.width > 0 && texture.height > 0) {
    return createCanvasWarp(texture, rect, anchor);
  }
  return createDomStripWarp(surface, rect, anchor);
}
