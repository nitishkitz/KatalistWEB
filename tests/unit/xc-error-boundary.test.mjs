import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test, mock } from "node:test";
import React from "react";

/**
 * Catalogue 07 §7 (ERR-001, ERR-004). The root ErrorComponent itself is covered by NAV-004 in
 * tests/unit/platform-shell-ui.test.mjs; this file adds what NAV-004 does not assert: the raw
 * error text never reaches the screen, and the unused AppErrorComponent stays unused.
 * The real src/routes/__root.tsx is loaded with its providers stubbed (same stubs as NAV-004).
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

test("XC-ERR-001: the root error screen does not show the raw error message or stack", () => {
  const ErrorComponent = Route.options.errorComponent;
  const error = new Error("PGRST301 JWT expired at /rest/v1/things?select=* (internal-host:5432)");
  const originalError = console.error;
  console.error = () => {};
  try {
    const { container } = render(h(ErrorComponent, { error, reset: () => {}, info: { componentStack: "" } }));
    const text = container.textContent ?? "";
    assert.ok(text.includes("This page didn't load"));
    assert.ok(!text.includes("PGRST301") && !text.includes("internal-host") && !text.includes("JWT"), text);
  } finally {
    console.error = originalError;
    cleanup();
  }
});

test("XC-ERR-002: the root not-found screen says 'Page not found' and links home", () => {
  const NotFound = Route.options.notFoundComponent;
  render(h(NotFound));
  assert.ok(screen.getByText("Page not found"));
  assert.equal(screen.getByText("Go home").closest("a").getAttribute("href"), "/");
  cleanup();
});

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

test("XC-ERR-004: AppErrorComponent (which prints error.message) is not used by any route", () => {
  const users = walk(path.join(root, "src"))
    .filter((f) => !f.endsWith(path.join("lib", "error-component.tsx")))
    .filter((f) => readFileSync(f, "utf8").includes("AppErrorComponent"));
  assert.deepEqual(users.map((f) => path.relative(root, f)), [], "if it is used, it must stop showing raw messages first");
});
