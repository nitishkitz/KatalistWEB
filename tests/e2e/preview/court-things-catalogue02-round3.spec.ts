import { expect, test, type Page } from "@playwright/test";
import { signInPreview } from "./demo-sign-in";
import { clearOverlays, guardHostedBackend } from "./xc-helpers";

/**
 * Catalogue 02 (Court and Things), browser rows closed in round 3:
 * DRAFT-007 (a reload drops the in-memory Magic Box draft) and SNOOZE-006
 * (Snooze is private: the owner still sees a Thing the assignee snoozed).
 *
 * Runs on Demo Personas (preview mode): data lives in the in-memory local
 * store (src/features/things/local-state.ts), which keeps a snooze map per
 * demo actor. Signing out and picking another persona is client-side, so the
 * store (and so A's snooze) survives the switch, as a shared backend would.
 * Run with VITE_KATALIST_DEMO_MODE=true and the Supabase URL pointed at an
 * unroutable address, so nothing can reach a real project.
 */

const DRAFT = "DRAFT-007 half-typed note that must not survive a reload";
// Fixture `now-more-2` (src/features/court/fixtures.ts): owned by Arjun Mehta, held by Priya Sharma.
const SHARED_TITLE = "Review the support handoff notes";

async function signIn(page: Page) {
  const signedIn = await signInPreview(page);
  expect(signedIn, "preview personas must be available (VITE_KATALIST_DEMO_MODE=true)").toBe(true);
  await clearOverlays(page, 5_000);
}

async function pickPersona(page: Page, name: RegExp) {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
  const tab = page.getByRole("button", { name: /^Demo$/i });
  if (await tab.isVisible()) await tab.click();
  await page.getByRole("button", { name }).click();
  await page.waitForURL((url) => url.pathname === "/", { timeout: 30_000 });
  await expect(page.locator('[aria-label="Magic Box"]:visible').first()).toBeVisible({ timeout: 30_000 });
  const brief = page.getByRole("dialog").filter({ hasText: "Morning Brief" });
  if (await brief.isVisible()) await page.keyboard.press("Escape");
  await clearOverlays(page, 5_000);
}

/** Signs out through Me (client-side navigation, so the preview store stays in memory). */
async function signOutInApp(page: Page) {
  await page.getByRole("link", { name: /^Me$/ }).first().click();
  await page.waitForURL((url) => url.pathname === "/me", { timeout: 30_000 });
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL((url) => url.pathname === "/auth", { timeout: 30_000 });
}

function magicBoxInput(page: Page) {
  return page.getByRole("textbox", { name: "Magic Box" }).and(page.locator(":visible"));
}

test.describe("Catalogue 02: round 3 browser rows", () => {
  test.describe.configure({ timeout: 150_000 });
  let hosted: string[] = [];
  test.beforeEach(({ page }) => {
    hosted = guardHostedBackend(page);
  });
  test.afterEach(() => {
    expect(hosted, "no request may reach a hosted Supabase project").toEqual([]);
  });

  test("DRAFT-007: a Magic Box draft survives navigating away and back, and is gone after a reload", async ({ page }) => {
    await signIn(page);
    const input = magicBoxInput(page);
    await input.click();
    await input.fill(DRAFT);
    await expect(input).toHaveValue(DRAFT);
    // Leave the composer (its backdrop covers the page while it is focused); the draft is saved on blur.
    await page.keyboard.press("Escape");
    await page.locator('[data-testid="magic-box-backdrop"][data-active="true"]').waitFor({ state: "detached", timeout: 5_000 }).catch(() => undefined);

    // Same session: the in-memory draft store keeps it across a route change.
    await page.getByRole("link", { name: /^Lists$/ }).first().click();
    await page.waitForURL((url) => url.pathname.startsWith("/lists"), { timeout: 30_000 });
    await page.getByRole("link", { name: /^Court$/ }).first().click();
    await page.waitForURL((url) => url.pathname === "/", { timeout: 30_000 });
    await clearOverlays(page, 5_000);
    await expect(magicBoxInput(page)).toHaveValue(DRAFT);

    // Hard reload: the store is in memory only (src/features/drafts/session-drafts.ts), so the draft is gone.
    await page.reload({ waitUntil: "domcontentloaded" });
    if (new URL(page.url()).pathname === "/auth") await pickPersona(page, /Priya Sharma/);
    await expect(page.locator('[aria-label="Magic Box"]:visible').first()).toBeVisible({ timeout: 30_000 });
    await clearOverlays(page, 5_000);
    await expect(magicBoxInput(page)).toHaveValue("");
    await expect(page.getByText(DRAFT)).toHaveCount(0);
  });

  test("SNOOZE-006: after the assignee snoozes a Thing, the owner still sees it in their Court", async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1024, "the owner's With Others panel is the desktop (lg and up) Court");
    await signIn(page);

    // A = Priya (the assignee) finds the Thing with Court search and snoozes it from its detail.
    await page.getByLabel("Search Court").fill(SHARED_TITLE);
    await page.getByRole("button", { name: `Open ${SHARED_TITLE}` }).first().click();
    const dialog = page.getByRole("dialog", { name: SHARED_TITLE });
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await dialog.getByRole("button", { name: /^Snooze/ }).click();
    await page.getByRole("menuitem", { name: "1 hour" }).click();
    await expect(page.getByText(/Snoozed/).first()).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    // The lane card is gone for the snoozer (the Catch Up capsule list is a separate surface).
    await expect(page.getByRole("button", { name: `Open ${SHARED_TITLE}` }), "hidden from the snoozer's own Court lanes").toHaveCount(0);

    // B = Arjun (the owner) signs in on the same preview store: the Thing is still in his Court.
    await signOutInApp(page);
    await pickPersona(page, /Arjun Mehta/);
    await page.getByLabel("Search Court").fill(SHARED_TITLE);
    await expect(
      page.getByRole("button", { name: new RegExp(SHARED_TITLE) }).first(),
      "the owner's Court (With Others) still lists the Thing the assignee snoozed",
    ).toBeVisible({ timeout: 15_000 });
  });
});
