import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { signInPreview } from "./demo-sign-in";
import { clearOverlays } from "./xc-helpers";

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

// ── Request-level API checks against the real TanStack Start handler (dev server) ───────────────────────────

/** Fails the test if any request reaches a hosted Supabase project. */
function guardHosted(page: Page): string[] {
  const hosted: string[] = [];
  page.on("request", (request) => {
    if (/\.supabase\.(co|in)\b/.test(request.url())) hosted.push(request.url());
  });
  return hosted;
}

const API_ROUTES_AND_UNREGISTERED: Array<[string, string]> = [
  ["/api/assistant/query", "GET"],
  ["/api/assistant/stream", "GET"],
  ["/api/assistant/action/preview", "PUT"],
  ["/api/auth/phone-login", "GET"],
  ["/api/auth/login-config", "POST"],
  ["/api/version", "DELETE"],
  ["/api/lists/add-member", "PATCH"],
  ["/api/people/directory", "POST"],
];

test("API-006: a method a route does not register returns 404 or 405 and never runs that route's handler", async ({ request }) => {
  // Sanity: the registered method reaches the handler (401 without a bearer token, or JSON from login-config/version).
  const registered = await request.post("/api/assistant/query", { data: { question: "x" }, failOnStatusCode: false });
  expect(registered.status(), "POST /api/assistant/query runs its handler").toBe(401);
  for (const [path, method] of API_ROUTES_AND_UNREGISTERED) {
    const res = await request.fetch(path, { method, data: method === "GET" || method === "DELETE" ? undefined : {}, failOnStatusCode: false });
    expect([404, 405], `${method} ${path} returned ${res.status()}`).toContain(res.status());
    const type = res.headers()["content-type"] ?? "";
    if (type.includes("application/json")) {
      const body = await res.text();
      expect(body, `${method} ${path} must not answer with the route's own JSON`).not.toMatch(/Authentication required|"mode"|"commit"|token_hash|staticCode/);
    }
  }
});

