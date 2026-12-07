import { expect, test, type Page } from "@playwright/test";

/**
 * Catalogue 01 (auth and identity), browser cases that need no real account.
 * Run with VITE_KATALIST_DEMO_MODE=true and unreachable fixture Supabase credentials
 * (VITE_SUPABASE_URL=http://127.0.0.1:9 ...): demo personas live in localStorage, so nothing reaches a database.
 * GUARD-001, CONN-001, GUARD-006, GUARD-026, GUARD-032, BRDG-001, BRDG-013.
 * GUARD-032 and BRDG-* answer the Supabase auth/REST and Bridge API calls inside the browser with page.route,
 * so no request leaves the machine.
 */

// A cold dev server compiles each route on first hit; several 30 s waits do not fit the 30 s default.
test.describe.configure({ timeout: 240_000 });

async function pickPersona(page: Page, name: RegExp) {
  await expect(page.getByRole("heading", { name: "Pick a seat." })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name }).click();
}

async function signInAs(page: Page, name: RegExp) {
  await page.goto("/auth", { waitUntil: "domcontentloaded" });
  await pickPersona(page, name);
  await page.waitForURL((url) => url.pathname === "/", { timeout: 30_000 });
}

async function profileName(page: Page) {
  await page.goto("/me");
  const heading = page.locator("#profile-name");
  await expect(heading).toBeVisible({ timeout: 30_000 });
  return (await heading.textContent())?.trim() ?? "";
}

test("GUARD-001: a signed-out visit to an AppShell page (/lists) is replaced with /auth", async ({ page }) => {
  await page.goto("/lists", { waitUntil: "domcontentloaded" });
  // Often the first page a fresh dev server compiles, so allow for the cold build.
  await page.waitForURL((url) => url.pathname === "/auth", { timeout: 120_000 });
  await expect(page.getByRole("heading", { name: /Pick a seat\.|Unlock your space\./ })).toBeVisible();
});

test("CONN-001: signed out, /connect/<handle> goes to /auth?redirect=/connect/<handle> and returns there after sign-in", async ({ page }) => {
  await page.goto("/connect/ab2c3d4e5f", { waitUntil: "domcontentloaded" });
  await page.waitForURL((url) => url.pathname === "/auth", { timeout: 30_000 });
  expect(new URL(page.url()).searchParams.get("redirect")).toBe("/connect/ab2c3d4e5f");
  await pickPersona(page, /Priya Sharma/);
  await page.waitForURL((url) => url.pathname === "/connect/ab2c3d4e5f", { timeout: 30_000 });
});

test("GUARD-006: signing out in one tab sends the other open tab to /auth", async ({ context }) => {
  const a = await context.newPage();
  await signInAs(a, /Priya Sharma/);
  const b = await context.newPage();
  await b.goto("/lists");
  await expect(b).toHaveURL(/\/lists$/);
  await a.goto("/me");
  await a.getByRole("button", { name: "Sign out" }).click();
  await a.waitForURL((url) => url.pathname === "/auth", { timeout: 30_000 });
  await b.waitForURL((url) => url.pathname === "/auth", { timeout: 30_000 });
});

test("GUARD-026: after A signs out and B signs in on the same browser, B sees B's identity and none of A's", async ({ page }) => {
  await signInAs(page, /Priya Sharma/);
  expect(await profileName(page)).toContain("Priya Sharma");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL((url) => url.pathname === "/auth", { timeout: 30_000 });
  await pickPersona(page, /Arjun Mehta/);
  await page.waitForURL((url) => url.pathname === "/", { timeout: 30_000 });
  const name = await profileName(page);
  expect(name).toContain("Arjun Mehta");
  await expect(page.locator("main")).not.toContainText("Priya Sharma");
  await expect(page.locator("main")).not.toContainText("priya.sharma@katalist-demo.test");
});

// ---------------- GUARD-032: token refresh against routed Supabase auth ----------------

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || "http://127.0.0.1:9";
// supabase-js default: sb-<first label of the Supabase host>-auth-token
const AUTH_STORAGE_KEY = `sb-${new URL(SUPABASE_URL).hostname.split(".")[0]}-auth-token`;
const E2E_USER = {
  id: "00000000-0000-4000-8000-000000000032",
  aud: "authenticated",
  role: "authenticated",
  email: "guard032@example.test",
  phone: "919000000032",
  app_metadata: { provider: "phone" },
  user_metadata: { display_name: "Guard Tester" },
  created_at: "2026-12-01T00:00:00Z",
};

function fakeJwt(exp: number, sessionId: string) {
  const part = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
  return `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: E2E_USER.id, role: "authenticated", aud: "authenticated", exp, session_id: sessionId })}.c2ln`;
}

function sessionJson(accessToken: string, refreshToken: string, expiresAt: number) {
  return { access_token: accessToken, refresh_token: refreshToken, token_type: "bearer", expires_in: expiresAt - Math.floor(Date.now() / 1000), expires_at: expiresAt, user: E2E_USER };
}

