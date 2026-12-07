import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { signInPreview } from "./demo-sign-in";
import { clearOverlays, guardHostedBackend } from "./xc-helpers";

/**
 * Catalogue 02 (Court and Things), browser rows that need no real account:
 * COURT-051 (signed-in Court accessibility scan), DECK-002 and SNOOZE-001
 * (a real pointer drag on the desktop Court deck).
 *
 * Runs on a Demo Persona (preview mode): mutations go to the local store
 * (src/features/things/rpc.ts preview branches). Run with
 * VITE_KATALIST_DEMO_MODE=true and the Supabase URL pointed at an
 * unroutable address, so nothing can reach a real project.
 */

const LANES = ["now", "next", "later"] as const;

async function signIn(page: Page) {
  const signedIn = await signInPreview(page);
  expect(signedIn, "preview personas must be available (VITE_KATALIST_DEMO_MODE=true)").toBe(true);
  // The first-run tour shield intercepts every pointer event; it is not part of the Court under test.
  await clearOverlays(page, 5_000);
}

function laneSection(page: Page, lane: (typeof LANES)[number]) {
  return page.locator(`section[data-court-lane="${lane}"]`);
}

/** A lane whose top card I hold and have caught, so it offers "Mark Sorted". */
async function laneWithSortableTopCard(page: Page) {
  for (const lane of LANES) {
    const section = laneSection(page, lane);
    if ((await section.count()) === 0) continue;
    const sort = section.getByRole("button", { name: "Mark Sorted" });
    if (await sort.first().isVisible().catch(() => false)) return { lane, section };
  }
  throw new Error("No lane has a caught card on top; the demo fixture should seed one");
}

/** The title of the active card, read from its "Open <title>" button. */
async function activeCardTitle(section: Locator) {
  const open = section.locator("[data-feedback-lane] button[aria-label^='Open ']").first();
  const label = await open.getAttribute("aria-label");
  expect(label).toBeTruthy();
  return { open, title: label!.replace(/^Open /, "") };
}

async function dragHorizontally(page: Page, target: Locator, dx: number) {
  const box = await target.boundingBox();
  expect(box, "the active card must be on screen").toBeTruthy();
  const startX = box!.x + box!.width / 2;
  const y = box!.y + Math.min(40, box!.height / 2);
  await page.mouse.move(startX, y);
  await page.mouse.down();
  for (let step = 1; step <= 8; step += 1) {
    await page.mouse.move(startX + (dx * step) / 8, y + 1);
  }
  await page.mouse.up();
}

test.describe("Catalogue 02: Court", () => {
  // Sign-in plus the first-run overlays take most of the default 30 s on a busy machine.
  test.describe.configure({ timeout: 120_000 });
  let hosted: string[] = [];
  test.beforeEach(({ page }) => {
    hosted = guardHostedBackend(page);
  });
  test.afterEach(() => {
    expect(hosted, "no request may reach a hosted Supabase project").toEqual([]);
  });

  test("COURT-051: the signed-in Court has no automated accessibility violations", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await page.waitForTimeout(500);

    const results = await new AxeBuilder({ page }).analyze();
    const summary = results.violations.map(
      (v) => `${v.impact ?? "unknown"} ${v.id}: ${v.help} (${v.nodes.length} nodes)`,
    );
    expect(summary, "axe violations on the signed-in Court").toEqual([]);
  });

  test("COURT-051: on desktop each lane is labelled by its court-<lane>-title heading and has a live region", async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1024, "the lane stacks are the desktop (lg and up) Court");
    await signIn(page);

    for (const lane of LANES) {
      const section = laneSection(page, lane);
      await expect(section).toHaveAttribute("aria-labelledby", `court-${lane}-title`);
      await expect(page.locator(`#court-${lane}-title`)).toHaveText(lane.toUpperCase());
      await expect(section.locator('[aria-live="polite"]')).toHaveCount(1);
    }
  });

  test("DECK-002: a real right drag on a caught desktop card sorts it and toasts \"Nicely sorted.\"", async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1024, "the swipe deck is the desktop (lg and up) Court");
    await signIn(page);
    const { section } = await laneWithSortableTopCard(page);
    const { open, title } = await activeCardTitle(section);

    await dragHorizontally(page, open, 140);

    await expect(page.getByText("Nicely sorted.").first()).toBeVisible({ timeout: 10_000 });
    await expect(section.locator(".sr-only[aria-live='polite']")).toContainText(`${title} sorted in`);
    await expect(section.locator(`[data-feedback-lane] button[aria-label="Open ${title}"]`)).toHaveCount(0);
  });

  test("SNOOZE-001: a real left drag opens Snooze, and 1 hour snoozes the card with \"Snoozed for 1 hour.\"", async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1024, "the swipe deck is the desktop (lg and up) Court");
    await signIn(page);
    const { section } = await laneWithSortableTopCard(page);
    const { open, title } = await activeCardTitle(section);

    await dragHorizontally(page, open, -140);
    await expect(section.getByText("Snooze for…")).toBeVisible();
    await section.getByRole("button", { name: "1 hour" }).click();

    await expect(page.getByText("Snoozed for 1 hour.").first()).toBeVisible({ timeout: 10_000 });
    await expect(section.locator(`[data-feedback-lane] button[aria-label="Open ${title}"]`)).toHaveCount(0);
  });
});
