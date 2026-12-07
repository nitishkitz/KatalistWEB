import { expect, test, type Locator, type Page } from "@playwright/test";
import { signInPreview } from "./demo-sign-in";
import { clearOverlays, guardHostedBackend } from "./xc-helpers";

/**
 * Catalogue 03 (Lists, Buckets, Team, Calls): the single-user browser rows that had no web-e2e layer.
 * LIST-020, LIST-038, MEM-005, BUCKET-029, TEAM-003, TEAM-013, TEAM-015, CALL-013, CALL-014.
 *
 * Runs on a Demo Persona (preview mode): mutations go to the in-memory local store
 * (src/features/things/local-state.ts), which lives as long as the page is not reloaded, so every
 * step after sign-in navigates client-side (top-nav links), never with page.goto.
 *
 * Safety: the run points Supabase at an unroutable address; every test fails if any request
 * reaches *.supabase.co (guardHostedBackend). Requests to any other non-local host (for example
 * the Metered TURN credentials fetch in call-room.ts loadIceServers) and local API routes that
 * could reach an LLM or a push service are aborted before they leave the browser.
 *
 * Camera and microphone: playwright.config.ts has no fake-media launch flags, so the call rows
 * replace navigator.mediaDevices.getUserMedia with a test stub (a canvas video track plus a Web
 * Audio track, or a NotAllowedError). That exercises the call state machine and navigation; real
 * capture stays on the manual checklist.
 */

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "[::1]"]);
const RISKY_API = /\/api\/(assistant|coey|calls\/ring|push|things\/improve-description|things\/notify-mention|hub\/notify-message|nudges\/notify|link-preview)\b/;

type Guard = { hosted: string[]; external: string[]; riskyApi: string[] };

async function guardNetwork(page: Page): Promise<Guard> {
  const guard: Guard = { hosted: guardHostedBackend(page), external: [], riskyApi: [] };
  await page.route(
    (url) => !LOCAL_HOSTS.has(url.hostname),
    (route) => {
      guard.external.push(route.request().url());
      return route.abort();
    },
  );
  await page.route(RISKY_API, (route) => {
    guard.riskyApi.push(route.request().url());
    return route.abort();
  });
  return guard;
}

async function signIn(page: Page) {
  const signedIn = await signInPreview(page);
  expect(signedIn, "preview personas must be available (VITE_KATALIST_DEMO_MODE=true)").toBe(true);
  await clearOverlays(page, 5_000);
}

/** Picks a Demo Persona on an already-open /auth page (client-side, so the local store survives). */
async function enterPersona(page: Page, name: string) {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
  const tab = page.getByRole("button", { name: /^Demo$/i });
  if (await tab.isVisible()) await tab.click();
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL("/", { timeout: 30_000 });
  await clearOverlays(page, 5_000);
}

/** Fresh page straight to /auth, then the named persona. */
async function signInAs(page: Page, name: string) {
  await page.goto("/auth", { waitUntil: "domcontentloaded" });
  await enterPersona(page, name);
}

/** Client-side navigation through the visible primary nav. */
async function navTo(page: Page, label: "Court" | "Lists" | "Buckets" | "Team" | "Me") {
  const link = page.getByRole("link", { name: label, exact: true }).filter({ visible: true }).first();
  const back = page.getByRole("link", { name: "Back to List", exact: true }).filter({ visible: true }).first();
  await expect(link.or(back).first()).toBeVisible({ timeout: 15_000 });
  // List detail hides the top nav; its "Back to List" link returns to the index first.
  if (!(await link.isVisible())) await back.click();
  await link.click();
  await clearOverlays(page, 1_000);
}

function toast(page: Page, text: string | RegExp) {
  return page.locator("[data-sonner-toast]").filter({ hasText: text });
}

async function openListFromIndex(page: Page, name: string) {
  await expect(page.getByLabel("Search Lists")).toBeVisible({ timeout: 20_000 });
  await page.getByLabel("Search Lists").fill(name);
  await page.locator('a[href^="/lists/"]:visible').filter({ hasText: name }).first().click();
  await expect(page.getByRole("button", { name: /^Things$/i })).toBeVisible({ timeout: 20_000 });
}

