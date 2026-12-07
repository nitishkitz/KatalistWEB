import { expect, test, type Page } from "@playwright/test";
import { clearOverlays, guardHostedBackend, openSettled, signInClear } from "./xc-helpers";

test.describe.configure({ timeout: 240_000 });

/**
 * Catalogue 07 (docs/testing/catalogue/07-cross-cutting.md): reload, browser Back and Forward, and
 * the not-found page. Demo Persona only; the guard fails the test if any request reaches a hosted
 * Supabase project.
 */


const signedInChrome = (page: Page) => page.getByRole("navigation").getByRole("link", { name: "Court", exact: true }).first();

test("XC-NAV-001: reload keeps the same page and the signed-in session", async ({ page }) => {
  const hosted = guardHostedBackend(page);
  test.skip(!(await signInClear(page)), "VITE_KATALIST_DEMO_MODE is not enabled");
  for (const path of ["/lists", "/buckets", "/team", "/nudges", "/me"]) {
    await openSettled(page, path);
    await expect(signedInChrome(page)).toBeVisible({ timeout: 20_000 });
    await page.reload();
    await clearOverlays(page, 1_000);
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(signedInChrome(page), `${path} lost the session on reload`).toBeVisible({ timeout: 20_000 });
    await expect(page).not.toHaveURL(/\/(auth|welcome)/);
  }
  expect(hosted).toEqual([]);
});

test("XC-NAV-002: browser Back and Forward walk Court, Lists and Me in order", async ({ page }) => {
  const hosted = guardHostedBackend(page);
  test.skip(!(await signInClear(page)), "VITE_KATALIST_DEMO_MODE is not enabled");
  const nav = page.getByRole("navigation").first();
  await nav.getByRole("link", { name: "Lists", exact: true }).click();
  await expect(page).toHaveURL(/\/lists$/);
  await nav.getByRole("link", { name: "Me", exact: true }).first().click();
  await expect(page).toHaveURL(/\/me$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/lists$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/lists$/);
  await expect(signedInChrome(page)).toBeVisible();
  expect(hosted).toEqual([]);
});

test("XC-ERR-002: an unknown path shows Page not found with a Go home link", async ({ page }) => {
  const hosted = guardHostedBackend(page);
  test.skip(!(await signInClear(page)), "VITE_KATALIST_DEMO_MODE is not enabled");
  await openSettled(page, "/xc-no-such-page");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible({ timeout: 20_000 });
  const home = page.getByRole("link", { name: "Go home" }).or(page.getByRole("button", { name: "Go home" })).first();
  await expect(home).toBeVisible();
  await home.click();
  await expect(page).not.toHaveURL(/xc-no-such-page/);
  expect(hosted).toEqual([]);
});
