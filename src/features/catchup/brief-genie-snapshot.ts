import type { BriefRect } from "./brief-genie-geometry";

/*
 * Picture of the live Morning Brief for the genie texture.
 *
 * A lean SVG <foreignObject> rasteriser instead of html-to-image. Measured in
 * Chrome on an M1, html-to-image spent ~1 s per picture: it copies every
 * computed style property onto every node, and embedded all 28 Google Fonts
 * subsets (1.1 MB) that the SVG then decoded on the main thread. Here:
 * - the page's own CSS rules go in once as a <style> block (cached), so the
 *   copy is a plain cloneNode with no per-node style work;
 * - only the font files that cover Latin text in families the panel actually
 *   uses are embedded (fetched once per session);
 * - each image is fetched once, downscaled to its displayed size and cached
 *   as a data URL;
 * - the SVG viewport is the window, so media queries and viewport units
 *   resolve exactly as on the live page; the panel is cropped out on draw.
 *
 * `panelSignature` says whether a stored picture still matches what is on
 * screen; a stale picture is never animated.
 */

const XHTML = "http://www.w3.org/1999/xhtml";
const BLANK_PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
/** Inherited properties the panel receives from <body> on the live page. */
const INHERITED = [
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "color",
  "letter-spacing",
  "font-feature-settings",
  "font-variation-settings",
  "-webkit-font-smoothing",
  "text-rendering",
];

/** FNV-1a over the panel markup, its size and every scroll offset inside it. */
export function panelSignature(panel: HTMLElement, rect: BriefRect): string {
  let hash = 0x811c9dc5;
  const feed = (text: string) => {
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
  };
  feed(panel.innerHTML);
  feed(`|${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(rect.width)}x${Math.round(rect.height)}|`);
  const nodes = panel.querySelectorAll<HTMLElement>("*");
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.scrollTop || node.scrollLeft) feed(`${i}:${node.scrollTop},${node.scrollLeft};`);
  }
  if (panel.scrollTop) feed(`root:${panel.scrollTop}`);
  return (hash >>> 0).toString(36);
}

// ---- page CSS ---------------------------------------------------------------

let cssCache: { key: string; text: string } | null = null;

function readableRules(sheet: CSSStyleSheet): CSSRuleList | null {
  try {
    return sheet.cssRules;
  } catch {
    return null; // cross-origin (Google Fonts); fonts are embedded separately
  }
}

/** Every same-origin rule except @font-face/@import, joined once per stylesheet set. */
function pageCss(): string {
  const sheets = Array.from(document.styleSheets);
  const lists = sheets.map(readableRules);
  const key = lists.map((rules) => (rules ? rules.length : "x")).join(",");
  if (cssCache?.key === key) return cssCache.text;
  const parts: string[] = [];
  for (const rules of lists) {
    if (!rules) continue;
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSFontFaceRule || rule instanceof CSSImportRule) continue;
      parts.push(rule.cssText);
    }
  }
  cssCache = { key, text: parts.join("\n") };
  return cssCache.text;
}

// ---- fonts ------------------------------------------------------------------

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** True when a unicode-range covers basic Latin letters (or there is no range). */
function coversLatin(range: string | undefined) {
  if (!range) return true;
  return range.split(",").some((part) => {
    const [lo, hi] = part.trim().replace(/^U\+/i, "").split("-");
    if (lo.includes("?")) {
      const a = parseInt(lo.replace(/\?/g, "0"), 16);
      const b = parseInt(lo.replace(/\?/g, "F"), 16);
      return a <= 0x61 && b >= 0x41;
    }
    const a = parseInt(lo, 16);
    const b = hi ? parseInt(hi, 16) : a;
    return a <= 0x61 && b >= 0x41;
  });
}