/** Creates a List through the New List dialog and returns to the index. */
async function createList(page: Page, name: string, description: string) {
  await navTo(page, "Lists");
  await page.getByRole("button", { name: "New List" }).click();
  const dialog = page.locator("form").filter({ has: page.getByRole("heading", { name: "Create New List" }) });
  await dialog.getByPlaceholder("e.g. Q3 Marketing Plan").fill(`  ${name}  `);
  await dialog.getByPlaceholder("What is this list for?").fill(`  ${description}  `);
  await dialog.getByRole("button", { name: "Create List" }).click();
  await expect(dialog).toHaveCount(0, { timeout: 10_000 });
}

/** Replaces getUserMedia before any app code runs. mode "ok" returns a synthetic stream; "deny" rejects. */
async function stubMedia(page: Page, mode: "ok" | "deny") {
  await page.addInitScript((m) => {
    const w = window as unknown as { __gum: { calls: number; mode: string }; __audioResumes: number };
    w.__gum = { calls: 0, mode: m, stacks: [] } as never;
    w.__audioResumes = 0;
    const resume = AudioContext.prototype.resume;
    AudioContext.prototype.resume = function (this: AudioContext) {
      w.__audioResumes += 1;
      return resume.call(this);
    };
    const osc = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function (this: AudioContext) {
      w.__audioResumes += 1; // unlockAudio() always primes a silent oscillator, even when already running
      return osc.call(this);
    };
    // Record non-local fetches (the TURN credentials request) so a stalled join can be explained.
    const realFetch = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const local = /^(\/|https?:\/\/(localhost|127\.0\.0\.1)[:/])/.test(url);
      if (local) return realFetch(input, init);
      const log = (w.__gum as unknown as { stacks: string[] }).stacks;
      const host = new URL(url, location.href).host;
      log.push(`${(performance.now() / 1000).toFixed(2)}s fetch ${host}`);
      return realFetch(input, init).then(
        (r) => { log.push(`${(performance.now() / 1000).toFixed(2)}s fetch ${host} ${r.status}`); return r; },
        (e) => { log.push(`${(performance.now() / 1000).toFixed(2)}s fetch ${host} failed`); throw e; },
      );
    };
    if (!navigator.mediaDevices) return;
    navigator.mediaDevices.getUserMedia = async (constraints?: MediaStreamConstraints) => {
      w.__gum.calls += 1;
      (w.__gum as unknown as { stacks: string[] }).stacks.push(`${(performance.now() / 1000).toFixed(2)}s ${location.pathname}${location.search}`);
      if (w.__gum.mode === "deny") {
        // A real browser answers a permission prompt after a delay; an instant rejection would be batched away.
        await new Promise((resolve) => setTimeout(resolve, 300));
        throw new DOMException("Permission denied", "NotAllowedError");
      }
      const tracks: MediaStreamTrack[] = [];
      if (constraints?.video) {
        const canvas = document.createElement("canvas");
        canvas.width = 64;
        canvas.height = 48;
        canvas.getContext("2d")?.fillRect(0, 0, 64, 48);
        tracks.push(...canvas.captureStream(5).getVideoTracks());
      }
      const ctx = new AudioContext();
      const dest = ctx.createMediaStreamDestination();
      const tone = osc.call(ctx);
      tone.connect(dest);
      tone.start();
      tracks.push(...dest.stream.getAudioTracks());
      (w.__gum as unknown as { stacks: string[] }).stacks.push(`${(performance.now() / 1000).toFixed(2)}s resolved`);
      return new MediaStream(tracks);
    };
  }, mode);
}

const gumCalls = (page: Page) => page.evaluate(() => (window as unknown as { __gum: { calls: number } }).__gum.calls);
const gumLog = (page: Page) => page.evaluate(() => (window as unknown as { __gum: { stacks: string[] } }).__gum.stacks.join(" | "));

