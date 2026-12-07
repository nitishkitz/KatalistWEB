import { expect, test, type Locator, type Page } from "@playwright/test";
import { signInPreview } from "./demo-sign-in";
import { clearOverlays, guardHostedBackend } from "./xc-helpers";

test.describe.configure({ timeout: 240_000 });

/**
 * Catalogue 07 (docs/testing/catalogue/07-cross-cutting.md), round 2:
 *  - XC-TEXT-006: a 300-character word with no spaces in a Thing title, a comment and a List chat
 *    message wraps inside the Court card and the Thing detail at 390 px and 1440 px.
 *  - XC-PERF-008: web first load of Court shows the first card within 5 s on the dev server.
 *  - XC-DLG-005: every dialog reachable in demo mode fits a 320 px wide window.
 *
 * Demo Persona only. All data lives in the in-memory demo store (src/features/things/local-state.ts),
 * so every step after sign-in navigates client-side. The only seed is one localStorage key the app
 * itself reads (the legacy onboarding record, see src/features/tour/tour-state.ts
 * migrateLegacyOnboarding) so the first-run product tour does not cover the screens under test.
 * The guard fails each test if any request reaches a hosted Supabase project.
 *
 * Dialogs from the XC-DLG-001 list that demo mode cannot open (not tested here):
 *  - DesignFormDialog, FolderNameDialog, DeleteFolderDialog, CreateFromChangeDialog, ManageDialog,
 *    CompleteRunDialog, RetestDialog, ImportReview, CredentialFormPanel, ResourceEditor: the Designs,
 *    Code Activity and QA List tabs are switched off (LIST_SECONDARY_SECTIONS_ENABLED = false in
 *    src/features/lists/secondary-section-gate.ts), and Designs also shows "not available in preview".
 *  - TourOverlay: the tour only runs at 1024 px and wider (DESKTOP_MIN_WIDTH, tour-steps.ts).
 *  - The navigator (dialog) form of InlineThingDetailWorkspace: no screen passes it items; at 320 px
 *    the mobile Court shows the inline (non-dialog) form.
 *  - The desktop CatchUpOverlay inside CourtDesktop: rendered only at 1024 px and wider; the compact
 *    Court's CatchUpOverlay (Morning Brief) is covered below.
 */

const ONBOARDING_DONE_KEY = "katalist_onboarding_state:demo-priya";

async function signIn(page: Page) {
  await page.addInitScript((key) => {
    window.localStorage.setItem(key, JSON.stringify({ completed: true }));
  }, ONBOARDING_DONE_KEY);
  const signedIn = await signInPreview(page);
  expect(signedIn, "preview personas must be available (VITE_KATALIST_DEMO_MODE=true)").toBe(true);
  await clearOverlays(page, 3_000);
}

/** Client-side navigation through the visible primary nav (keeps the in-memory demo store). */
async function navTo(page: Page, label: "Court" | "Lists" | "Buckets" | "Team" | "Me") {
  const link = page.getByRole("link", { name: label, exact: true }).filter({ visible: true }).first();
  const back = page.getByRole("link", { name: "Back to List", exact: true }).filter({ visible: true }).first();
  await expect(link.or(back).first()).toBeVisible({ timeout: 15_000 });
  if (!(await link.isVisible())) await back.click();
  await link.click();
  await clearOverlays(page, 1_000);
}

const isDesktop = (page: Page) => (page.viewportSize()?.width ?? 0) >= 1024;

/* ------------------------------------------------------------------------------------------------
 * XC-TEXT-006
 * ---------------------------------------------------------------------------------------------- */

const longWord = (first: string) => `${first}${"x".repeat(298)}Z`;

type Extent = { found: number; left: number; right: number; boxLeft: number; boxRight: number; vw: number; scrollWidth: number };

/**
 * Where the text actually paints: a Range over each text node that contains `needle` inside
 * `text`, so overflowing (even clipped) glyphs count. Compared with `box` (the card or detail
 * panel the text belongs in) and with the window.
 */
async function textExtent(text: Locator, box: Locator, needle: string): Promise<Extent> {
  const boxRect = await box.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right };
  });
  const t = await text.evaluate((root, n) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let left = Infinity;
    let right = -Infinity;
    let found = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.includes(n)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      if (r.width === 0) continue;
      found += 1;
      left = Math.min(left, r.left);
      right = Math.max(right, r.right);
    }
    return { found, left, right, vw: window.innerWidth, scrollWidth: document.documentElement.scrollWidth };
  }, needle);
  return { ...t, boxLeft: boxRect.left, boxRight: boxRect.right };
}