const familyName = (value: string) => value.split(",")[0].trim().replace(/^["']|["']$/g, "").toLowerCase();

/** @font-face blocks as text: readable stylesheets plus fetched cross-origin font CSS. */
let sources: { key: string; job: Promise<{ css: string; base: string }[]> } | null = null;
function fontFaceSources(): Promise<{ css: string; base: string }[]> {
  const sheets = Array.from(document.styleSheets);
  const key = sheets.map((sheet) => sheet.href ?? "inline").join("|");
  if (sources?.key === key) return sources.job;
  const job = (async () => {
    const out: { css: string; base: string }[] = [];
    for (const sheet of sheets) {
      const rules = readableRules(sheet);
      if (rules) {
        const faces = Array.from(rules).filter((rule) => rule instanceof CSSFontFaceRule);
        if (faces.length) out.push({ css: faces.map((rule) => rule.cssText).join("\n"), base: sheet.href ?? document.baseURI });
      } else if (sheet.href) {
        try {
          const response = await fetch(sheet.href, { mode: "cors", credentials: "omit" });
          if (response.ok) out.push({ css: await response.text(), base: sheet.href });
        } catch {
          /* unreachable font CSS: that family falls back in the picture */
        }
      }
    }
    return out;
  })();
  sources = { key, job };
  return job;
}

/** Font files as data URLs, fetched once per session. */
const fontFiles = new Map<string, Promise<string | null>>();
function fontFile(url: string) {
  let job = fontFiles.get(url);
  if (!job) {
    job = fetch(url, { mode: "cors", credentials: "omit" })
      .then((response) => (response.ok ? response.blob() : null))
      .then((blob) => (blob ? toDataUrl(blob) : null))
      .catch(() => null);
    fontFiles.set(url, job);
  }
  return job;
}

const fontCss = new Map<string, Promise<string>>();

/** Latin-only @font-face rules for the given families, with font files inlined (cached per family set). */
function embeddedFonts(used: Set<string>): Promise<string> {
  const key = [...used].sort().join("|");
  const cached = fontCss.get(key);
  if (cached) return cached;
  const job = (async () => {
    const files = new Map<string, Promise<string | null>>();
    const faces: string[] = [];
    for (const { css, base } of await fontFaceSources()) {
      for (const match of css.matchAll(/@font-face\s*{([^}]*)}/g)) {
        const body = match[1];
        const family = /font-family:\s*([^;]+)/i.exec(body)?.[1];
        if (!family || !used.has(familyName(family))) continue;
        if (!coversLatin(/unicode-range:\s*([^;]+)/i.exec(body)?.[1])) continue;
        const url = /url\(\s*["']?([^"')]+)["']?\s*\)/i.exec(body)?.[1];
        if (!url) continue;
        const absolute = new URL(url, base).href;
        if (!files.has(absolute)) files.set(absolute, fontFile(absolute));
        faces.push(body.replace(/src:\s*[^;]+;?/i, `src: url("__FONT__${absolute}__");`));
      }
    }
    const inlined = new Map<string, string | null>();
    for (const [url, file] of files) inlined.set(url, await file);
    return faces
      .map((body) => {
        const url = /__FONT__(.+?)__/.exec(body)?.[1] ?? "";
        const data = inlined.get(url);
        return data ? `@font-face{${body.replace(`__FONT__${url}__`, data)}}` : "";
      })
      .join("\n");
  })().catch(() => "");
  fontCss.set(key, job);
  return job;
}

function familiesIn(panel: HTMLElement) {
  const used = new Set<string>();
  for (const node of [panel, ...panel.querySelectorAll<HTMLElement>("*")]) {
    used.add(familyName(getComputedStyle(node).fontFamily));
  }
  return used;
}

/**
 * Fetches the font files for an element class ahead of time (idle, before the
 * first open) so the first picture does not wait on the network.
 */
export function prewarmSnapshotFonts(className: string) {
  const probe = document.createElement("div");
  probe.className = className;
  probe.hidden = true;
  document.body.append(probe);
  const family = familyName(getComputedStyle(probe).fontFamily);
  probe.remove();
  pageCss();
  return embeddedFonts(new Set([family]));
}

// ---- images -----------------------------------------------------------------

const images = new Map<string, Promise<string>>();

/** One fetch per URL, downscaled to at most 2x its displayed size. */
function inlineImage(src: string, width: number, height: number): Promise<string> {
  if (src.startsWith("data:")) return Promise.resolve(src);
  let job = images.get(src);
  if (!job) {
    job = (async () => {
      const response = await fetch(src, { mode: "cors", credentials: "omit" });
      if (!response.ok) return BLANK_PIXEL;
      const blob = await response.blob();
      if (blob.type.includes("svg")) return toDataUrl(blob);
      const bitmap = await createImageBitmap(blob);
      const scale = Math.min(1, Math.max((width * 2) / bitmap.width, (height * 2) / bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      return blob.type.includes("jpeg") ? canvas.toDataURL("image/jpeg", 0.88) : canvas.toDataURL("image/png");
    })().catch(() => BLANK_PIXEL);
    images.set(src, job);
  }
  return job;
}

// ---- copy + raster ----------------------------------------------------------

/** Static, detached copy with scroll offsets, form values and image data baked in. */
async function preparedCopy(panel: HTMLElement, rect: BriefRect) {
  const originals = [panel, ...panel.querySelectorAll<HTMLElement>("*")];
  const sources = originals.map((node) =>
    node instanceof HTMLImageElement && (node.currentSrc || node.src)
      ? inlineImage(node.currentSrc || node.src, node.clientWidth || 1, node.clientHeight || 1)
      : null,
  );
  const copy = panel.cloneNode(true) as HTMLElement;
  const copies = [copy, ...copy.querySelectorAll<HTMLElement>("*")];
  originals.forEach((node, i) => {
    const target = copies[i];
    if (!target) return;
    if (node.scrollTop || node.scrollLeft) {
      target.style.overflow = "hidden";
      for (const child of target.children) {
        if (child instanceof HTMLElement) {
          child.style.translate = `${-node.scrollLeft}px ${-node.scrollTop}px`;
        }
      }
    }
    if (node instanceof HTMLInputElement) {
      if (node.type === "checkbox" || node.type === "radio") target.toggleAttribute("checked", node.checked);
      else target.setAttribute("value", node.value);
    } else if (node instanceof HTMLTextAreaElement) {
      target.textContent = node.value;
    } else if (node instanceof HTMLCanvasElement) {
      try {
        const img = document.createElement("img");
        img.src = node.toDataURL();
        img.className = node.className;
        img.setAttribute("style", node.getAttribute("style") ?? "");
        target.replaceWith(img);
      } catch {
        /* tainted canvas stays blank */
      }
    }
  });
  for (const attr of ["id", "role", "aria-modal", "data-state", "data-brief-motion"]) copy.removeAttribute(attr);
  Object.assign(copy.style, {
    position: "absolute",
    left: `${rect.x}px`,
    top: `${rect.y}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    maxWidth: "none",
    maxHeight: "none",
    margin: "0",
    transform: "none",
    translate: "none",
    opacity: "1",
    visibility: "visible",
    animation: "none",
  });
  const data = await Promise.all(sources);
  const copyImages = new Map<number, HTMLImageElement>();
  originals.forEach((node, i) => {
    if (data[i] && copies[i] instanceof HTMLImageElement) copyImages.set(i, copies[i] as HTMLImageElement);
  });
  for (const [i, img] of copyImages) {
    img.removeAttribute("srcset");
    img.removeAttribute("loading");
    img.src = data[i]!;
  }
  return copy;
}

function loadImage(url: string) {
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  return img.decode().then(() => img);
}

/** Resolves with a GPU-friendly ImageBitmap of the panel (or the 2D canvas where unsupported). */
export async function snapshotPanel(panel: HTMLElement, rect: BriefRect): Promise<ImageBitmap | HTMLCanvasElement> {
  const [fonts, copy] = await Promise.all([embeddedFonts(familiesIn(panel)), preparedCopy(panel, rect)]);
  performance.mark?.("brief-genie:snapshot:start");
  try {
    const viewW = window.innerWidth;
    const viewH = window.innerHeight;
    const inherited = getComputedStyle(panel.parentElement ?? document.body);
    const root = document.createElementNS(XHTML, "div") as HTMLDivElement;
    root.className = document.documentElement.className;
    root.setAttribute(
      "style",
      `position:relative;width:${viewW}px;height:${viewH}px;margin:0;overflow:hidden;` +
        INHERITED.map((name) => `${name}:${inherited.getPropertyValue(name)}`).join(";"),
    );
    const style = document.createElementNS(XHTML, "style");
    // Overlay scrollbars on the live page would render as classic bars here.
    style.textContent =
      `${fonts}\n${pageCss()}\n` +
      "*{scrollbar-width:none!important}*::-webkit-scrollbar{display:none!important}";
    root.append(style, copy);
    const markup = new XMLSerializer().serializeToString(root);
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${viewW}" height="${viewH}">` +
      `<foreignObject x="0" y="0" width="100%" height="100%">${markup}</foreignObject></svg>`;
    const image = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(rect.width * ratio));
    const height = Math.max(1, Math.round(rect.height * ratio));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("brief-genie-2d");
    ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, width, height);
    // A bitmap of the (untainted) canvas uploads to WebGL as a GPU copy. A
    // bitmap made straight from the SVG image would be flagged cross-origin
    // by Chrome because of <foreignObject>, so the canvas step stays.
    if (typeof createImageBitmap === "function") {
      try {
        return await createImageBitmap(canvas);
      } catch {
        /* upload the canvas itself */
      }
    }
    return canvas;
  } finally {
    try {
      performance.measure?.("brief-genie:snapshot", "brief-genie:snapshot:start");
    } catch {
      /* marks are diagnostics only */
    }
  }
}
