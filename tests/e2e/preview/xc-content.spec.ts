import { expect, test, type Page } from "@playwright/test";
import { clearOverlays, guardHostedBackend, openSettled, signInClear } from "./xc-helpers";

test.describe.configure({ timeout: 240_000 });

/**
 * Catalogue 07 (docs/testing/catalogue/07-cross-cutting.md): script injection through a Thing title,
 * a 300-character word, and a double click on Create List. Demo Persona only (the local demo store);
 * the guard fails the test if any request reaches a hosted Supabase project.
 */


async function toss(page: Page, title: string) {
  const input = page.getByRole("textbox", { name: "Magic Box" }).and(page.locator(":visible"));
  await expect(input).toBeVisible({ timeout: 10_000 });
  await input.fill(title);
  await page.getByRole("button", { name: "Toss Thing" }).and(page.locator(":visible")).click();
  // The toss confirmation is the receipt above the Magic Box ("Added to Next · <title>").
  const receipt = page.locator(".toss-receipt-container:visible").filter({ hasText: title.slice(0, 40) });
  await expect(receipt).toBeVisible({ timeout: 10_000 });
  return receipt;
}

async function openCreateList(page: Page) {
  await openSettled(page, "/lists");
  await expect(page.getByLabel("Search Lists")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: /New List/ }).and(page.locator(":visible")).first().click();
  const name = page.getByPlaceholder("e.g. Q3 Marketing Plan");
  await expect(name).toBeVisible();
  return name;
}

test("XC-INJ-002: an HTML or script Thing title is shown as text and never runs", async ({ page }) => {
  const hosted = guardHostedBackend(page);
  test.skip(!(await signInClear(page)), "VITE_KATALIST_DEMO_MODE is not enabled");
  const before = await page.evaluate(() => document.querySelectorAll("img[src='x'], script:not([src])").length);
  for (const title of ["<img src=x onerror=window.__xss=1>", "<script>window.__xss=1</script>"]) {
    const preview = await toss(page, title);
    await expect(preview).toContainText(title);
    await expect(preview.locator("img, script")).toHaveCount(0);
    await preview.getByRole("button", { name: "Dismiss receipt" }).click();
    await expect(preview).toHaveCount(0, { timeout: 8_000 });
    await clearOverlays(page, 500);
  }
  const after = await page.evaluate(() => ({
    xss: (window as unknown as { __xss?: unknown }).__xss,
    injected: document.querySelectorAll("img[src='x'], script:not([src])").length,
  }));
  expect(after.xss).toBeUndefined();
  expect(after.injected).toBe(before);
  expect(hosted).toEqual([]);
});

for (const width of [390, 1440]) {
  test(`XC-TEXT-006: a 300-character word stays inside the toss receipt and the Lists page at ${width} px`, async ({ page }) => {
    const hosted = guardHostedBackend(page);
    test.skip(!(await signInClear(page)), "VITE_KATALIST_DEMO_MODE is not enabled");
    const word = `W${"x".repeat(298)}Z`;
    // The toss receipt sits above the desktop Magic Box, so the toss runs at the default width.
    const preview = await toss(page, word);
    const box = await preview.boundingBox();
    const vw = page.viewportSize()?.width ?? 1280;
    expect(box && box.x + box.width <= vw + 1, `toss receipt overflows: ${JSON.stringify(box)}`).toBe(true);

    await page.setViewportSize({ width, height: 900 });
    const name = await openCreateList(page);
    await name.fill(word);
    await page.getByRole("button", { name: "Create List" }).click();
    await expect(page.getByRole("button", { name: "Create List" })).toHaveCount(0, { timeout: 10_000 });
    const sizes = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
    expect(sizes.scroll, "the Lists page scrolls sideways after a long List name").toBeLessThanOrEqual(sizes.inner + 1);
    expect(hosted).toEqual([]);
  });
}

test("XC-DBL-003: a double click on Create List makes exactly one List", async ({ page }) => {
  const hosted = guardHostedBackend(page);
  test.skip(!(await signInClear(page)), "VITE_KATALIST_DEMO_MODE is not enabled");
  const listName = `XC double ${Date.now()}`;
  const name = await openCreateList(page);
  await name.fill(listName);
  await page.getByRole("button", { name: "Create List" }).dblclick();
  await expect(page.getByRole("button", { name: "Create List" })).toHaveCount(0, { timeout: 10_000 });
  await page.getByLabel("Search Lists").fill(listName);
  await expect(page.locator('a[href^="/lists/"]:visible').filter({ hasText: listName })).toHaveCount(1, { timeout: 10_000 });
  expect(hosted).toEqual([]);
});
