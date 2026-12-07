import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test, mock } from "node:test";
import React from "react";

/**
 * Catalogue 05, NAV-004 (root ErrorComponent) and NAV-006 (Cmd/Ctrl+K dispatch order).
 * The real src/routes/__root.tsx is loaded with its providers stubbed, and ErrorComponent is rendered in jsdom.
 */
const root = path.resolve(import.meta.dirname, "..", "..");
const href = (p) => pathToFileURL(path.join(root, p)).href;
const h = React.createElement;
const pass = ({ children }) => h(React.Fragment, null, children);
const nothing = () => null;

const router = { invalidate: mock.fn(), subscribe: () => () => {} };
const reported = [];
mock.module("@tanstack/react-router", {
  namedExports: {
    createRootRouteWithContext: () => (options) => ({ options, useRouteContext: () => ({}) }),
    useRouter: () => router,
    Link: ({ to, children, ...rest }) => h("a", { href: to, ...rest }, children),
    Outlet: nothing,
    HeadContent: nothing,
    Scripts: nothing,
  },
});
mock.module("@/lib/telemetry", { namedExports: { logTelemetryEvent: () => {}, telemetryScopeForPath: () => "x" } });
mock.module("@/components/ui/sonner", { namedExports: { Toaster: nothing } });
mock.module("@/features/people/ProfileDirectoryProvider", { namedExports: { ProfileDirectoryProvider: pass } });
mock.module("@/features/context/AppContextProvider", { namedExports: { AppContextProvider: pass } });
mock.module("@/features/realtime/IdentityBoundary", { namedExports: { IdentityBoundary: pass } });
mock.module("@/features/realtime/RealtimeInvalidationProvider", { namedExports: { RealtimeInvalidationProvider: pass } });
mock.module("@/features/calls/CallRingProvider", { namedExports: { CallRingProvider: pass } });
mock.module("@/features/push/PushRegistrar", { namedExports: { PushRegistrar: nothing } });
mock.module("@/components/layout/MotionPreferenceApplier", { namedExports: { MotionPreferenceApplier: nothing } });
mock.module("@/hooks/use-font-preference", { namedExports: { applyFontPreference: () => {}, useStoredFontPreference: () => "poppins" } });
mock.module("@/components/katalist/InteractionBlockerProvider", { namedExports: { InteractionBlockerProvider: pass } });
mock.module("@/features/lists/ActiveChatOperationBlocker", { namedExports: { ActiveChatOperationBlocker: nothing } });
mock.module("@/features/tour/TourProvider", { namedExports: { TourProvider: pass } });
mock.module(href("src/lib/lovable-error-reporting.ts"), { namedExports: { reportLovableError: (error, context) => reported.push({ error, context }) } });

const { render, fireEvent, cleanup, screen } = await import("@testing-library/react");
const { Route } = await import("../../src/routes/__root.tsx");

test("NAV-004: a throwing loader shows 'This page didn't load' with Try again (router.invalidate + reset) and Go home, and reports the error once", async () => {
  const ErrorComponent = Route.options.errorComponent;
  assert.equal(typeof ErrorComponent, "function");
  const reset = mock.fn();
  const error = new Error("loader exploded");
  const originalError = console.error;
  console.error = () => {};
  try {
    render(h(ErrorComponent, { error, reset, info: { componentStack: "" } }));
    assert.ok(screen.getByText("This page didn't load"));
    const home = screen.getByText("Go home");
    assert.equal(home.closest("a").getAttribute("href"), "/");
    fireEvent.click(screen.getByText("Try again"));
    assert.equal(router.invalidate.mock.callCount(), 1);
    assert.equal(reset.mock.callCount(), 1);
    assert.equal(reported.length, 1, "the error is reported exactly once");
    assert.equal(reported[0].error, error);
    assert.equal(reported[0].context.boundary, "tanstack_root_error_component");
  } finally {
    console.error = originalError;
    cleanup();
  }
});

test("NAV-006: Cmd/Ctrl+K is handled by the registered dock first, then an on-screen Magic Box, then the global composer, and only one opens (module + source)", async () => {
  // magic-box-entry dispatches a bare `new Event(...)`; in a browser that is the window's Event.
  globalThis.Event = window.Event;
  const entry = await import("../../src/features/court/magic-box-entry.ts");
  const opened = [];
  // 1. A registered dock (Code Activity) takes it: neither the focus nor the global composer is attempted.
  const undock = entry.registerMagicBoxHandler(() => (opened.push("dock"), true));
  const unreveal = entry.registerGlobalMagicBoxReveal(() => (opened.push("global"), true));
  assert.equal(await entry.tryHandleMagicBoxCapture(), true);
  undock();
  assert.equal(await entry.tryHandleMagicBoxCapture(), false, "an unregistered dock no longer captures");
  // 2. A visible, focusable Magic Box takes focus and reports success.
  const box = document.createElement("textarea");
  box.setAttribute("aria-label", "Magic Box");
  box.getClientRects = () => [{ width: 10, height: 10 }];
  document.body.appendChild(box);
  const onFocus = () => box.focus();
  window.addEventListener(entry.MAGIC_BOX_FOCUS_EVENT, onFocus);
  assert.equal(entry.requestMagicBoxFocus(), true);
  window.removeEventListener(entry.MAGIC_BOX_FOCUS_EVENT, onFocus);
  box.remove();
  document.body.focus();
  assert.equal(entry.requestMagicBoxFocus(), false, "no visible Magic Box: focus does not claim success");
  // 3. Otherwise the global composer opens.
  assert.equal(await entry.revealGlobalMagicBox(), true);
  unreveal();
  assert.deepEqual(opened, ["dock", "global"]);

  // AppShell wires the three in this order, stopping at the first that succeeds (source).
  const shell = readFileSync(path.join(root, "src/components/layout/AppShell.tsx"), "utf8");
  const handler = shell.slice(shell.indexOf("const focusMagicBox"), shell.indexOf('window.addEventListener("keydown", focusMagicBox)'));
  assert.match(handler, /event\.preventDefault\(\);[\s\S]*if \(await tryHandleMagicBoxCapture\(\)\) return;[\s\S]*if \(requestMagicBoxFocus\(\)\) return;[\s\S]*await revealGlobalMagicBox\(\);/);
  // Inside a Magic Box the shortcut is consumed locally, so the window handler does not also open a second one.
  const magicBox = readFileSync(path.join(root, "src/features/court/MagicBox.tsx"), "utf8");
  assert.match(magicBox, /event\.key\.toLowerCase\(\) === "k"\) \{\s*event\.preventDefault\(\);\s*event\.stopPropagation\(\);/);
});