function expectWrapped(e: Extent, label: string) {
  const at = JSON.stringify(e);
  expect(e.found, `${label}: the long word is not rendered`).toBeGreaterThan(0);
  expect(e.left, `${label}: text starts outside its container ${at}`).toBeGreaterThanOrEqual(e.boxLeft - 1);
  expect(e.right, `${label}: text runs past the right edge of its container ${at}`).toBeLessThanOrEqual(e.boxRight + 1);
  expect(e.left, `${label}: text starts left of the window ${at}`).toBeGreaterThanOrEqual(-1);
  expect(e.right, `${label}: text runs past the right edge of the window ${at}`).toBeLessThanOrEqual(e.vw + 1);
  expect(e.scrollWidth, `${label}: the page scrolls sideways ${at}`).toBeLessThanOrEqual(e.vw + 1);
}

async function tossThing(page: Page, title: string) {
  const input = page.getByRole("textbox", { name: "Magic Box" }).and(page.locator(":visible"));
  await expect(input).toBeVisible({ timeout: 15_000 });
  await input.fill(title);
  await page.getByRole("button", { name: "Toss Thing" }).and(page.locator(":visible")).click();
  await expect(input).toHaveValue("", { timeout: 10_000 });
}

/** Filters Court down to `query` and returns the visible Court card whose title starts with it. */
async function courtCard(page: Page, title: string) {
  const search = page.getByPlaceholder(isDesktop(page) ? "Search Court" : "Search things").and(page.locator(":visible"));
  await search.fill(title.slice(0, 24));
  const card = isDesktop(page)
    ? page.locator(`section[data-court-lane] button[aria-label="Open ${title}"]`)
    : page.locator("button[data-thing-id]:visible").filter({ hasText: title.slice(0, 40) });
  await expect(card.first()).toBeVisible({ timeout: 10_000 });
  await card.first().scrollIntoViewIfNeeded();
  return card.first();
}

/** Opens a Court card and returns [the detail container, the detail title heading]. */
async function openDetail(page: Page, card: Locator, title: string): Promise<[Locator, Locator]> {
  await card.click();
  const detail = isDesktop(page)
    ? page.getByRole("dialog", { name: title })
    : page.locator('section[aria-label="Inline Thing details"]');
  await expect(detail).toBeVisible({ timeout: 10_000 });
  const heading = detail.locator("h1").filter({ hasText: title.slice(0, 40) });
  await expect(heading).toBeVisible();
  return [detail, heading];
}

for (const width of [390, 1440]) {
  test.describe(`XC-TEXT-006 at ${width} px`, () => {
    let hosted: string[] = [];
    test.beforeEach(async ({ page }) => {
      hosted = guardHostedBackend(page);
      await page.setViewportSize({ width, height: 900 });
      await signIn(page);
    });
    test.afterEach(() => {
      expect(hosted, "a request reached a hosted Supabase project").toEqual([]);
    });

    test(`XC-TEXT-006: a 300-character Thing title wraps inside its Court card at ${width} px`, async ({ page }) => {
      const word = longWord("T");
      await tossThing(page, word);
      const card = await courtCard(page, word);
      expectWrapped(await textExtent(card, card, word.slice(0, 40)), "Court card");
    });

    test(`XC-TEXT-006: a 300-character Thing title wraps inside the Thing detail at ${width} px`, async ({ page }) => {
      const word = longWord("D");
      await tossThing(page, word);
      const card = await courtCard(page, word);
      const [detail, heading] = await openDetail(page, card, word);
      expectWrapped(await textExtent(heading, detail, word.slice(0, 40)), "Thing detail title");
    });

    test(`XC-TEXT-006: a 300-character comment wraps inside the Thing detail at ${width} px`, async ({ page }) => {
      const title = "Approve the final release checklist"; // seeded, assigned to the persona
      const card = await courtCard(page, title);
      const [detail] = await openDetail(page, card, title);
      const word = longWord("C");
      const composer = detail.getByPlaceholder(/Write a comment|Reply to this Thing/).filter({ visible: true }).first();
      await composer.fill(word);
      await composer.press("Enter");
      const bubble = detail.locator("p").filter({ hasText: word.slice(0, 40) }).filter({ visible: true }).last();
      await expect(bubble).toBeVisible({ timeout: 10_000 });
      await bubble.scrollIntoViewIfNeeded();
      expectWrapped(await textExtent(bubble, detail, word.slice(0, 40)), "Thing comment");
    });

    test(`XC-TEXT-006: a 300-character List chat message wraps inside the chat at ${width} px`, async ({ page }) => {
      await navTo(page, "Lists");
      await page.locator('a[href^="/lists/"]:visible').first().click();
      await page.getByRole("button", { name: /^Chat$/ }).click();
      const word = longWord("M");
      await page.getByRole("combobox", { name: "Message" }).fill(word);
      await page.getByRole("button", { name: "Send message" }).click();
      const bubble = page.locator("p").filter({ hasText: word.slice(0, 40) }).filter({ visible: true }).last();
      await expect(bubble).toBeVisible({ timeout: 10_000 });
      // The chat lives in the List page itself, so its container is the window.
      expectWrapped(await textExtent(bubble, page.locator("main").first(), word.slice(0, 40)), "List chat message");
    });

    if (width === 1440) {
      test("XC-TEXT-006: the desktop toss receipt keeps a 300-character title and its Show in Court and Open actions inside the window", async ({ page }) => {
        // xc-content.spec.ts measures the receipt's outer container only; this checks what is painted.
        const word = longWord("R");
        await tossThing(page, word);
        const receipt = page.locator(".toss-receipt-card:visible");
        await expect(receipt).toBeVisible({ timeout: 10_000 });
        const box = await receipt.boundingBox();
        const vw = page.viewportSize()!.width;
        expect(box && box.x >= -1 && box.x + box.width <= vw + 1, `toss receipt card leaves the window: ${JSON.stringify(box)}`).toBe(true);
        for (const name of ["Show in Court", "Open"]) {
          await expect(receipt.getByRole("button", { name, exact: true }), `${name} is outside the window`).toBeInViewport({ ratio: 1 });
        }
      });
    }
  });
}