/** The List header's call button ("Call" / "Connecting…" / "Leave call"). */
const headerCallButton = (page: Page) => page.locator("button.list-workspace-call");

test.describe("Catalogue 03: Lists, Buckets, Team and Calls (Demo Persona)", () => {
  test.describe.configure({ timeout: 180_000 });
  let guard: Guard;
  test.beforeEach(async ({ page }) => {
    guard = await guardNetwork(page);
  });
  test.afterEach(() => {
    expect(guard.hosted, "no request may reach a hosted Supabase project").toEqual([]);
  });

  // ── LIST-020 ────────────────────────────────────────────────────────────────
  test("LIST-020: Create List trims the name, shows Creating…, toasts, closes and lists the new List in the active mode", async ({ page }) => {
    await signIn(page);
    await navTo(page, "Lists");
    const name = `E2E Launch Plan ${Date.now()}`;
    const description = "Everything for the spring launch";

    await page.getByRole("button", { name: "New List" }).click();
    const dialog = page.locator("form").filter({ has: page.getByRole("heading", { name: "Create New List" }) });
    await expect(dialog).toBeVisible();
    // p_context = active mode: the dialog says which mode the List is created in.
    await expect(dialog.getByText("Creating in Work mode")).toBeVisible();
    const submit = dialog.locator('button[type="submit"]');
    await expect(submit).toHaveText("Create List");
    await expect(submit, "an empty name cannot be submitted").toBeDisabled();
    await dialog.getByPlaceholder("e.g. Q3 Marketing Plan").fill(`   ${name}   `);
    await dialog.getByPlaceholder("What is this list for?").fill(`  ${description}  `);
    await expect(submit).toBeEnabled();

    // The pending label can be shorter than a frame on the local store, so record every label the button shows.
    await submit.evaluate((button) => {
      const seen: string[] = [];
      (window as unknown as { __createLabels: string[] }).__createLabels = seen;
      new MutationObserver(() => seen.push(button.textContent ?? "")).observe(button, { childList: true, characterData: true, subtree: true });
    });
    await submit.click();

    await expect(toast(page, "List created successfully.")).toBeVisible({ timeout: 10_000 });
    await expect(dialog, "the dialog closes after a successful create").toHaveCount(0);
    const labels = await page.evaluate(() => (window as unknown as { __createLabels?: string[] }).__createLabels ?? []);
    expect(labels, "the submit button shows Creating… while the create runs").toContain("Creating…");

    // Listed with the trimmed name and trimmed description, owned by the creator.
    await page.getByLabel("Search Lists").fill(name);
    const row = page.locator('a[href^="/lists/"]:visible').filter({ hasText: name });
    await expect(row).toHaveCount(1);
    await expect(row.first()).toHaveText(name);
    await expect(page.locator("tr:visible").filter({ hasText: name }).first()).toContainText(description);

    // Created in the active mode only: Home mode does not list it.
    await page.getByRole("group", { name: "Work and Home context" }).getByRole("button", { name: /Home/ }).click();
    await expect(page.getByLabel("Search Lists")).toBeVisible();
    await page.getByLabel("Search Lists").fill(name);
    await expect(page.locator('a[href^="/lists/"]:visible').filter({ hasText: name })).toHaveCount(0);
  });

  // ── LIST-038 ────────────────────────────────────────────────────────────────
  test("LIST-038: a List the user was never a member of shows Not found with Back to Lists, and no Retry", async ({ page }) => {
    // Sarah Kapoor is not a member of "Mobile App Launch" (l2) in the demo fixtures.
    await signInAs(page, "Sarah Kapoor");
    await page.goto("/lists/l2", { waitUntil: "domcontentloaded" });
    await clearOverlays(page, 1_000);
    await expect(page.getByText("Not found", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Mobile App Launch")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
    await page.getByRole("link", { name: "Back to Lists" }).click();
    await expect(page).toHaveURL(/\/lists\/?$/);
    await expect(page.getByLabel("Search Lists")).toBeVisible();
  });

  test("LIST-038: a deleted (no longer existing) List URL shows Not found with Back to Lists", async ({ page }) => {
    await signIn(page);
    await page.goto("/lists/list-deleted-e2e-0000", { waitUntil: "domcontentloaded" });
    await clearOverlays(page, 1_000);
    await expect(page.getByText("Not found", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Back to Lists" })).toBeVisible();
  });

  // ── MEM-005 ─────────────────────────────────────────────────────────────────
  test("MEM-005: the owner adds teammates as Collaborator and View only, toasts, and the added person then sees the List", async ({ page }) => {
    await signIn(page);
    const name = `E2E Members ${Date.now()}`;
    await createList(page, name, "Member add check");
    await openListFromIndex(page, name);

    await page.getByRole("button", { name: /^Members/i }).click();
    await page.getByRole("button", { name: "Invite people" }).click();
    const dialog = page.getByRole("dialog").filter({ hasText: `Invite to ${name}` });
    await expect(dialog).toBeVisible();

    // Collaborator is the default role.
    await expect(dialog.getByRole("button", { name: "Collaborator" })).toHaveAttribute("aria-pressed", "true");
    const nehaRow = dialog.locator("div.rounded-xl").filter({ hasText: "Neha Rao" }).filter({ has: page.getByRole("button", { name: "Add" }) }).first();
    await nehaRow.getByRole("button", { name: "Add" }).click();
    await expect(toast(page, "Added Neha Rao as Collaborator")).toBeVisible({ timeout: 10_000 });
    // The List and assignable-people caches refresh: the row now says In List.
    await expect(dialog.locator("div.rounded-xl").filter({ hasText: "Neha Rao" }).getByText("In List")).toBeVisible();

    await dialog.getByRole("button", { name: "View only" }).click();
    const mikeRow = dialog.locator("div.rounded-xl").filter({ hasText: "Mike Fernandes" }).filter({ has: page.getByRole("button", { name: "Add" }) }).first();
    await mikeRow.getByRole("button", { name: "Add" }).click();
    await expect(toast(page, "Added Mike Fernandes as View only")).toBeVisible({ timeout: 10_000 });
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(dialog).toBeHidden();

    // The Members table shows both with their roles.
    await expect(page.getByText("Neha Rao").filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText("Mike Fernandes").filter({ visible: true }).first()).toBeVisible();

    // The person now sees the List: sign out (client-side) and enter as Neha.
    await navTo(page, "Me");
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL(/\/auth/, { timeout: 20_000 });
    await enterPersona(page, "Neha Rao");
    await navTo(page, "Lists");
    await page.getByLabel("Search Lists").fill(name);
    await expect(page.locator('a[href^="/lists/"]:visible').filter({ hasText: name })).toHaveCount(1, { timeout: 10_000 });
  });

  // ── BUCKET-029 (desktop) ────────────────────────────────────────────────────
  test("BUCKET-029: dragging a desktop Court card over the Buckets nav item spring-loads the flyout and a drop files it", async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1024, "the draggable Court deck is the desktop (lg and up) Court");
    await signIn(page);
    const grip = page.locator('section[data-court-lane] span[draggable="true"]').filter({ visible: true }).first();
    await expect(grip, "the desktop Court shows at least one draggable card").toBeVisible({ timeout: 20_000 });
    const card = grip.locator("xpath=ancestor::button[1]");
    const title = ((await card.getAttribute("aria-label")) ?? "").replace(/^Open /, "");
    const bucketsNav = page.getByRole("link", { name: "Buckets", exact: true }).filter({ visible: true }).first();

    const from = await grip.boundingBox();
    const to = await bucketsNav.boundingBox();
    expect(from && to).toBeTruthy();
    await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
    await page.mouse.down();
    for (let step = 1; step <= 12; step += 1) {
      await page.mouse.move(
        from!.x + ((to!.x + to!.width / 2 - from!.x) * step) / 12,
        from!.y + ((to!.y + to!.height / 2 - from!.y) * step) / 12,
      );
    }
    await page.waitForTimeout(400); // the nav item opens the flyout after a 150 ms hover
    // The drag is live: the Court's own Buckets side panel (BUCKET-030) opens on dragstart.
    await expect(page.getByText("Your Buckets").first(), "the native drag started").toBeVisible();
    const flyoutHint = page.getByText("Drop card on a bucket to organize");
    const opened = await flyoutHint.isVisible();
    if (!opened) await page.mouse.up();
    expect(opened, "hovering the Buckets nav item with a dragged card opens the spring-loaded flyout").toBe(true);

    const flyout = page.locator("div.fixed").filter({ has: page.getByText("File into Bucket") });
    const target = flyout.locator("div.group").first();
    const bucketName = (await target.locator("span.block.truncate").first().textContent())?.trim() ?? "";
    const box = await target.boundingBox();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect(toast(page, `Filed "${title}" into 📁 ${bucketName}`)).toBeVisible({ timeout: 10_000 });
    await expect(flyoutHint).toHaveCount(0);
  });
});

// ── BUCKET-029 (phone width: the only layout whose nav has the spring-loaded item) ──────────────
test.describe("Catalogue 03: Buckets nav flyout at phone width", () => {
  test.describe.configure({ timeout: 180_000 });
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: false });
  let guard: Guard;
  test.beforeEach(async ({ page }) => {
    guard = await guardNetwork(page);
  });
  test.afterEach(() => {
    expect(guard.hosted, "no request may reach a hosted Supabase project").toEqual([]);
  });

  /** Dispatches a Katalist-card drag event (with a real DataTransfer) on an element. */
  async function dragEvent(target: Locator, type: "dragenter" | "dragover" | "dragleave" | "drop", payload: string | null, relatedToBody = false) {
    await target.evaluate(
      (el, args) => {
        const dt = new DataTransfer();
        if (args.payload !== null) dt.setData("application/katalist-thing", args.payload);
        else dt.setData("text/uri-list", "https://example.invalid/");
        const init: DragEventInit = { bubbles: true, cancelable: true, dataTransfer: dt };
        if (args.relatedToBody) init.relatedTarget = document.body;
        el.dispatchEvent(new DragEvent(args.type, init));
      },
      { type, payload, relatedToBody },
    );
  }

  test("BUCKET-029: the bottom-bar Buckets item spring-loads the flyout; a drop files the Thing, a malformed payload is ignored, leaving closes it", async ({ page }) => {
    await signIn(page);
    const bucketsTab = page.locator('nav a[href="/buckets"]').filter({ visible: true }).first();
    await expect(bucketsTab).toBeVisible({ timeout: 20_000 });
    const hint = page.getByText("Drop card on a bucket to organize");
    const flyout = page.locator("div.fixed").filter({ has: page.getByText("File into Bucket") });
    const card = JSON.stringify({ thingId: "t1", fromLane: "now", title: "E2E flyout card" });

    // A drag that is not a Katalist card does not open it.
    await dragEvent(bucketsTab, "dragenter", null);
    await page.waitForTimeout(400);
    await expect(hint).toHaveCount(0);

    // A Katalist card hovering the item opens it after the spring-load delay.
    await dragEvent(bucketsTab, "dragenter", card);
    await expect(hint).toBeVisible({ timeout: 5_000 });

    // Malformed payload: ignored, no toast.
    const first = flyout.locator("div.group").first();
    await dragEvent(first, "drop", "{not json");
    await page.waitForTimeout(300);
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Filed" })).toHaveCount(0);

    // Leaving the flyout entirely closes it.
    await dragEvent(bucketsTab, "dragenter", card);
    await expect(hint).toBeVisible({ timeout: 5_000 });
    await dragEvent(flyout.first(), "dragleave", card, true);
    await expect(hint).toHaveCount(0);

    // Dropping on a Bucket adds the Thing and toasts Filed "<title>" into 📁 <bucket>.
    await dragEvent(bucketsTab, "dragenter", card);
    await expect(hint).toBeVisible({ timeout: 5_000 });
    const target = flyout.locator("div.group").first();
    const bucketName = (await target.locator("span.block.truncate").first().textContent())?.trim() ?? "";
    expect(bucketName).not.toBe("");
    await dragEvent(target, "dragenter", card);
    await expect(target.getByText("Drop here")).toBeVisible();
    await dragEvent(target, "drop", card);
    await expect(toast(page, `Filed "E2E flyout card" into 📁 ${bucketName}`)).toBeVisible({ timeout: 10_000 });
    await expect(hint).toHaveCount(0);
  });
});

