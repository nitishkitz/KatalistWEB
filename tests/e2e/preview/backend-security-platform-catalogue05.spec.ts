import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { signInPreview } from "./demo-sign-in";

/**
 * Catalogue 05 (backend, security and platform): navigation guards, the root 404 and axe on the
 * signed-in demo surfaces. Run in demo preview against a dead Supabase URL so nothing reaches a real project:
 *   KATALIST_E2E_PORT=4184 VITE_KATALIST_DEMO_MODE=true KATALIST_E2E_SERVER_TIMEOUT_MS=300000
 *   VITE_SUPABASE_URL=http://127.0.0.1:9 VITE_SUPABASE_PUBLISHABLE_KEY=e2e-fixture-key VITE_SUPABASE_PROJECT_ID=e2e-fixture
 *   npx playwright test tests/e2e/preview/backend-security-platform-catalogue05.spec.ts --project=preview-desktop
 */

const PROTECTED = ["/", "/lists", "/buckets", "/nudges", "/team", "/me"];

async function seriousAxe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => {
      const node = v.nodes[0];
      const why = node?.any[0]?.message ?? node?.failureSummary ?? "";
      return `${v.id} (${v.impact}): ${v.help} -- ${v.nodes.length} node(s), e.g. ${node?.target.join(" ")}: ${why}`;
    });
}

test("NAV-003: an unknown path shows the root 404 with a Go home link to /", async ({ page }) => {
  await page.goto("/does-not-exist", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { level: 1, name: "404" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 2, name: "Page not found" })).toBeVisible();
  const home = page.getByRole("link", { name: "Go home" });
  await expect(home).toHaveAttribute("href", "/");
});

for (const path of PROTECTED) {
  test(`NAV-001: without a session ${path} redirects to /auth and replaces the history entry`, async ({ page }) => {
    await page.goto("/welcome", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await page.waitForURL((url) => url.pathname === "/auth", { timeout: 30_000 });
    await page.goBack({ waitUntil: "domcontentloaded" });
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 15_000 }).toBe("/welcome");
  });
}

test("A11Y-005: signed-in demo surfaces have no serious or critical axe violations", async ({ page }) => {
  test.setTimeout(240_000);
  expect(await signInPreview(page), "demo personas must be available in demo mode").toBe(true);
  const report: Record<string, string[]> = {};

  const scan = async (label: string, ready: () => Promise<void>) => {
    await ready();
    await page.waitForTimeout(500); // let entrance transitions settle so colour checks see final styles
    report[label] = await seriousAxe(page);
  };
  const visit = (path: string) => async () => {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await expect(page.locator("main, [role=main]").first()).toBeVisible({ timeout: 30_000 });
  };

  await scan("Court /", visit("/"));
  await scan("Lists /lists", visit("/lists"));
  await scan("List detail", async () => {
    await visit("/lists")();
    const first = page.locator('a[href^="/lists/"]:visible').first();
    await expect(first).toBeVisible({ timeout: 30_000 });
    await first.click();
    await page.waitForURL(/\/lists\/[^/]+/, { timeout: 30_000 });
  });
  await scan("Buckets /buckets", visit("/buckets"));
  await scan("Nudges /nudges", visit("/nudges"));
  await scan("Team /team", visit("/team"));
  await scan("Me /me", visit("/me"));

  const failing = Object.entries(report).filter(([, v]) => v.length > 0);
  expect(failing.map(([surface, v]) => `${surface}\n  ${v.join("\n  ")}`).join("\n"), "serious/critical axe violations by surface").toBe("");
});