/* ------------------------------------------------------------------------------------------------
 * XC-PERF-008
 * ---------------------------------------------------------------------------------------------- */

test("XC-PERF-008: web first load of Court in demo mode shows the first card within 5 s (measured after one warm-up load)", async ({ page, browser }) => {
  const hosted = guardHostedBackend(page);
  // Warm-up: sign in and load Court once, so the Vite dev server's on-demand cold compile of the
  // Court route is not counted. The measured load then runs in a fresh browser context (empty
  // browser cache) that carries only the saved demo session.
  await signIn(page);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const anyCard = 'section[data-court-lane] button[aria-label^="Open "], button[data-thing-id]';
  await expect(page.locator(anyCard).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });

  const context = await browser.newContext({
    storageState: await page.context().storageState(),
    viewport: page.viewportSize() ?? undefined,
    baseURL: test.info().project.use.baseURL,
  });
  try {
    const measured = await context.newPage();
    const measuredHosted = guardHostedBackend(measured);
    await measured.goto("/", { waitUntil: "commit" });
    // performance.now() counts from this document's navigation start.
    const firstCardAt = await measured.waitForFunction(
      (selector) => {
        for (const el of document.querySelectorAll<HTMLElement>(selector)) {
          const r = el.getBoundingClientRect();
          const visible = r.width > 0 && r.height > 0 && r.top < window.innerHeight && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
          if (visible) return performance.now();
        }
        return false;
      },
      anyCard,
      { polling: "raf", timeout: 30_000 },
    );
    const ms = Math.round((await firstCardAt.jsonValue()) as number);
    test.info().annotations.push({ type: "first Court card (ms from navigation start)", description: String(ms) });
    console.log(`XC-PERF-008: first Court card visible ${ms} ms after navigation start (warm dev server, cold browser cache)`);
    expect(ms, `the first Court card took ${ms} ms to appear`).toBeLessThan(5_000);
    expect(measuredHosted).toEqual([]);
  } finally {
    await context.close();
  }
  expect(hosted).toEqual([]);
});

/* ------------------------------------------------------------------------------------------------
 * XC-DLG-005
 * ---------------------------------------------------------------------------------------------- */

type Fit = { box: number[]; vw: number; vh: number; offenders: string[]; hiddenButtons: string[] };

/** Waits for the dialog's opening animation (finite animations only; spinners never finish). */
async function settle(page: Page) {
  await page.waitForTimeout(150);
  await page.evaluate(() =>
    Promise.race([
      new Promise((resolve) => setTimeout(resolve, 3_000)),
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
          .map((a) => a.finished.catch(() => undefined)),
      ),
    ]),
  );
}

