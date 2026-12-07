import type { BriefRect } from "./brief-genie-geometry";

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const easeInQuad = (t: number) => t * t;

/**
 * UI Layouts Mac Genie scanline (https://www.ui-layouts.com/components/mac-genie).
 * Both left and right edges converge on the dock center; near-dock rows collapse first.
 * Progress 0 = full window; 1 = collapsed into the capsule.
 */
export function briefGenieRow(panel: BriefRect, anchor: BriefRect, row: number, progress: number) {
  const above = anchor.y + anchor.height / 2 < panel.y + panel.height / 2;
  // Rows nearest the capsule start moving first (matches UI Layouts minimize stagger).
  const proximity = above ? 1 - row : row;
  const xStart = (1 - proximity) * 0.65;
  const yStart = (1 - proximity) * 0.2;
  const xE = easeInOutCubic(clamp((progress - xStart) / (1 - xStart)));
  const yE = easeInQuad(clamp((progress - yStart) / (1 - yStart)));
  const dockX = anchor.x + anchor.width / 2;
  const dockY = anchor.y + anchor.height / 2;
  const left = lerp(panel.x, dockX, xE);
  const right = lerp(panel.x + panel.width, dockX, xE);
  return {
    left,
    width: Math.max(0, right - left),
    y: lerp(panel.y + row * panel.height, dockY, yE),
  };
}

/** 1px scanlines — same density as UI Layouts; required for a smooth funnel edge. */
export function renderBriefGenie(
  ctx: CanvasRenderingContext2D,
  texture: HTMLCanvasElement,
  panel: BriefRect,
  anchor: BriefRect,
  progress: number,
  viewportWidth: number,
  viewportHeight: number,
  _rowCount?: number,
) {
  ctx.clearRect(0, 0, viewportWidth, viewportHeight);
  const srcH = texture.height;
  const srcW = texture.width;
  if (srcH < 1 || srcW < 1 || panel.height < 1) return;

  // Map each destination CSS pixel row back to the texture.
  const lines = Math.max(1, Math.ceil(panel.height));
  for (let i = 0; i < lines; i++) {
    const rowT = i / lines;
    const row = briefGenieRow(panel, anchor, rowT, progress);
    if (row.width < 0.8) continue;
    const next = briefGenieRow(panel, anchor, (i + 1) / lines, progress);
    const destH = Math.max(1, next.y - row.y + 0.75);
    const sy = (i / lines) * srcH;
    const sh = Math.max(1, srcH / lines);
    ctx.drawImage(texture, 0, sy, srcW, sh, row.left, row.y, row.width, destH);
  }

  // Soft dock glow near the end of a suck (UI Layouts cue).
  if (progress > 0.75) {
    const a = easeInOutCubic((progress - 0.75) / 0.25) * 0.28;
    const dockX = anchor.x + anchor.width / 2;
    const dockY = anchor.y + anchor.height / 2;
    const g = ctx.createRadialGradient(dockX, dockY, 0, dockX, dockY, 48);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(1, "transparent");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, viewportWidth, viewportHeight);
  }
}
