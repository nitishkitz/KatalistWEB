import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { guardHostedBackend, openSettled, signInClear } from "./xc-helpers";

test.describe.configure({ timeout: 240_000 });

/**
 * Catalogue 07 (docs/testing/catalogue/07-cross-cutting.md): narrow windows, 200% zoom, the dark
 * system preference and colour contrast on the signed-in web screens. Demo Persona only; every run
 * must point VITE_SUPABASE_URL at an unreachable local port, and the guard below fails the test if
 * any request still reaches a hosted Supabase project.
 */

const PAGES = ["/", "/lists", "/buckets", "/team", "/nudges", "/me"] as const;


async function horizontalOverflow(page: Page) {
  return page.evaluate(() => {
    const root = document.scrollingElement ?? document.documentElement;
    const offenders = [...document.querySelectorAll<HTMLElement>("body *")]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.right > window.innerWidth + 1 && getComputedStyle(el).position !== "fixed";
      })
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}.${String(el.className).slice(0, 60)}`);
    return { scrollWidth: root.scrollWidth, innerWidth: window.innerWidth, offenders };
  });
}

for (const [id, size] of [
  ["XC-SIZE-001", { width: 320, height: 640 }],
  ["XC-SCALE-008", { width: 640, height: 400 }],
] as const) {
  test(`${id}: no horizontal page scroll at ${size.width}x${size.height} on the signed-in pages`, async ({ page }) => {
    const hosted = guardHostedBackend(page);
    await page.setViewportSize(size);
    test.skip(!(await signInClear(page)), "VITE_KATALIST_DEMO_MODE is not enabled");
    const failures: string[] = [];
    for (const path of PAGES) {
      await openSettled(page, path);
      const o = await horizontalOverflow(page);
      if (o.scrollWidth > o.innerWidth + 1) failures.push(`${path}: scrollWidth ${o.scrollWidth} > ${o.innerWidth} (${o.offenders.join(", ")})`);
      if (path === "/") {
        const box = page.locator('[aria-label="Magic Box"]:visible').first();
        if (!(await box.isVisible())) failures.push("/: Magic Box is not visible");
      }
    }
    expect(failures, failures.join("\n")).toEqual([]);
    expect(hosted, "a request reached a hosted Supabase project").toEqual([]);
  });
}

test("XC-THEME-002: a dark operating-system preference leaves every signed-in page light", async ({ page }) => {
  const hosted = guardHostedBackend(page);
  await page.emulateMedia({ colorScheme: "dark" });
  test.skip(!(await signInClear(page)), "VITE_KATALIST_DEMO_MODE is not enabled");
  const failures: string[] = [];
  for (const path of PAGES) {
    await openSettled(page, path);
    const state = await page.evaluate(() => {
      // Resolve any CSS colour (oklch, lab, rgb) to sRGB through a canvas, then take its luminance.
      const ctx = document.createElement("canvas").getContext("2d")!;
      const luminance = (css: string) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, 1, 1);
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => {
          const c = v / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const bodyBg = getComputedStyle(document.body).backgroundColor;
      const htmlBg = getComputedStyle(document.documentElement).backgroundColor;
      const bg = bodyBg === "rgba(0, 0, 0, 0)" ? htmlBg : bodyBg;
      return {
        dark: document.documentElement.classList.contains("dark") || document.body.classList.contains("dark"),
        bg,
        bgLum: luminance(bg),
        textLum: luminance(getComputedStyle(document.body).color),
      };
    });
    if (state.dark) failures.push(`${path}: .dark class applied`);
    if (state.bgLum < 0.6) failures.push(`${path}: page background ${state.bg} is not light`);
    if (state.textLum > 0.3) failures.push(`${path}: body text is not dark`);
  }
  expect(failures, failures.join("\n")).toEqual([]);
  expect(hosted).toEqual([]);
});

test("XC-THEME-004: axe finds no serious color-contrast violations on the signed-in pages", async ({ page }) => {
  const hosted = guardHostedBackend(page);
  test.skip(!(await signInClear(page)), "VITE_KATALIST_DEMO_MODE is not enabled");
  const failures: string[] = [];
  for (const path of PAGES) {
    await openSettled(page, path);
    const results = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
    for (const v of results.violations.filter((x) => x.impact === "serious" || x.impact === "critical")) {
      const samples = v.nodes
        .slice(0, 3)
        .map((n) => `${n.target.join(" ")} ${n.any[0]?.data ? JSON.stringify(n.any[0].data) : ""}`)
        .join(" | ");
      failures.push(`${path}: ${v.id} on ${v.nodes.length} nodes: ${samples}`);
    }
  }
  expect(failures, failures.join("\n")).toEqual([]);
  expect(hosted).toEqual([]);
});
