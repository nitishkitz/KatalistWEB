import { test, expect } from "@playwright/test";
import { clearOverlays, guardHostedBackend, openSettled, signInClear } from "./xc-helpers";

/**
 * Catalogue 04 · web-e2e rows that run on a Demo Persona (preview session,
 * local state). Run with VITE_KATALIST_DEMO_MODE=true and the fixture
 * Supabase variables (VITE_SUPABASE_URL=http://127.0.0.1:9 …) so nothing can
 * reach a real project. The first test asserts that no request leaves for a
 * Supabase host.
 */

test.describe("Catalogue 04 · Coey, nudges and Team on a Demo Persona", () => {
  let hostedHits: string[] = [];
  test.beforeEach(async ({ page }) => {
    hostedHits = guardHostedBackend(page);
    const signedIn = await signInClear(page);
    expect(signedIn, "the Demo Persona sign-in must be available").toBe(true);
  });
  test.afterEach(() => {
    expect(hostedHits, "a request reached a hosted Supabase project").toEqual([]);
  });

  test("NUDGE-021: How nudges work does not promise the retired automatic-nudge rules (D19)", async ({ page }) => {
    await openSettled(page, "/nudges");
    await page.getByRole("button", { name: "How nudges work" }).click();
    const dialog = page.getByRole("dialog", { name: "How nudges work" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("You can nudge a Thing once a day.");
    await expect(dialog).not.toContainText("automatic nudge per Thing every 24 hours");
    await expect(dialog).not.toContainText("Reactivation nudges");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("FEED-020: the bell's All and Needs attention tabs move with the arrow keys", async ({ page }) => {
    await openSettled(page, "/");
    await clearOverlays(page, 1_000);
    await page.getByRole("button", { name: /^Notifications/ }).first().click();
    const all = page.getByRole("tab", { name: "All" }).first();
    const attention = page.getByRole("tab", { name: "Needs attention" }).first();
    await expect(all).toHaveAttribute("aria-selected", "true");
    await all.focus();
    await page.keyboard.press("ArrowRight");
    await expect(attention).toHaveAttribute("aria-selected", "true");
    await expect(attention).toBeFocused();
    await page.keyboard.press("Home");
    await expect(all).toHaveAttribute("aria-selected", "true");
  });

  test("HUB-051: the Team rail's New group and Contacts buttons are labelled and reachable by keyboard", async ({ page }) => {
    await openSettled(page, "/team");
    const newGroup = page.getByRole("button", { name: "New group" });
    const contacts = page.getByRole("button", { name: "Contacts", exact: true });
    await expect(newGroup).toBeVisible();
    await expect(contacts).toBeVisible();
    const reached = { newGroup: false, contacts: false };
    for (let i = 0; i < 60 && !(reached.newGroup && reached.contacts); i += 1) {
      await page.keyboard.press("Tab");
      if (await newGroup.evaluate((el) => el === document.activeElement)) reached.newGroup = true;
      if (await contacts.evaluate((el) => el === document.activeElement)) reached.contacts = true;
    }
    expect(reached).toEqual({ newGroup: true, contacts: true });
    await contacts.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
  });

  test("Demo Persona isolation: no request reaches a Supabase host during these flows", async ({ page }) => {
    const hits: string[] = [];
    page.on("request", (r) => { if (/supabase\.(co|in)|127\.0\.0\.1:9\//.test(r.url())) hits.push(r.url()); });
    await page.goto("/nudges", { waitUntil: "domcontentloaded" });
    await page.goto("/team", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(500);
    expect(hits.filter((u) => /supabase\.(co|in)/.test(u))).toEqual([]);
  });
});
