import { type Page } from "@playwright/test";
import { signInPreview } from "./demo-sign-in";

/** Shared by the catalogue 07 specs (xc-*.spec.ts) only. */

/** Records every request that reaches a hosted Supabase project; each xc test asserts it stays empty. */
export function guardHostedBackend(page: Page): string[] {
  const hosted: string[] = [];
  page.on("request", (request) => {
    if (/\.supabase\.(co|in)\b/.test(request.url())) hosted.push(request.url());
  });
  return hosted;
}

/**
 * Closes the first-run product tour and the Morning Brief or Digest if either is open. The tour's
 * shield intercepts every pointer event, so a test that clicks must clear it first.
 */
export async function clearOverlays(page: Page, waitMs = 2_500): Promise<void> {
  const tour = page.locator("[data-tour-overlay]");
  await tour.waitFor({ state: "visible", timeout: waitMs }).catch(() => undefined);
  for (let i = 0; i < 3 && (await tour.isVisible()); i++) {
    const close = page.getByRole("button", { name: /^(Close, not now|Close tour|Not now|Skip tour)$/ }).first();
    if (await close.isVisible()) await close.click();
    else await page.keyboard.press("Escape");
    await tour.waitFor({ state: "hidden", timeout: 2_000 }).catch(() => undefined);
  }
  for (const name of ["Morning Brief", "Morning Digest"]) {
    const dialog = page.getByRole("dialog").filter({ hasText: name });
    if (await dialog.isVisible()) await page.keyboard.press("Escape");
  }
}

export async function signInClear(page: Page): Promise<boolean> {
  const ok = await signInPreview(page);
  if (ok) await clearOverlays(page, 5_000);
  return ok;
}

/** Opens a path, waits for the network to calm down, and clears the overlays. */
export async function openSettled(page: Page, path: string): Promise<void> {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
  await clearOverlays(page, 1_000);
}
