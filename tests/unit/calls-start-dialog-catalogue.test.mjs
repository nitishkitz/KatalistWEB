import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen, within } from "@testing-library/react";

/**
 * Catalogue 03 CALL-001 / CALL-002 / CALL-050: the web "Start a call" picker
 * (src/features/calls/StartCallDialog.tsx), rendered with the real dialog.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: ({ name }) => h("span", { "data-avatar": name }) } });

const { StartCallDialog } = await import("@/features/calls/StartCallDialog");

const people = [
  { id: "p-asha", name: "Asha Rao" },
  { id: "p-ravi", name: "Ravi Kumar" },
  { id: "p-meera", name: "Meera Shah" },
];
let started;
let invited;
let openChanges;
const copied = [];

beforeEach(() => {
  started = [];
  invited = [];
  openChanges = [];
  copied.length = 0;
  Object.defineProperty(globalThis.navigator, "clipboard", {
    value: { writeText: async (t) => { copied.push(t); } },
    configurable: true,
  });
});
afterEach(() => cleanup());

async function mount(props = {}) {
  let r;
  await act(async () => {
    r = render(h(StartCallDialog, {
      open: true,
      onOpenChange: (o) => openChanges.push(o),
      people,
      onStart: (o) => started.push(o),
      onInvite: (ids) => invited.push(ids),
      ...props,
    }));
  });
  return r;
}
const checkbox = (name) => screen.getByRole("checkbox", { name: `Select ${name}` });

test("CALL-001: the picker shows Start a call, an Audio/Video toggle, search and Recent People with everyone preselected", async () => {
  await mount();
  const dialog = screen.getByRole("dialog");
  assert.ok(within(dialog).getByText("Start a call"));
  const audio = screen.getByRole("button", { name: /Audio call/ });
  const video = screen.getByRole("button", { name: /Video Call/ });
  assert.equal(video.getAttribute("aria-pressed"), "true", "video is the default");
  assert.equal(audio.getAttribute("aria-pressed"), "false");
  assert.ok(screen.getByPlaceholderText("Search people"));
  assert.ok(screen.getByText("Recent People"));
  for (const p of people) assert.equal(checkbox(p.name).getAttribute("aria-checked"), "true", p.name);
});

test("CALL-001: Audio toggles aria-pressed and Start Call sends withVideo false and every selected id", async () => {
  await mount();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Audio call/ })); });
  assert.equal(screen.getByRole("button", { name: /Audio call/ }).getAttribute("aria-pressed"), "true");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Start Call" })); });
  assert.equal(started.length, 1);
  assert.equal(started[0].withVideo, false);
  assert.deepEqual([...started[0].selectedIds].sort(), ["p-asha", "p-meera", "p-ravi"]);
  assert.deepEqual(openChanges, [false], "the picker closes on start");
});

test("CALL-001: unticking a person leaves them out of the ring", async () => {
  await mount();
  await act(async () => { fireEvent.click(checkbox("Ravi Kumar")); });
  assert.equal(checkbox("Ravi Kumar").getAttribute("aria-checked"), "false");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Start Call" })); });
  assert.deepEqual([...started[0].selectedIds].sort(), ["p-asha", "p-meera"]);
  assert.equal(started[0].withVideo, true);
});

test("CALL-001: search narrows the people and an unmatched search says No one matches that search.", async () => {
  await mount();
  const search = screen.getByPlaceholderText("Search people");
  await act(async () => { fireEvent.change(search, { target: { value: "mee" } }); });
  assert.ok(checkbox("Meera Shah"));
  assert.equal(screen.queryByRole("checkbox", { name: "Select Asha Rao" }), null);
  await act(async () => { fireEvent.change(search, { target: { value: "zzz" } }); });
  assert.ok(screen.getByText("No one matches that search."));
});

test("CALL-001: Copy Link copies the page link and reads Copied", async () => {
  await mount();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Copy Link" })); });
  assert.deepEqual(copied, [window.location.href]);
  assert.ok(screen.getByRole("button", { name: "Copied" }));
});

test("CALL-001: the invite variant has no Audio/Video toggle and Send Invite passes the selection", async () => {
  await mount({ variant: "invite" });
  assert.ok(screen.getByText("Invite people"));
  assert.equal(screen.queryByRole("button", { name: /Audio call/ }), null);
  assert.ok(screen.getByText("People"));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Send Invite" })); });
  assert.equal(invited.length, 1);
  assert.equal(invited[0].length, 3);
});

test("CALL-002: with nobody selected, Start Call cannot start a call that rings nobody", async () => {
  await mount();
  for (const p of people) await act(async () => { fireEvent.click(checkbox(p.name)); });
  const start = screen.getByRole("button", { name: "Start Call" });
  await act(async () => { fireEvent.click(start); });
  assert.ok(start.disabled || started.length === 0, "Start Call should be disabled or not start with an empty selection");
  assert.equal(started.length, 0, "onStart should not receive selectedIds: []");
});

test("CALL-050: the picker is a labelled modal dialog and Escape closes it", async () => {
  await mount();
  const dialog = screen.getByRole("dialog", { name: "Start a call" });
  assert.ok(dialog);
  await act(async () => { fireEvent.keyDown(dialog, { key: "Escape" }); });
  assert.deepEqual(openChanges, [false]);
});

test("CALL-050: the people search field has an accessible label", async () => {
  await mount();
  const input = screen.getByPlaceholderText("Search people");
  const labelled =
    Boolean(input.getAttribute("aria-label")?.trim()) ||
    Boolean(input.getAttribute("aria-labelledby")) ||
    [...(input.labels ?? [])].some((l) => l.textContent.trim().length > 0);
  assert.ok(labelled, "the search input relies on its placeholder only");
});
