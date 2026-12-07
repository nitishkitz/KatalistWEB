/**
 * Catalogue 07 XC-DLG-001..004 helpers: checks that a web dialog behaves as a
 * labelled modal (role, accessible name, focus in, Tab trap, Escape, focus
 * return) or that a dialog-like side panel closes on Escape and does not trap
 * the page once closed.
 *
 * Import "./dom-test-setup.mjs" (and set IS_REACT_ACT_ENVIRONMENT) before this
 * module in the test file. jsdom has no real Tab focus movement, so the Tab
 * trap is checked the way a browser would observe it: with focus on the last
 * (or first) tabbable element inside the dialog, a Tab (or Shift+Tab) keydown
 * must be default-prevented (otherwise the browser would move focus out of the
 * dialog) and focus must still be inside the dialog afterwards.
 */
import { createElement as h, Fragment, useRef, useState } from "react";
import { act } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { computeAccessibleName } from "dom-accessibility-api";

export const OPENER_LABEL = "Open the dialog under test";

export async function settle(rounds = 3) {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
}

/**
 * Renders an opener button and the dialog. `renderDialog` receives
 * `{ open, setOpen, onOpenChange, onClose, openerRef, refocusOpener }` and returns the dialog element
 * (or null when it should not be mounted).
 */
export function Opener({ renderDialog }) {
  const [open, setOpen] = useState(false);
  const openerRef = useRef(null);
  return h(
    Fragment,
    null,
    h("button", { type: "button", ref: openerRef, "data-testid": "xc-opener", onClick: () => setOpen(true) }, OPENER_LABEL),
    renderDialog({
      open,
      setOpen,
      onOpenChange: setOpen,
      onClose: () => setOpen(false),
      openerRef,
      // What a parent that owns onCloseAutoFocus does: put focus back on the control that opened it.
      refocusOpener: () => openerRef.current?.focus(),
    }),
  );
}

export function withOpener(renderDialog) {
  return h(Opener, { renderDialog });
}

/** All dialog / alertdialog elements currently in the accessibility tree. */
export function openDialogs() {
  return [...screen.queryAllByRole("dialog"), ...screen.queryAllByRole("alertdialog")];
}

/** Same tabbable rule Radix FocusScope uses. */
export function tabbables(container) {
  return [...container.querySelectorAll("*")].filter((el) => {
    if (el.disabled || el.hidden) return false;
    if (el.tagName === "INPUT" && el.type === "hidden") return false;
    if (el.closest("[hidden]")) return false;
    return el.tabIndex >= 0;
  });
}

function describeEl(el) {
  if (!el || el === document.body) return "<body>";
  const name = el.getAttribute?.("aria-label") || (el.textContent || "").trim().slice(0, 40);
  return `<${el.tagName.toLowerCase()}${el.getAttribute?.("role") ? ` role=${el.getAttribute("role")}` : ""}> "${name}"`;
}

/**
 * Runs every XC-DLG-001 check and returns a list of failure strings (empty when
 * the dialog is a labelled modal).
 *
 * opts.mount       () => React element containing the opener (see withOpener)
 * opts.open        optional async () => void that opens the dialog (default: focus + click the opener)
 * opts.getDialog   optional () => Element; default: the single open dialog
 * opts.opener      optional () => Element; default: the xc-opener button
 * opts.openerAfterClose optional () => Element; the control focus must be on after close (default: the opener)
 */