/**
 * The dialog box must sit inside the window; no descendant may stick out sideways unless an
 * ancestor inside the dialog clips or scrolls it; and every visible button, once scrolled into view
 * (the dialog's own scroll), must lie fully inside the window.
 */
async function measureDialog(dialog: Locator): Promise<Fit> {
  return dialog.evaluate((root) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const r = root.getBoundingClientRect();
    const label = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}.${String(el.className).slice(0, 50)}`;
    const clippedInside = (el: Element) => {
      for (let a = el.parentElement; a && a !== root.parentElement; a = a.parentElement) {
        if (getComputedStyle(a).overflowX === "visible") continue;
        const b = a.getBoundingClientRect();
        if (b.left >= -1 && b.right <= vw + 1) return true;
      }
      return false;
    };
    const offenders: string[] = [];
    for (const el of root.querySelectorAll("*")) {
      const b = el.getBoundingClientRect();
      if (b.width < 2 || b.height < 2) continue;
      if (b.left >= -1 && b.right <= vw + 1) continue;
      if (!clippedInside(el)) offenders.push(`${label(el)} [${Math.round(b.left)}..${Math.round(b.right)}]`);
    }
    const hiddenButtons: string[] = [];
    for (const btn of root.querySelectorAll("button")) {
      if (btn.getClientRects().length === 0 || getComputedStyle(btn).visibility === "hidden") continue;
      btn.scrollIntoView({ block: "nearest", inline: "nearest" });
      const b = btn.getBoundingClientRect();
      if (b.width < 2 || b.height < 2) continue;
      if (b.left < -1 || b.right > vw + 1 || b.top < -1 || b.bottom > vh + 1) {
        const name = (btn.getAttribute("aria-label") || btn.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40);
        hiddenButtons.push(`"${name}" [${[b.left, b.top, b.right, b.bottom].map(Math.round).join(",")}]`);
      }
    }
    return { box: [r.left, r.top, r.right, r.bottom].map(Math.round), vw, vh, offenders: offenders.slice(0, 8), hiddenButtons };
  });
}

async function expectFits(page: Page, dialog: Locator, name: string) {
  await expect(dialog, `${name} did not open`).toBeVisible({ timeout: 10_000 });
  await settle(page);
  const fit = await measureDialog(dialog);
  const [left, top, right, bottom] = fit.box;
  const problems: string[] = [];
  if (left < -1 || right > fit.vw + 1) problems.push(`box ${left}..${right} is wider than the ${fit.vw} px window`);
  if (top < -1 || bottom > fit.vh + 1) problems.push(`box ${top}..${bottom} runs past the ${fit.vh} px window height`);
  if (fit.offenders.length) problems.push(`content sticks out sideways: ${fit.offenders.join("; ")}`);
  if (fit.hiddenButtons.length) problems.push(`buttons cannot be brought into view: ${fit.hiddenButtons.join("; ")}`);
  expect(problems, `${name} at ${fit.vw}x${fit.vh}:\n${problems.join("\n")}`).toEqual([]);
}

const topDialog = (page: Page) => page.locator('[role="dialog"]:visible').last();

async function openFirstList(page: Page) {
  await navTo(page, "Lists");
  await page.locator('a[href^="/lists/"]:visible').first().click();
  await expect(page.getByRole("button", { name: /^Things$/ })).toBeVisible({ timeout: 20_000 });
}

/** Notifications: the bell is only in the page header below 768 px, which the List "Not found" page shows. */
async function openNotificationPopover(page: Page) {
  await page.goto("/lists/xc-dlg-no-such-list", { waitUntil: "domcontentloaded" });
  await clearOverlays(page, 1_000);
  await page.getByRole("button", { name: /^Notifications/ }).filter({ visible: true }).first().click();
  const popover = page.locator("[data-radix-popper-content-wrapper] [role='dialog']");
  await expect(popover).toBeVisible({ timeout: 10_000 });
  return popover;
}

/** Fires the same window event the "New Thing assigned to you" toast action fires. */
async function openAssigned(page: Page, thingId: string) {
  await page.evaluate((id) => {
    window.dispatchEvent(new CustomEvent("katalist:open-assigned-thing", { detail: { thingId: id } }));
  }, thingId);
}

const DIALOGS: ReadonlyArray<{ name: string; open: (page: Page) => Promise<Locator> }> = [
  {
    name: "AddToBucketDialog (Buckets, Add reference)",
    open: async (page) => {
      await navTo(page, "Buckets");
      await page.getByRole("button", { name: "Add reference" }).first().click();
      return topDialog(page);
    },
  },
  {
    name: "StartCallDialog (List, Call)",
    open: async (page) => {
      await openFirstList(page);
      await page.getByRole("button", { name: "Call", exact: true }).click();
      return topDialog(page);
    },
  },
  {
    name: "ScheduleMeetingDialog (List chat, Schedule)",
    open: async (page) => {
      await openFirstList(page);
      await page.getByRole("button", { name: /^Chat$/ }).click();
      await page.getByRole("button", { name: "Schedule", exact: true }).click();
      return topDialog(page);
    },
  },
  {
    name: "ListInviteDialog (List members, Invite people)",
    open: async (page) => {
      await openFirstList(page);
      await page.getByRole("button", { name: /^Members/ }).click();
      await page.getByRole("button", { name: "Invite people" }).click();
      return topDialog(page);
    },
  },
  {
    name: "NewGroupDialog (Team, New group)",
    open: async (page) => {
      await navTo(page, "Team");
      await page.getByRole("button", { name: "New group" }).click();
      return topDialog(page);
    },
  },
  {
    name: "ContactsDialog (Team, Contacts)",
    open: async (page) => {
      await navTo(page, "Team");
      await page.getByRole("button", { name: "Contacts", exact: true }).click();
      return topDialog(page);
    },
  },
  {
    name: "SolvedThingsDialog (Me, Profile, Solved history)",
    open: async (page) => {
      await navTo(page, "Me");
      const profile = page.getByRole("button", { name: "Profile", exact: true });
      if (await profile.isVisible()) await profile.click();
      await page.getByRole("button", { name: "Solved history" }).click();
      return topDialog(page);
    },
  },
  {
    name: "Thing detail modal (CourtDetailModal, from a Solved history row)",
    open: async (page) => {
      await navTo(page, "Me");
      const profile = page.getByRole("button", { name: "Profile", exact: true });
      if (await profile.isVisible()) await profile.click();
      await page.getByRole("button", { name: "Solved history" }).click();
      await page.locator("[data-solved-row]").first().click();
      await expect(page.locator("[data-solved-row]")).toHaveCount(0);
      return topDialog(page);
    },
  },
  {
    name: "CatchUpOverlay (compact Court, Morning Brief Review)",
    open: async (page) => {
      await page.getByRole("button", { name: /^Review/ }).filter({ visible: true }).first().click();
      return page.getByRole("dialog", { name: "Morning Brief" });
    },
  },
  {
    name: "AssignedThingAlerts (Open Thing on an assignment alert)",
    open: async (page) => {
      const id = await page.locator("button[data-thing-id]").first().getAttribute("data-thing-id");
      expect(id, "the compact Court shows a seeded Thing").toBeTruthy();
      await openAssigned(page, id!);
      return topDialog(page);
    },
  },
  {
    name: "AssignedThingAlerts (assigned Thing no longer available)",
    open: async (page) => {
      await openAssigned(page, "00000000-0000-4000-8000-000000000000");
      const dialog = topDialog(page);
      await expect(dialog).toContainText("no longer available", { timeout: 10_000 });
      return dialog;
    },
  },
  {
    name: "NotificationPanel (bell popover)",
    open: openNotificationPopover,
  },
  {
    name: "NotificationPanel (All notifications)",
    open: async (page) => {
      const popover = await openNotificationPopover(page);
      // Keyboard activation: at 320 px this button can sit below the window (see the popover row).
      await popover.getByRole("button", { name: /View all notifications/ }).focus();
      await page.keyboard.press("Enter");
      return page.getByRole("dialog", { name: "All notifications" });
    },
  },
  {
    name: "NotificationPanel (Thing details from a notification)",
    open: async (page) => {
      const popover = await openNotificationPopover(page);
      await popover.getByRole("button", { name: "View Thing" }).first().focus();
      await page.keyboard.press("Enter");
      return topDialog(page);
    },
  },
];

test.describe("XC-DLG-005 at 320 px", () => {
  let hosted: string[] = [];
  test.beforeEach(async ({ page }) => {
    hosted = guardHostedBackend(page);
    await page.setViewportSize({ width: 320, height: 640 });
    await signIn(page);
  });
  test.afterEach(() => {
    expect(hosted, "a request reached a hosted Supabase project").toEqual([]);
  });

  for (const d of DIALOGS) {
    test(`XC-DLG-005: ${d.name} fits a 320 px window with its buttons reachable`, async ({ page }) => {
      const dialog = await d.open(page);
      await expectFits(page, dialog, d.name);
    });
  }
});
