import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, act, useSyncExternalStore } from "react";
import { render, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";

/**
 * Catalogue 01: AUTH-101 device limit (real useSession), GUARD-001/002 AppShell guard,
 * ONB-021..023 /welcome, ONB-027 /onboarding on a narrow screen, GUARD-020 web sign-out order.
 * AppShell's children, the router and Supabase are replaced by recorders.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const state = { rpcs: [], authCallback: null, navigations: [], demo: false, tourRequests: [], toasts: [], signOutOrder: [] };
const stableNavigate = (opts) => state.navigations.push(opts);

// The real useSession runs against this client; AppShell/welcome/onboarding get the store-backed one below.
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      auth: {
        getSession: async () => ({ data: { session: null } }),
        onAuthStateChange: (cb) => {
          state.authCallback = cb;
          return { data: { subscription: { unsubscribe() {} } } };
        },
        signOut: async () => {
          state.signOutOrder.push("supabase.signOut");
          return { error: null };
        },
      },
      from: (table) => ({
        delete: () => ({
          eq: async (col, val) => {
            state.signOutOrder.push(`delete:${table}:${col}=${val}`);
            return { error: null };
          },
        }),
      }),
    },
  },
});
mock.module("@/integrations/supabase/rpcs", { namedExports: { callUngeneratedRpc: async (name, args) => {
  state.rpcs.push([name, args]);
  if (state.rpcFails) throw new Error("function enforce_device_limit does not exist");
  return { data: 0, error: null };
} } });
mock.module("@/lib/demo-flag", { namedExports: { demoEnabled: () => state.demo } });
mock.module("@/lib/fixed-otp", { namedExports: { localFixedOtpEnabled: () => false } });
mock.module("@/features/calls/autojoin-signal", { namedExports: { requestAutojoin: () => {} } });
mock.module("@/features/calls/call-lobby", { namedExports: { deliverLocalRing: () => false } });

const real = await import("@/hooks/useSession");

const sessionStore = {
  value: { session: null, loading: false },
  listeners: new Set(),
  set(v) {
    this.value = v;
    for (const l of this.listeners) l();
  },
};
const useStoreSession = () => {
  const v = useSyncExternalStore((cb) => (sessionStore.listeners.add(cb), () => sessionStore.listeners.delete(cb)), () => sessionStore.value);
  return { ...v, user: v.session?.user ?? null };
};

// AppShell and the two routes import "@/hooks/useSession": re-mock it now that the real module is captured.
mock.module("@/hooks/useSession", { namedExports: { ...real, useSession: useStoreSession } });
mock.module("@tanstack/react-router", {
  namedExports: {
    createFileRoute: () => (opts) => opts,
    useNavigate: () => stableNavigate,
    Link: ({ to, children, className }) => h("a", { href: to, className }, children),
  },
});
mock.module("@/lib/session-mode", { namedExports: { demoEnabled: () => state.demo, isPreviewSession: () => false, isPreviewMode: () => false } });
const stub = (name) => ({ namedExports: { [name]: () => null } });
const href = (p) => new URL(`../../src/${p}`, import.meta.url).href;
mock.module(href("components/layout/Sidebar.tsx"), stub("AppSidebar"));
mock.module(href("components/layout/TopNav.tsx"), stub("TopNav"));
mock.module(href("components/layout/PageHeader.tsx"), stub("PageHeader"));
mock.module(href("components/layout/MobileContextSwitch.tsx"), stub("MobileContextSwitch"));
mock.module("@/features/doorman/GhostCard", stub("GhostCard"));
mock.module("@/features/lists/MeetingReminderCard", stub("MeetingReminderCard"));
mock.module("@/features/notifications/AssignedThingAlerts", stub("AssignedThingAlerts"));
mock.module("@/features/people/presence", { namedExports: { usePresence: () => {} } });
mock.module("@/features/thing-references/GlobalThingContextMenu", stub("GlobalThingContextMenu"));
mock.module("@/features/court/GlobalMagicBoxHost", stub("GlobalMagicBoxHost"));
mock.module("@/features/court/magic-box-entry", { namedExports: { requestMagicBoxFocus: () => false, revealGlobalMagicBox: () => {}, tryHandleMagicBoxCapture: async () => false } });
mock.module("@/features/context/use-app-context", { namedExports: { useAppContext: () => ({ context: "work" }) } });
mock.module("@/components/katalist/AuthHeroPanel", stub("AuthHeroPanel"));
mock.module("@/components/katalist/Logo", { namedExports: { Logo: () => h("span", null, "Katalist logo") } });
mock.module("@/features/tour/use-tour", {
  namedExports: {
    useTour: () => ({
      requestTour: (name, opts) => {
        state.tourRequests.push([name, opts]);
        // TourProvider below 1024 px: a toast and nothing else (TourProvider.tsx).
        if ((window.innerWidth ?? 0) < 1024) state.toasts.push("The tour is available on screens 1024 px wide or larger.");
      },
    }),
  },
});

const { AppShell } = await import("@/components/layout/AppShell");
const { Route: WelcomeRoute } = await import("@/routes/welcome");
const { Route: OnboardingRoute } = await import("@/routes/onboarding");

const jwt = (payload) => `h.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.s`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => {
  Object.assign(state, { rpcs: [], authCallback: null, navigations: [], demo: false, tourRequests: [], toasts: [], signOutOrder: [] });
  sessionStore.set({ session: null, loading: false });
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});
afterEach(() => cleanup());

// ── AUTH-101 device limit ───────────────────────────────────────────────────────────────────────

function SessionProbe() {
  real.useSession();
  return null;
}

test("AUTH-101: SIGNED_IN calls keep_one_phone_one_computer once per session id, even when SIGNED_IN repeats", async () => {
  await act(async () => {
    render(h(SessionProbe));
  });
  const session = { access_token: jwt({ session_id: "sess-A" }), user: { id: "u1", app_metadata: {} } };
  await act(async () => {
    state.authCallback("SIGNED_IN", session);
    state.authCallback("SIGNED_IN", session);
    state.authCallback("TOKEN_REFRESHED", session);
  });
  assert.deepEqual(state.rpcs, [["keep_one_phone_one_computer", undefined]]);
  await act(async () => {
    state.authCallback("SIGNED_IN", { access_token: jwt({ session_id: "sess-B" }), user: { id: "u1", app_metadata: {} } });
  });
  assert.equal(state.rpcs.length, 2);
});

test("AUTH-101: no call for a token without a session id, and never for a demo session", async () => {
  state.demo = true;
  localStorage.setItem("katalist_demo_session", JSON.stringify(real.DEMO_PERSONAS[0]));
  await act(async () => {
    render(h(SessionProbe));
  });
  await act(async () => {
    state.authCallback("SIGNED_IN", { access_token: jwt({ session_id: "sess-demo" }), user: { id: "u1", app_metadata: {} } });
  });
  assert.equal(state.rpcs.length, 0, "demo session");
  localStorage.clear();
  state.demo = false;
  await act(async () => {
    state.authCallback("SIGNED_IN", { access_token: "not-a-jwt", user: { id: "u1", app_metadata: {} } });
    state.authCallback("SIGNED_IN", { access_token: jwt({ sub: "u1" }), user: { id: "u1", app_metadata: {} } });
  });
  assert.equal(state.rpcs.length, 0, "no session id");
});

test("AUTH-101: a failing enforce_device_limit never blocks sign-in (the session still lands)", async () => {
  let latest;
  function Probe() {
    latest = real.useSession();
    return null;
  }
  state.rpcFails = true;
  await act(async () => {
    render(h(Probe));
  });
  const session = { access_token: jwt({ session_id: "sess-fail" }), user: { id: "u9", app_metadata: {} } };
  await act(async () => {
    state.authCallback("SIGNED_IN", session);
    await sleep(0);
  });
  state.rpcFails = false;
  assert.equal(state.rpcs.length, 1, "the RPC was attempted and rejected");
  assert.equal(latest.session, session);
  assert.equal(latest.loading, false);
});

test("GUARD-020: web sign-out deletes this browser's push token while still signed in, then signs out of Supabase", async () => {
  localStorage.setItem("katalist.push.token", "tok-web");
  localStorage.setItem("katalist_demo_session", "{}");
  await real.signOutAll();
  assert.deepEqual(state.signOutOrder, ["delete:device_tokens:token=tok-web", "supabase.signOut"]);
  assert.equal(localStorage.getItem("katalist_demo_session"), null);
});

// ── GUARD-001/002 AppShell guard ────────────────────────────────────────────────────────────────

test("GUARD-001: a signed-out AppShell page shows only the pulsing mark and replaces the location with /auth", async () => {
  await act(async () => {
    render(h(AppShell, null, h("p", null, "Court content")));
  });
  assert.ok(!screen.queryByText("Court content"));
  assert.ok(document.querySelector("img.animate-pulse"));
  assert.equal(state.navigations.length, 1);
  assert.equal(state.navigations[0].to, "/auth");
  assert.equal(state.navigations[0].replace, true);
});

test("GUARD-001: while the session is loading nothing navigates; a live session renders the page", async () => {
  sessionStore.set({ session: null, loading: true });
  await act(async () => {
    render(h(AppShell, null, h("p", null, "Court content")));
  });
  assert.equal(state.navigations.length, 0);
  await act(async () => {
    sessionStore.set({ session: { access_token: "t", user: { id: "u1" } }, loading: false });
  });
  assert.ok(screen.getByText("Court content"));
  assert.equal(state.navigations.length, 0);
});

test("GUARD-002: a signed-out deep link keeps its destination: /lists/abc?tab=chat goes to /auth?redirect=/lists/abc?tab=chat", async () => {
  window.history.replaceState(null, "", "/lists/abc?tab=chat");
  await act(async () => {
    render(h(AppShell, null, h("p", null, "List")));
  });
  assert.equal(state.navigations[0]?.to, "/auth");
  assert.deepEqual(state.navigations[0]?.search, { redirect: "/lists/abc?tab=chat" });
});

// ── /welcome ────────────────────────────────────────────────────────────────────────────────────

const Welcome = WelcomeRoute.component;
async function mountWelcome() {
  await act(async () => {
    render(h(Welcome));
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Continue to Katalist" }));
  });
}

test("ONB-021: the carousel's Next advances; the last step offers Back and 'Enter Katalist' (to /auth)", async () => {
  await mountWelcome();
  assert.ok(screen.getByRole("heading", { name: "Movement, Not Storage" }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Next" })));
  assert.ok(screen.getByRole("heading", { name: "Catch, toss, and collaborate." }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Next" })));
  assert.ok(screen.getByRole("heading", { name: "Lists, Buckets, and Nudges." }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Back" })));
  assert.ok(screen.getByRole("heading", { name: "Catch, toss, and collaborate." }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Go to step 3" })));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Enter Katalist" })));
  assert.deepEqual(state.navigations, [{ to: "/auth" }]);
});

test("ONB-021: Skip goes to /auth; the dots jump to a step; 'Sign in' links to /auth", async () => {
  await mountWelcome();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Go to step 2" })));
  assert.ok(screen.getByRole("heading", { name: "Catch, toss, and collaborate." }));
  assert.equal(screen.getByRole("link", { name: "Sign in" }).getAttribute("href"), "/auth");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Skip" })));
  assert.deepEqual(state.navigations, [{ to: "/auth" }]);
});

test("ONB-021: the splash moves on by itself after about 1.4 s", async () => {
  await act(async () => {
    render(h(Welcome));
  });
  assert.ok(screen.getByRole("button", { name: "Continue to Katalist" }));
  await act(async () => {
    await sleep(1500);
  });
  assert.ok(screen.getByRole("heading", { name: "Movement, Not Storage" }));
});

test("ONB-022: a signed-in visitor on /welcome is replaced to /", async () => {
  sessionStore.set({ session: { access_token: "t", user: { id: "u1" } }, loading: false });
  await act(async () => {
    render(h(Welcome));
  });
  assert.deepEqual(state.navigations, [{ to: "/", replace: true }]);
});

test("ONB-023: 'Enter with a demo account' shows only when demo mode is on", async () => {
  await mountWelcome();
  assert.ok(!screen.queryByRole("button", { name: "Enter with a demo account" }));
  cleanup();
  state.demo = true;
  await mountWelcome();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Enter with a demo account" })));
  assert.deepEqual(state.navigations, [{ to: "/auth" }]);
});

// ── /onboarding on a narrow screen ──────────────────────────────────────────────────────────────

test("ONB-027: signed in below 1024 px, /onboarding still leads somewhere usable instead of a logo-only page", async () => {
  const width = window.innerWidth;
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
  sessionStore.set({ session: { access_token: "t", user: { id: "u1" } }, loading: false });
  try {
    await act(async () => {
      render(h(OnboardingRoute.component));
    });
    await act(async () => {
      await sleep(0);
    });
    assert.equal(state.tourRequests.length, 1);
    const leftThePage = state.navigations.length > 0;
    const offersAWayOn = screen.queryAllByRole("link").length + screen.queryAllByRole("button").length > 0;
    assert.ok(leftThePage || offersAWayOn, "the person must land on Court or see a way forward, not just the logo");
  } finally {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  }
});
