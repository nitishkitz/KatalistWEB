import { signInPreview } from "./demo-sign-in";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { openSync, closeSync, ftruncateSync } from "node:fs";

/**
 * Catalogue 06 (file uploads) in demo mode. Every request to a Storage endpoint is intercepted,
 * recorded and aborted, so nothing can reach a live project; the tests assert that demo actions do
 * not even try (UPL-ALL-010). Large files are sparse files written to the test output folder.
 */
const MiB = 1024 * 1024;

function watchStorage(page: Page): string[] {
  const seen: string[] = [];
  void page.route("**/storage/v1/**", (route) => {
    seen.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
    return route.abort();
  });
  return seen;
}

function sparseFile(testInfo: TestInfo, name: string, size: number): string {
  const path = testInfo.outputPath(name);
  const fd = openSync(path, "w");
  ftruncateSync(fd, size);
  closeSync(fd);
  return path;
}

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const smallPng = (name = "cover.png") => ({ name, mimeType: "image/png", buffer: PNG_HEADER });

async function openCreateList(page: Page) {
  await page.goto("/lists");
  await expect(page.getByLabel("Search Lists")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "New List" }).first().click();
  await expect(page.getByText("Create New List")).toBeVisible();
}
const coverInput = (page: Page) => page.locator('input[type="file"][accept="image/*"]').first();
/** The message appears in the toast region (and may be echoed by the Coey capsule). */
const toastText = (page: Page, text: string) => page.getByRole("region", { name: /Notifications/ }).getByText(text);

async function openFirstListChat(page: Page) {
  await page.goto("/lists");
  const firstList = page.locator('a[href^="/lists/"]:visible').first();
  await expect(firstList).toBeVisible({ timeout: 60_000 });
  await firstList.click();
  await page.getByRole("button", { name: /^Chat$/i }).click();
  await expect(page.getByRole("button", { name: "Attach file" })).toBeVisible({ timeout: 30_000 });
}
const chatFileInput = (page: Page) => page.locator('form:has([aria-label="Attach file"]) input[type="file"]').first();

test.beforeEach(async ({ page }) => {
  test.setTimeout(180_000);
  test.skip(!(await signInPreview(page)), "VITE_KATALIST_DEMO_MODE is not enabled");
});

test("UPL-LCOV-003: a non-image List cover is refused with 'Please choose an image file.'", async ({ page }) => {
  const storage = watchStorage(page);
  await openCreateList(page);
  await coverInput(page).setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not an image") });
  await expect(toastText(page, "Please choose an image file.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove cover image" })).toHaveCount(0);
  expect(storage).toEqual([]);
});

test("UPL-LCOV-002: a 5 MiB cover is staged; 5 MiB + 1 byte is refused with 'Image must be under 5 MB.'", async ({ page }, testInfo) => {
  await openCreateList(page);
  await coverInput(page).setInputFiles({ name: "over.png", mimeType: "image/png", buffer: Buffer.alloc(5 * MiB + 1) });
  await expect(toastText(page, "Image must be under 5 MB.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove cover image" })).toHaveCount(0);
  await coverInput(page).setInputFiles(sparseFile(testInfo, "at-limit.png", 5 * MiB));
  await expect(page.getByRole("button", { name: "Remove cover image" })).toBeVisible();
});

test("UPL-LCOV-003: an SVG List cover is refused (only raster images are allowed)", async ({ page }) => {
  await openCreateList(page);
  await coverInput(page).setInputFiles({ name: "logo.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>") });
  await expect(page.getByRole("button", { name: "Remove cover image" }), "an image/svg+xml cover is staged because the check is startsWith('image/')").toHaveCount(0);
});

test("UPL-LCOV-014 / UPL-ALL-010: creating a List with a cover in demo mode creates it and sends nothing to Storage", async ({ page }) => {
  const storage = watchStorage(page);
  await openCreateList(page);
  await page.getByPlaceholder("e.g. Q3 Marketing Plan").fill(`Upload check ${Date.now()}`);
  await coverInput(page).setInputFiles(smallPng());
  await expect(page.getByRole("button", { name: "Remove cover image" })).toBeVisible();
  await page.getByRole("button", { name: "Create List" }).click();
  await expect(toastText(page, "List created successfully.")).toBeVisible();
  expect(storage).toEqual([]);
});

test("UPL-CHAT-002: a chat attachment of 50 MiB + 1 byte is refused with 'Files must be 50 MB or smaller.' and nothing is sent", async ({ page }, testInfo) => {
  const storage = watchStorage(page);
  await openFirstListChat(page);
  await chatFileInput(page).setInputFiles(sparseFile(testInfo, "too-big.mp4", 50 * MiB + 1));
  await expect(toastText(page, "Files must be 50 MB or smaller.")).toBeVisible();
  expect(storage).toEqual([]);
});

test("UPL-CHAT-014 / UPL-ALL-010: attaching a small file to a demo chat never calls live Storage", async ({ page }) => {
  const storage = watchStorage(page);
  await openFirstListChat(page);
  await chatFileInput(page).setInputFiles({ name: "agenda.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%demo\n") });
  // Either a local "ready to send" chip or a clear demo message is acceptable; a Storage request is not.
  await page.waitForTimeout(1500);
  expect(storage, "useListMessages.uploadAttachment does not check demo mode").toEqual([]);
});

test("UPL-AVA-012: the Me page offers no profile photo upload to a Demo Persona", async ({ page }) => {
  const storage = watchStorage(page);
  await page.goto("/me");
  await expect(page.getByText(/Priya Sharma/).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Change profile photo" })).toHaveCount(0);
  expect(storage).toEqual([]);
});