export async function checkLabelledModal(opts) {
  const failures = [];
  await act(async () => { render(opts.mount()); });
  await settle();
  const opener = opts.opener ? opts.opener() : screen.getByTestId("xc-opener");
  if (opts.open) {
    await opts.open(opener);
  } else {
    opener.focus();
    await act(async () => { fireEvent.click(opener); });
  }
  await settle();

  const dialogs = openDialogs();
  const dialog = opts.getDialog ? opts.getDialog() : dialogs[dialogs.length - 1];
  if (!dialog) {
    failures.push("role: no element with role dialog/alertdialog appeared after opening");
    return failures;
  }
  const name = computeAccessibleName(dialog).trim();
  if (!name) failures.push("name: the dialog has no accessible name (aria-labelledby/aria-label)");
  if (!dialog.contains(document.activeElement)) {
    failures.push(`focus-in: focus did not move into the dialog on open (active: ${describeEl(document.activeElement)})`);
  }

  const tabs = tabbables(dialog);
  if (tabs.length === 0) {
    failures.push("tab-trap: the dialog has no tabbable element");
  } else {
    const last = tabs[tabs.length - 1];
    last.focus();
    let notPrevented;
    await act(async () => { notPrevented = fireEvent.keyDown(document.activeElement, { key: "Tab", code: "Tab" }); });
    if (notPrevented || !dialog.contains(document.activeElement)) {
      failures.push(`tab-trap: Tab on the last element (${describeEl(last)}) is not held inside the dialog`);
    }
    const first = tabbables(dialog)[0];
    first?.focus();
    await act(async () => { notPrevented = fireEvent.keyDown(document.activeElement, { key: "Tab", code: "Tab", shiftKey: true }); });
    if (notPrevented || !dialog.contains(document.activeElement)) {
      failures.push(`tab-trap: Shift+Tab on the first element (${describeEl(first)}) is not held inside the dialog`);
    }
  }

  // Escape from inside the dialog.
  const escTarget = dialog.contains(document.activeElement) ? document.activeElement : dialog;
  await act(async () => { fireEvent.keyDown(escTarget, { key: "Escape", code: "Escape" }); });
  await settle();
  const stillOpen = dialog.isConnected && openDialogs().includes(dialog);
  if (stillOpen) {
    failures.push("escape: Escape did not close the dialog");
  } else {
    await settle();
    const expected = opts.openerAfterClose ? opts.openerAfterClose() : opener;
    if (!expected || document.activeElement !== expected) {
      failures.push(`focus-return: focus did not return to the opener on close (active: ${describeEl(document.activeElement)})`);
    }
  }
  return failures;
}

/**
 * XC-DLG-004: a dialog-like side panel closes on Escape, and once closed it
 * leaves nothing that traps the page (no aria-hidden / inert on the rest of
 * the page, no pointer-events lock on body, focus not stuck on a removed node).
 *
 * opts.mount   () => element
 * opts.open    optional async (opener) => void
 * opts.getPanel () => Element | null — the panel while open
 * opts.isClosed optional () => boolean — default: getPanel() is null/disconnected
 * opts.closeControl optional () => Element — used only when Escape fails, to still check the page is not trapped once closed
 * opts.focusTarget optional (panel) => Element to focus before Escape (default: first tabbable in the panel)
 */
export async function checkSidePanel(opts) {
  const failures = [];
  await act(async () => { render(opts.mount()); });
  await settle();
  const opener = screen.queryByTestId("xc-opener");
  if (opts.open) await opts.open(opener);
  else if (opener) {
    opener.focus();
    await act(async () => { fireEvent.click(opener); });
  }
  await settle();
  const panel = opts.getPanel();
  if (!panel) {
    failures.push("open: the panel did not appear");
    return failures;
  }
  const target = (opts.focusTarget && opts.focusTarget(panel)) || tabbables(panel)[0] || panel;
  target.focus?.();
  await act(async () => { fireEvent.keyDown(document.activeElement && panel.contains(document.activeElement) ? document.activeElement : target, { key: "Escape", code: "Escape" }); });
  await settle();
  const isClosed = () => (opts.isClosed ? opts.isClosed() : !(opts.getPanel()?.isConnected));
  if (!isClosed()) {
    failures.push("escape: Escape did not close the panel");
    // Still check the second half of the row after closing the panel its own way.
    if (opts.closeControl) {
      const control = opts.closeControl();
      if (control) {
        await act(async () => { fireEvent.click(control); });
        await settle();
      }
      if (isClosed()) failures.push(...pageTrapFailures().map((f) => `${f} (after closing with its close control)`));
    }
    return failures;
  }
  failures.push(...pageTrapFailures());
  return failures;
}

/** Anything left behind that would block the page after a dialog/panel closed. */
export function pageTrapFailures() {
  const failures = [];
  const hiddenOutside = [...document.body.querySelectorAll("[aria-hidden='true'], [inert], [data-aria-hidden='true']")].filter(
    (el) => el.parentElement === document.body,
  );
  if (hiddenOutside.length) failures.push(`page-trap: ${hiddenOutside.length} top-level node(s) left aria-hidden/inert`);
  if ((document.body.style.pointerEvents || "") === "none") failures.push("page-trap: body still has pointer-events: none");
  if (openDialogs().length) failures.push("page-trap: a dialog is still in the accessibility tree");
  if (document.activeElement && !document.activeElement.isConnected) failures.push("page-trap: focus is on a removed node");
  return failures;
}