test.describe("Catalogue 03: Team (documented behaviour)", () => {
  test.describe.configure({ timeout: 180_000 });
  let guard: Guard;
  test.beforeEach(async ({ page }) => {
    guard = await guardNetwork(page);
  });
  test.afterEach(() => {
    expect(guard.hosted, "no request may reach a hosted Supabase project").toEqual([]);
  });

  // ── TEAM-003 ────────────────────────────────────────────────────────────────
  test("TEAM-003: Team shows a sortable table of teammates with an Online column", async ({ page }) => {
    await signIn(page);
    await navTo(page, "Team");
    const table = page.getByRole("table").filter({ visible: true }).first();
    await expect(table, "the documented Team data table (profiles-backed) is shown").toBeVisible({ timeout: 10_000 });
    const nameHeader = table.getByRole("columnheader", { name: /Name/ });
    await expect(nameHeader).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Online/ })).toBeVisible();
    await expect(table.getByRole("row").filter({ hasText: "Neha Rao" })).toHaveCount(1);
    await nameHeader.click();
    await expect(nameHeader).toHaveAttribute("aria-sort", /ascending|descending/);
  });

  // ── TEAM-013 ────────────────────────────────────────────────────────────────
  test("TEAM-013: clicking a List member's avatar opens that person's sheet", async ({ page }) => {
    await signIn(page);
    await navTo(page, "Lists");
    await openListFromIndex(page, "Android Release");
    await page.getByRole("button", { name: /^Members/i }).click();
    await expect(page.getByRole("heading", { name: "Members & Permissions" })).toBeVisible();
    // The avatar in Rahul's row of the Members table (not the header's "Filter by" avatar button).
    const avatar = page
      .locator('div[class*="grid-cols-[40px_minmax(0,1fr)]"]')
      .filter({ hasText: "Rahul Mehta" })
      .locator("span.rounded-full")
      .first();
    await expect(avatar).toBeVisible({ timeout: 10_000 });
    await avatar.click();
    const sheet = page.getByRole("dialog").filter({ hasText: "Rahul Mehta" });
    await expect(sheet, "a person sheet for Rahul Mehta opens").toBeVisible({ timeout: 5_000 });
  });

  test("TEAM-013: clicking an avatar on the Team screen opens that person's sheet, not the conversation", async ({ page }) => {
    await signIn(page);
    await navTo(page, "Team");
    const avatar = page.locator('img[alt="Rahul Mehta"]').filter({ visible: true }).first();
    await expect(avatar).toBeVisible({ timeout: 10_000 });
    const before = page.url();
    await avatar.click();
    const sheet = page.getByRole("dialog").filter({ hasText: "Rahul Mehta" });
    await expect(sheet, "a person sheet for Rahul Mehta opens").toBeVisible({ timeout: 5_000 });
    expect(page.url()).toBe(before);
  });

  // ── TEAM-015 ────────────────────────────────────────────────────────────────
  test("TEAM-015: asking one @person a question in the Magic Box sends it to them as a DM", async ({ page }) => {
    await signIn(page);
    const question = `can you share the venue shortlist ${Date.now()}?`;
    // The box is a textbox until a trigger opens its picker, then a combobox: select by label.
    const box = page.locator('[aria-label="Magic Box"]:visible').first();
    await expect(box).toBeVisible({ timeout: 20_000 });
    // The demo @-picker is empty (connections come from the live composer), so the mention is typed in full.
    await box.fill(`@Neha Rao ${question}`);
    await box.press("Enter");
    await page.waitForTimeout(1_000);

    await navTo(page, "Team");
    const dm = page.getByRole("button").filter({ hasText: "Neha Rao" }).filter({ hasText: question });
    await expect(dm.or(page.getByRole("link").filter({ hasText: "Neha Rao" }).filter({ hasText: question })).first(),
      "the Team sidebar shows a direct conversation with Neha Rao whose last message is the question").toBeVisible({ timeout: 10_000 });
    expect(guard.riskyApi, "the question is not routed to the assistant").toEqual([]);
  });
});