test("API-010: a cross-origin preflight or request to /api/* gets no Access-Control-Allow-Origin or -Credentials header", async ({ request }) => {
  // Note: under `vite dev` only, Vite's own cors middleware answers every OPTIONS with 204 and
  // Access-Control-Allow-Methods (no Allow-Origin, so it grants nothing); production (Nitro) has no such
  // middleware. The headers that would actually let another origin read a response are asserted absent.
  const origin = "https://evil.example";
  const granting = (headers: Record<string, string>) => Object.keys(headers).filter((h) => h === "access-control-allow-origin" || h === "access-control-allow-credentials" || h === "access-control-expose-headers");
  for (const path of ["/api/assistant/query", "/api/auth/phone-login", "/api/auth/login-config", "/api/version", "/api/people/directory", "/api/code-activity/connection"]) {
    const preflight = await request.fetch(path, {
      method: "OPTIONS",
      headers: { Origin: origin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization, content-type" },
      failOnStatusCode: false,
    });
    expect(granting(preflight.headers()), `OPTIONS ${path} (${preflight.status()})`).toEqual([]);
    const simple = await request.get(path, { headers: { Origin: origin }, failOnStatusCode: false });
    expect(granting(simple.headers()), `GET ${path}`).toEqual([]);
    const post = await request.post(path, { headers: { Origin: origin, authorization: "Bearer forged" }, data: {}, failOnStatusCode: false });
    expect(granting(post.headers()), `POST ${path}`).toEqual([]);
  }
});

// ── NAV-011 ──────────────────────────────────────────────────────────────────────────────────────────────────

test("NAV-011: /connect/<handle> shows the same neutral 'not active' text for an unknown handle and for a blocked user", async ({ page }) => {
  test.setTimeout(120_000);
  const hosted = guardHosted(page);
  // The server returns no row for an unknown handle and, by the SQL rule (tests/unit/backend/identity-lists.test.mjs NAV-011), for a blocked pair.
  const asked: string[] = [];
  await page.route("**/rest/v1/rpc/find_person_for_connect*", async (route) => {
    asked.push(String(route.request().postDataJSON()?.p_query ?? ""));
    await route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
  });
  expect(await signInPreview(page), "demo personas must be available in demo mode").toBe(true);
  const texts: string[] = [];
  for (const handle of ["zz-unknown-handle-7c41", "zz-blocked-person-7c41"]) {
    await page.goto(`/connect/${handle}`, { waitUntil: "domcontentloaded" });
    const card = page.locator("main section[aria-live=polite]");
    await expect(card).toContainText("This link isn’t active. Ask the person for a new one.", { timeout: 30_000 });
    await expect(card.getByRole("button")).toHaveCount(0);
    await expect(card.getByRole("alert")).toHaveCount(0);
    texts.push((await card.innerText()).trim());
  }
  expect(asked).toEqual(["zz-unknown-handle-7c41", "zz-blocked-person-7c41"]);
  expect(texts[0]).toBe(texts[1]);
  expect(hosted, "no request may reach a hosted Supabase project").toEqual([]);
});

// ── A11Y-020 / A11Y-021 (performance budget) ─────────────────────────────────────────────────────────────────

test("A11Y-020: warm SPA navigation between the nav routes has p75 at most 300 ms on desktop 1440x900", async ({ page }) => {
  test.setTimeout(240_000);
  const hosted = guardHosted(page);
  expect(await signInPreview(page), "demo personas must be available in demo mode").toBe(true);
  await clearOverlays(page, 5_000);
  const routes = ["/lists", "/buckets", "/team", "/me", "/"];
  const navigate = async (path: string) => {
    const started = Date.now();
    await page.locator(`nav a[href="${path}"]:visible`).first().click();
    await page.waitForURL((url) => url.pathname === path);
    await page.locator("main").first().waitFor({ state: "visible" });
    return Date.now() - started;
  };
  for (const path of routes) {
    await navigate(path); // prime each route once (module load and first data read)
    await clearOverlays(page, 300);
  }
  const samples: number[] = [];
  for (let cycle = 0; cycle < 4; cycle++) for (const path of routes) samples.push(await navigate(path));
  const sorted = [...samples].sort((a, b) => a - b);
  const p75 = sorted[Math.ceil(sorted.length * 0.75) - 1];
  test.info().annotations.push({ type: "A11Y-020 p75 ms", description: `${p75} (samples ${samples.join(", ")})` });
  expect(p75, `warm SPA navigation p75 (samples: ${samples.join(", ")})`).toBeLessThanOrEqual(300);
  expect(hosted).toEqual([]);
});

test("A11Y-021: first load of Court records LCP, CLS and long tasks over 50 ms (no threshold agreed yet)", async ({ page }) => {
  test.setTimeout(180_000);
  const hosted = guardHosted(page);
  expect(await signInPreview(page), "demo personas must be available in demo mode").toBe(true);
  await page.addInitScript(() => {
    const m = { lcpMs: null as number | null, cls: 0, longTasksOver50ms: 0 };
    (window as unknown as { __kt05Perf: typeof m }).__kt05Perf = m;
    new PerformanceObserver((list) => {
      const last = list.getEntries().at(-1);
      if (last) m.lcpMs = Math.round(last.startTime);
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as Array<PerformanceEntry & { value: number; hadRecentInput: boolean }>) if (!e.hadRecentInput) m.cls += e.value;
    }).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (e.duration > 50) m.longTasksOver50ms += 1;
    }).observe({ type: "longtask", buffered: true });
  });
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.locator("main, [role=main]").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(500);
  const metrics = await page.evaluate(() => (window as unknown as { __kt05Perf: { lcpMs: number | null; cls: number; longTasksOver50ms: number } }).__kt05Perf);
  test.info().annotations.push({ type: "A11Y-021 Court first load", description: JSON.stringify(metrics) });
  expect(typeof metrics.lcpMs, "LCP is recorded").toBe("number");
  expect(metrics.lcpMs as number).toBeGreaterThan(0);
  expect(Number.isFinite(metrics.cls), "CLS is recorded").toBe(true);
  expect(Number.isInteger(metrics.longTasksOver50ms), "long tasks over 50 ms are counted").toBe(true);
  expect(hosted).toEqual([]);
});