/** Seeds an EXPIRED Supabase session once per tab and answers auth/REST calls locally. */
async function seedExpiredSession(page: Page, refresh: { status: number; body: object }) {
  const past = Math.floor(Date.now() / 1000) - 600;
  const stale = sessionJson(fakeJwt(past, "11111111-1111-4111-8111-111111111111"), "refresh-old", past);
  await page.addInitScript(({ key, value }) => {
    if (sessionStorage.getItem("e2e-guard032-seeded")) return;
    sessionStorage.setItem("e2e-guard032-seeded", "1");
    localStorage.setItem(key, value);
  }, { key: AUTH_STORAGE_KEY, value: JSON.stringify(stale) });
  const refreshCalls: string[] = [];
  await page.route(/\/auth\/v1\/token\?grant_type=refresh_token/, async (route) => {
    refreshCalls.push(route.request().postData() ?? "");
    await route.fulfill({ status: refresh.status, contentType: "application/json", body: JSON.stringify(refresh.body) });
  });
  await page.route(/\/auth\/v1\/user/, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(E2E_USER) }));
  await page.route(/\/rest\/v1\//, (route) => {
    const single = (route.request().headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const profile = { id: E2E_USER.id, display_name: "Guard Tester", email: E2E_USER.email, phone_e164: "+919000000032", active_context: "work" };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(single ? profile : []) });
  });
  return refreshCalls;
}

test("GUARD-032: an expired access token is refreshed automatically and the person stays on the page", async ({ page }) => {
  const future = Math.floor(Date.now() / 1000) + 3600;
  const fresh = sessionJson(fakeJwt(future, "11111111-1111-4111-8111-111111111111"), "refresh-new", future);
  const refreshCalls = await seedExpiredSession(page, { status: 200, body: fresh });
  await page.goto("/lists", { waitUntil: "domcontentloaded" });
  await expect.poll(() => refreshCalls.length, { timeout: 60_000 }).toBeGreaterThan(0);
  expect(refreshCalls[0]).toContain("refresh-old");
  await expect
    .poll(async () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "null")?.refresh_token ?? null, AUTH_STORAGE_KEY), { timeout: 30_000 })
    .toBe("refresh-new");
  await expect(page.getByRole("link", { name: "Lists" }).first()).toBeVisible({ timeout: 60_000 });
  expect(new URL(page.url()).pathname).toBe("/lists");
});

test("GUARD-032: when the refresh token was revoked, the session is cleared and AppShell sends the person to /auth", async ({ page }) => {
  const refreshCalls = await seedExpiredSession(page, {
    status: 400,
    body: { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token: Refresh Token Not Found" },
  });
  await page.goto("/lists", { waitUntil: "domcontentloaded" });
  await page.waitForURL((url) => url.pathname === "/auth", { timeout: 60_000 });
  expect(refreshCalls.length).toBeGreaterThan(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), AUTH_STORAGE_KEY)).toBeNull();
});

// ---------------- BRDG-001 / BRDG-013: Bridge page with the Bridge API answered in the browser ----------------

const BRIDGE_TOKEN = "e2eBridgeToken0123456789abcdefABCDEF0123";
const BRIDGE_THING = {
  id: "th-e2e",
  title: "Ship the clinic order",
  owner_name: "Riya Shah",
  owner_importance: "now",
  due_at: "2026-12-10T00:00:00Z",
  due_has_time: false,
  acknowledgement: "pending",
  work_status: "not_started",
};

async function routeBridge(page: Page) {
  const seen: { redeemBodies: string[]; authCalls: string[] } = { redeemBodies: [], authCalls: [] };
  await page.route("**/api/public/bridge/redeem", async (route) => {
    seen.redeemBodies.push(route.request().postData() ?? "");
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
  });
  await page.route("**/api/public/bridge/thing", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ thing: BRIDGE_THING }) }));
  page.on("request", (r) => {
    if (/\/auth\/v1\//.test(r.url())) seen.authCalls.push(r.url());
  });
  return seen;
}

const sessionKeys = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(Object.keys(localStorage).filter((k) => /^(sb-|katalist_demo_session|katalist_local_otp_session)/.test(k)).sort().map((k) => [k, localStorage.getItem(k)])),
  );

test("BRDG-001: a valid token redeems and shows the Thing's title, owner, Owner Importance, due date and status", async ({ page }) => {
  const seen = await routeBridge(page);
  await page.goto(`/bridge/${BRIDGE_TOKEN}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Ship the clinic order" })).toBeVisible({ timeout: 60_000 });
  expect(JSON.parse(seen.redeemBodies[0] ?? "{}")).toEqual({ token: BRIDGE_TOKEN });
  await expect(page.getByText("Riya Shah", { exact: true })).toBeVisible();
  await expect(page.getByText("NOW", { exact: true })).toBeVisible();
  await expect(page.getByText(new Date(BRIDGE_THING.due_at).toLocaleDateString("en-US"))).toBeVisible();
  await expect(page.getByText("not started", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Caught It" })).toBeVisible();
});

test("BRDG-013: signed out, the Bridge page works without a Katalist session and creates none", async ({ page }) => {
  const seen = await routeBridge(page);
  await page.goto(`/bridge/${BRIDGE_TOKEN}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Ship the clinic order" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("No List access. No other Things. No Personal Pace. No reassignment.")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(`/bridge/${BRIDGE_TOKEN}`);
  expect(seen.authCalls, "the Bridge page makes no Supabase auth call").toEqual([]);
  expect(await sessionKeys(page)).toEqual({});
});

test("BRDG-013: signed in, opening a Bridge link leaves the Katalist session unchanged", async ({ page }) => {
  await signInAs(page, /Priya Sharma/);
  const before = await sessionKeys(page);
  expect(Object.keys(before).length).toBeGreaterThan(0);
  await routeBridge(page);
  await page.goto(`/bridge/${BRIDGE_TOKEN}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Ship the clinic order" })).toBeVisible({ timeout: 60_000 });
  expect(new URL(page.url()).pathname).toBe(`/bridge/${BRIDGE_TOKEN}`);
  expect(await sessionKeys(page)).toEqual(before);
  expect(await profileName(page)).toContain("Priya Sharma");
});