test.describe("Catalogue 03: Calls (Demo Persona, stubbed media)", () => {
  test.describe.configure({ timeout: 180_000 });
  let guard: Guard;
  test.beforeEach(async ({ page }) => {
    guard = await guardNetwork(page);
  });
  test.afterEach(() => {
    expect(guard.hosted, "no request may reach a hosted Supabase project").toEqual([]);
  });

  /**
   * Delivers an incoming ring the way a foreground push does (call-lobby.ts deliverLocalRing,
   * called from push-registration.ts onMessage). The Realtime call_rings path needs a live backend
   * and a second account. Vite serves the same module instance the app imported.
   */
  async function deliverRing(page: Page, ring: Record<string, unknown>) {
    return page.evaluate(async (payload) => {
      const lobby = (await import(/* @vite-ignore */ "/src/features/calls/call-lobby.ts")) as {
        deliverLocalRing: (p: unknown) => boolean;
      };
      return lobby.deliverLocalRing(payload);
    }, ring);
  }

  // ── CALL-013 ────────────────────────────────────────────────────────────────
  test("CALL-013: answering a List ring unlocks audio, sets the autojoin handoff, opens /lists/<id>?call=1 and joins without ringing back", async ({ page }) => {
    await stubMedia(page, "ok");
    await signIn(page);
    const delivered = await deliverRing(page, {
      listId: "l1",
      listName: "Android Release",
      fromDeviceId: "push",
      fromName: "Rahul Mehta",
      fromAvatarUrl: null,
      memberIds: [],
      callType: "video",
      kind: "list",
    });
    expect(delivered, "the app-wide ring listener is mounted for the signed-in user").toBe(true);

    const banner = page.getByRole("alert").filter({ hasText: "Rahul Mehta is calling you" });
    await expect(banner).toBeVisible({ timeout: 5_000 });
    await expect(banner).toContainText("Video Call");
    await expect(banner).toContainText("Android Release");

    const resumesBefore = await page.evaluate(() => (window as unknown as { __audioResumes: number }).__audioResumes);
    // Watch the one-shot sessionStorage handoff being written before navigation.
    await page.evaluate(() => {
      const w = window as unknown as { __handoff: string[] };
      w.__handoff = [];
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
        if (key.startsWith("katalist.autojoin.")) w.__handoff.push(`${key}=${value}`);
        return set.call(this, key, value);
      };
    });
    await banner.getByRole("button", { name: "Answer" }).click();

    await expect(page).toHaveURL(/\/lists\/l1\?/, { timeout: 15_000 });
    // Documented URL: /lists/<id>?call=1, the value the List page's ?call check reads.
    await expect.soft(page, "Answer opens /lists/<id>?call=1").toHaveURL(/\/lists\/l1\?call=1$/);
    const handoff = await page.evaluate(() => (window as unknown as { __handoff: string[] }).__handoff);
    expect(handoff).toContain("katalist.autojoin.l1=1");
    const resumesAfter = await page.evaluate(() => (window as unknown as { __audioResumes: number }).__audioResumes);
    expect(resumesAfter, "Answer unlocks audio inside the click").toBeGreaterThan(resumesBefore);
    await expect(banner).toHaveCount(0);

    // Joins: the header button flips to Leave call and the handoff is consumed.
    await expect
      .soft(headerCallButton(page), "the answered call joins (header shows Leave call)")
      .toContainText("Leave call", { timeout: 15_000 })
      .catch(() => undefined);
    expect(await gumCalls(page), `the join acquires the camera/mic: ${await gumLog(page)}`).toBeGreaterThanOrEqual(1);
    expect(await page.evaluate(() => sessionStorage.getItem("katalist.autojoin.l1")), "the one-shot handoff is consumed").toBeNull();
    // Answering never rings anyone back.
    expect(guard.riskyApi.filter((u) => u.includes("/api/calls/ring"))).toEqual([]);
  });

  test("CALL-013: answering a DM ring opens /team/<id>?call=1", async ({ page }) => {
    await stubMedia(page, "ok");
    await signIn(page);
    const delivered = await deliverRing(page, {
      listId: "dm-e2e-rahul",
      listName: "",
      fromDeviceId: "push",
      fromName: "Rahul Mehta",
      fromAvatarUrl: null,
      memberIds: [],
      callType: "audio",
      kind: "dm",
    });
    expect(delivered).toBe(true);
    const banner = page.getByRole("alert").filter({ hasText: "Rahul Mehta is calling you" });
    await expect(banner).toContainText("Audio Call");
    await banner.getByRole("button", { name: "Answer" }).click();
    await expect(page).toHaveURL(/\/team\/dm-e2e-rahul\?/, { timeout: 15_000 });
    // The Team route parses call=1 and then moves the conversation to its call tab (team.$conversationId.tsx).
    await expect.soft(page, "Answer opens /team/<id>?call=1 (or its consumed form ?tab=call)").toHaveURL(/\/team\/dm-e2e-rahul\?(call=1|tab=call)$/);
  });

  // ── CALL-014 ────────────────────────────────────────────────────────────────
  test("CALL-014: after answering into /lists/<id>?call=1, Leave call keeps the user out of the call", async ({ page }) => {
    await stubMedia(page, "ok");
    await signIn(page);
    // Arrive exactly as an answered ring or a push-notification click does.
    await page.goto("/lists/l1?call=1", { waitUntil: "domcontentloaded" });
    await clearOverlays(page, 1_000);
    const button = headerCallButton(page);
    await expect(button).toContainText("Leave call", { timeout: 20_000 });
    await page.waitForTimeout(1_000);
    // The dev server renders under React StrictMode (TanStack Start's default client entry), which runs the
    // autojoin effect twice on mount, so arrival can acquire the camera/mic twice. Leaving is measured from here.
    const joinedCalls = await gumCalls(page);

    // The call window is modal over the List; its own Leave call button is the one a user can reach.
    const callWindow = page.getByRole("dialog", { name: /call$/ });
    await expect(callWindow).toBeVisible();
    await callWindow.getByRole("button", { name: "Leave call" }).click();
    await page.waitForTimeout(3_000);
    await expect(button, "the user stays out of the call after leaving").toContainText("Call");
    await expect(button).not.toContainText("Leave call");
    expect(await gumCalls(page), `leaving does not trigger a new join (camera/mic re-acquired): ${await gumLog(page)}`).toBe(joinedCalls);
  });

  test("CALL-014: a failed join on /lists/<id>?call=1 is not retried in a loop", async ({ page }) => {
    await stubMedia(page, "deny");
    await signIn(page);
    await page.goto("/lists/l1?call=1", { waitUntil: "domcontentloaded" });
    await clearOverlays(page, 1_000);
    await expect(headerCallButton(page)).toBeVisible({ timeout: 20_000 });
    await expect(toast(page, "Camera and microphone permission is required to join the call.").first()).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(3_000);
    // At most two: StrictMode's double effect run on mount (see the test above); anything more is a retry loop.
    expect(await gumCalls(page), `a denied join is not retried in a loop: ${await gumLog(page)}`).toBeLessThanOrEqual(2);
    await expect(headerCallButton(page)).toContainText("Call");
  });
});