const DISCARD_PROMPT = /discard|unsaved|lose (your|these) changes|keep editing/i;

/** True when a "discard your changes?" confirmation is on screen. */
export function discardPromptShown() {
  const prompts = [...screen.queryAllByRole("alertdialog"), ...screen.queryAllByRole("dialog")].filter((el) => DISCARD_PROMPT.test(el.textContent || ""));
  return prompts.length > 0;
}

/**
 * XC-DLG-002: typed input is never thrown away by Escape or an outside click
 * without asking. For each gesture the dialog is mounted fresh, opened, the
 * field is typed into, and the gesture is made. It passes when the typed text
 * is still in its field afterwards (the gesture was refused, or a "discard?"
 * confirmation is holding it). Returns { failures, notes }.
 *
 * opts.mount  () => element
 * opts.open   optional async (opener) => void
 * opts.field  () => HTMLInputElement | HTMLTextAreaElement | null
 * opts.value  text to type (default "Typed draft that must survive")
 * opts.outsideTarget optional () => Element for the outside click (default document.body)
 */
export async function checkKeepsTypedInput(opts) {
  const failures = [];
  const notes = [];
  const value = opts.value ?? "Typed draft that must survive";
  for (const gesture of ["Escape", "outside click"]) {
    cleanup();
    await act(async () => { render(opts.mount()); });
    await settle();
    const opener = screen.queryByTestId("xc-opener");
    if (opts.open) await opts.open(opener);
    else if (opener) {
      opener.focus();
      await act(async () => { fireEvent.click(opener); });
    }
    await settle();
    const field = opts.field();
    if (!field) {
      failures.push(`${gesture}: the typed-input field was not found after opening`);
      continue;
    }
    field.focus();
    await act(async () => { fireEvent.change(field, { target: { value } }); });
    await settle();
    if (gesture === "Escape") {
      await act(async () => { fireEvent.keyDown(document.activeElement ?? field, { key: "Escape", code: "Escape" }); });
    } else {
      const target = opts.outsideTarget ? opts.outsideTarget() : document.body;
      await act(async () => {
        fireEvent.pointerDown(target);
        fireEvent.mouseDown(target);
        fireEvent.pointerUp(target);
        fireEvent.mouseUp(target);
        fireEvent.click(target);
      });
    }
    await settle();
    const after = opts.field();
    const kept = Boolean(after && after.isConnected && after.value === value);
    const prompted = discardPromptShown();
    if (!kept) failures.push(`${gesture}: the typed text was discarded without asking (dialog closed${prompted ? " even though a prompt showed" : ", no discard prompt"})`);
    else notes.push(`${gesture}: kept${prompted ? " behind a discard prompt" : " (gesture refused, no prompt)"}`);
  }
  return { failures, notes };
}

/**
 * XC-DLG-003: a destructive confirmation names the object being removed and
 * puts initial focus on its Cancel (non-destructive) button.
 *
 * opts.mount, opts.open as above; opts.objectName: string the dialog must show.
 */
export async function checkDestructiveConfirm(opts) {
  const failures = [];
  await act(async () => { render(opts.mount()); });
  await settle();
  const opener = opts.opener ? opts.opener() : screen.queryByTestId("xc-opener");
  if (opts.open) await opts.open(opener);
  else {
    opener.focus();
    await act(async () => { fireEvent.click(opener); });
  }
  await settle();
  const dialogs = openDialogs();
  const dialog = dialogs[dialogs.length - 1];
  if (!dialog) {
    failures.push("confirm: no confirmation dialog appeared before the destructive action");
    return failures;
  }
  const text = `${computeAccessibleName(dialog)} ${dialog.textContent || ""}`;
  if (!text.includes(opts.objectName)) failures.push(`name: the confirmation does not name "${opts.objectName}" (says: "${(dialog.textContent || "").trim().slice(0, 120)}")`);
  const active = document.activeElement;
  const activeLabel = active ? (active.getAttribute("aria-label") || active.textContent || "").trim() : "";
  const cancelLike = /^(cancel|keep|close|no\b|not now|go back)/i;
  if (!active || !dialog.contains(active) || !cancelLike.test(activeLabel)) {
    failures.push(`focus: initial focus is not on Cancel (active: ${describeEl(active)})`);
  }
  return failures;
}
