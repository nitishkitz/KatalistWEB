import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, act, useRef, useSyncExternalStore } from "react";
import { render, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";

/**
 * Catalogue 01, web /auth gate (AuthGate + GateSteps + useOtpSignIn) rendered in jsdom.
 * The video scene, router, Supabase client, session hook and fetch are replaced by recorders; the sign-in
 * state machine, validation, copy and sequencing are the real code.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.HTMLFormElement = window.HTMLFormElement;

const href = (p) => new URL(`../../src/${p}`, import.meta.url).href;
const state = {};
function resetState() {
  Object.assign(state, {
    config: { status: 200, body: { mode: "static", staticCode: "482913", maintenance: false } },
    configCalls: 0,
    configThrows: false,
    phoneLogin: () => ({ status: 200, body: { token_hash: "hash-1", email: "user@example.test" } }),
    phoneLoginCalls: [],
    signInWithOtp: async () => ({ error: null }),
    signInWithOtpCalls: [],
    verifyOtpCalls: [],
    verifyOtp: async () => ({ data: { user: state.user, session: { access_token: "tok-new" } }, error: null }),
    setSessionCalls: [],
    sessionReadyAfter: 0,
    getSessionCalls: 0,
    user: { id: "u1", email: "user@example.test", phone: "919876543210", app_metadata: {}, user_metadata: {} },
    currentUserId: "u1",
    profile: { display_name: "Asha Rao", email: "asha@example.test", phone_e164: "+919876543210" },
    profileError: null,
    upserts: [],
    upsertError: null,
    events: [],
    navigations: [],
    holds: 0,
    releases: 0,
    lit: [],
    demo: false,
    demoSignIns: [],
    qrStarts: 0,
    qrPolls: [],
    qrPoll: () => ({ status: 200, body: { status: "approved", token_hash: "hash-qr" } }),
  });
  sessionStore.set({ session: null, loading: false });
}

// ── session hook: a tiny external store so a test can publish SIGNED_IN mid-flow ──
const stableNavigate = (opts) => state.navigations.push(opts);
const sessionStore = {
  value: { session: null, loading: false },
  listeners: new Set(),
  set(v) {
    this.value = v;
    for (const l of this.listeners) l();
  },
};
mock.module("@/hooks/useSession", {
  namedExports: {
    useSession: () => {
      const v = useSyncExternalStore((cb) => (sessionStore.listeners.add(cb), () => sessionStore.listeners.delete(cb)), () => sessionStore.value);
      return { ...v, user: v.session?.user ?? null };
    },
    signInAsDemo: (persona) => state.demoSignIns.push(persona.key),
    DEMO_PERSONAS: [
      { key: "priya", name: "Priya Sharma", role: "Operations Manager", initials: "PS" },
      { key: "arjun", name: "Arjun Mehta", role: "Product Designer", initials: "AM" },
      { key: "kavya", name: "Kavya Iyer", role: "Engineer", initials: "KI" },
      { key: "rohan", name: "Rohan Das", role: "Sales", initials: "RD" },
      { key: "meera", name: "Meera Nair", role: "Support", initials: "MN" },
    ],
  },
});
mock.module("@tanstack/react-router", {
  namedExports: {
    // Stable like TanStack's own useNavigate, so effects that depend on it do not re-run every render.
    useNavigate: () => stableNavigate,
    Link: ({ to, children }) => h("a", { href: to }, children),
  },
});
mock.module("@/lib/session-mode", { namedExports: { demoEnabled: () => state.demo, isPreviewSession: () => false, isPreviewMode: () => false } });
mock.module("@/hooks/use-motion-preference", { namedExports: { useMotionPreference: () => ({ reduceMotion: false }) } });
mock.module("@/features/realtime/identity-transition-hold", {
  namedExports: {
    holdIdentityTransition: () => {
      state.holds += 1;
      return () => {
        state.releases += 1;
      };
    },
  },
});
mock.module("@/features/people/directory", { namedExports: { useAvatarUrl: () => null } });
mock.module(href("features/auth/gate/GateStage.tsx"), { namedExports: { GateStage: () => null } });

// A scene whose every beat finishes at once. unlock(cb) runs the "shown" callback like the real clip does.
function fakeScene() {
  return new Proxy(
    {},
    {
      get: (_t, name) => {
        if (name === "unlock") return async (onShown) => onShown?.();
        if (name === "captureFrame") return () => null;
        if (name === "setLit") return (n) => state.lit.push(n);
        if (name === "then") return undefined;
        return () => Promise.resolve();
      },
    },
  );
}
mock.module(href("features/auth/gate/use-gate-scene.ts"), {
  namedExports: {
    useGateScene: () => {
      const refs = { root: useRef(null), video: useRef(null), ring: useRef(null), ringPos: useRef(null), ringTime: useRef(null), lit: useRef([]), column: useRef(null), welcome: useRef(null) };
      const sceneRef = useRef(null);
      sceneRef.current ??= fakeScene();
      return { refs, sceneRef };
    },
  },
});

const profileBuilder = () => {
  const b = {
    select: () => b,
    eq: () => b,
    maybeSingle: async () => {
      state.events.push("profile-read");
      return { data: state.profileError ? null : state.profile, error: state.profileError };
    },
    upsert: async (row, opts) => {
      state.upserts.push({ row, opts });
      return { error: state.upsertError };
    },
  };
  return b;
};
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      from: (table) => {
        assert.equal(table, "profiles");
        return profileBuilder();
      },
      auth: {
        signInWithOtp: async (args) => (state.signInWithOtpCalls.push(args), state.signInWithOtp(args)),
        verifyOtp: async (args) => (state.verifyOtpCalls.push(args), state.verifyOtp(args)),
        setSession: async (args) => (state.setSessionCalls.push(args), { data: { session: { access_token: args.access_token, user: state.user } }, error: null }),
        getSession: async () => {
          state.getSessionCalls += 1;
          const ready = state.getSessionCalls > state.sessionReadyAfter;
          state.events.push(ready ? "session-ready" : "session-not-ready");
          return { data: { session: ready ? { access_token: "tok-new" } : null } };
        },
        getUser: async () => ({ data: { user: state.currentUserId ? { id: state.currentUserId } : null } }),
      },
    },
  },
});

globalThis.fetch = async (url, init) => {
  if (url === "/api/auth/login-config") {
    state.configCalls += 1;
    if (state.configThrows) throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(state.config.body), { status: state.config.status });
  }
  if (url === "/api/auth/phone-login") {
    state.phoneLoginCalls.push(JSON.parse(init.body));
    const r = await state.phoneLogin(JSON.parse(init.body));
    if (r instanceof Error) throw r;
    return new Response(JSON.stringify(r.body), { status: r.status });
  }
  if (url === "/api/auth/qr-start") {
    state.qrStarts += 1;
    return new Response(JSON.stringify({ id: `qr-${state.qrStarts}`, secret: "s".repeat(43), expires_at: new Date(Date.now() + 120_000).toISOString(), qr: `katalist-login:qr-${state.qrStarts}` }), { status: 200 });
  }
  if (url === "/api/auth/qr-poll") {
    state.qrPolls.push(JSON.parse(init.body));
    const r = state.qrPoll();
    return new Response(JSON.stringify(r.body), { status: r.status });
  }
  throw new Error(`unexpected fetch ${url}`);
};

const { AuthGate } = await import("@/features/auth/gate/AuthGate");
const { useOtpSignIn } = await import("@/features/auth/use-otp-sign-in");
const { setGateHandoff, peekGateHandoff, clearGateHandoff } = await import("@/features/auth/gate/gate-handoff");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const realNow = Date.now;
let clockOffset = 0;
function advanceClock(ms) {
  clockOffset += ms;
  Date.now = () => realNow() + clockOffset;
}

beforeEach(() => {
  resetState();
  clearGateHandoff();
  clockOffset = 0;
  Date.now = realNow;
});
afterEach(() => {
  cleanup();
  Date.now = realNow;
});

async function mount(returnTo = "/") {
  let utils;
  await act(async () => {
    utils = render(h(AuthGate, { returnTo }));
  });
  await waitFor(() => assert.ok(state.configCalls >= 1));
  await act(async () => {
    await sleep(0);
  });
  return utils;
}
const phoneInput = () => screen.getByLabelText("Phone number");
const note = (id) => document.getElementById(id)?.textContent ?? "";
async function typePhone(value) {
  await act(async () => {
    fireEvent.change(phoneInput(), { target: { value } });
  });
}
async function submitContact() {
  await act(async () => {
    fireEvent.submit(phoneInput().closest("form"));
  });
  await act(async () => {
    await sleep(0);
  });
}
async function toCodeStep(number = "9876543210") {
  await typePhone(number);
  await submitContact();
  await waitFor(() => screen.getByRole("heading", { name: "Enter the code." }));
}
const codeInput = () => screen.getByLabelText("6-digit code");
async function typeCode(value) {
  await act(async () => {
    fireEvent.change(codeInput(), { target: { value } });
  });
  await act(async () => {
    await sleep(0);
  });
}
/** Web sign-in is QR only (8 Dec 2026): the phone approves and the poll returns a magic-link hash. */
async function signInByQr() {
  await waitFor(() => assert.ok(screen.getByAltText(/Sign-in code/)), { timeout: 3000 });
  await waitFor(() => assert.ok(state.verifyOtpCalls.length >= 1), { timeout: 5000 });
  await act(async () => {
    await sleep(0);
  });
}
async function settle(ms = 20) {
  await act(async () => {
    await sleep(ms);
  });
}

// Retired 8 Dec 2026: the web signs in only by scanning a QR code with the phone app, so the
// phone-number and code steps below no longer exist on the web. Kept, skipped, as the record of
// the old behaviour; the QR flow is covered by the Completion and Profile tests and auth-gate-qr.
// ── Phone entry ─────────────────────────────────────────────────────────────────────────────────

test.skip("AUTH-032: +91 with 9 digits shows 'Enter a 10-digit mobile number.', focuses the field and sends nothing", async () => {
  state.config.body = { mode: "sms", staticCode: null, maintenance: false };
  await mount();
  await typePhone("987654321");
  await submitContact();
  assert.equal(note("kg-contact-note"), "Enter a 10-digit mobile number.");
  assert.equal(document.activeElement, phoneInput());
  assert.equal(phoneInput().getAttribute("aria-invalid"), "true");
  assert.equal(state.signInWithOtpCalls.length, 0);
  assert.ok(screen.getByRole("heading", { name: "Unlock your space." }));
});

test.skip("AUTH-033: with +1, 6 digits are refused ('7 to 15 digits') and 7 digits are accepted", async () => {
  state.config.body = { mode: "sms", staticCode: null, maintenance: false };
  await mount();
  await act(async () => {
    fireEvent.change(screen.getByLabelText("Country code"), { target: { value: "+1" } });
  });
  await typePhone("555123");
  await submitContact();
  assert.equal(note("kg-contact-note"), "Enter a phone number of 7 to 15 digits.");
  await typePhone("5551234");
  await submitContact();
  await waitFor(() => screen.getByRole("heading", { name: "Enter the code." }));
  assert.equal(state.signInWithOtpCalls[0].phone, "+15551234");
});

test.skip("AUTH-034: a +91 number is grouped as '98765 43210', input stops at 15 digits, and a dial-code change reformats", async () => {
  await mount();
  await typePhone("9876543210");
  assert.equal(phoneInput().value, "98765 43210");
  await act(async () => {
    fireEvent.change(screen.getByLabelText("Country code"), { target: { value: "+44" } });
  });
  assert.equal(phoneInput().value, "9876543210");
  await typePhone("12345678901234567890");
  assert.equal(phoneInput().value, "123456789012345");
});

test.skip("AUTH-035: editing the phone field clears a visible error", async () => {
  await mount();
  await typePhone("123");
  await submitContact();
  assert.match(note("kg-contact-note"), /10-digit/);
  await typePhone("1234");
  assert.equal(note("kg-contact-note"), "");
  assert.equal(phoneInput().getAttribute("aria-invalid"), "false");
});

test.skip("AUTH-039: an SMS send failure on the network shows the connection note and stays on the phone step", async () => {
  state.config.body = { mode: "sms", staticCode: null, maintenance: false };
  state.signInWithOtp = async () => ({ error: new TypeError("Failed to fetch") });
  const original = console.error;
  console.error = () => {};
  try {
    await mount();
    await toCodeStepAttempt();
  } finally {
    console.error = original;
  }
  assert.equal(note("kg-contact-note"), "We couldn’t reach sign-in. Check your connection and try again.");
  assert.ok(screen.getByRole("heading", { name: "Unlock your space." }));
});
async function toCodeStepAttempt() {
  await typePhone("9876543210");
  await submitContact();
  await settle();
}

test.skip("AUTH-041: an unreachable config is fetched again on Send; still unreachable shows the connection note", async () => {
  state.configThrows = true;
  await mount();
  await toCodeStepAttempt();
  assert.equal(state.configCalls, 2, "Send re-reads the config instead of trusting the failed first read");
  assert.equal(note("kg-contact-note"), "We couldn’t reach Katalist. Check your connection, then try again.");
});

test.skip("AUTH-041: when the config read recovers on Send, the code step opens", async () => {
  state.configThrows = true;
  await mount();
  state.configThrows = false;
  await toCodeStepAttempt();
  await waitFor(() => screen.getByRole("heading", { name: "Enter the code." }));
});

test.skip("AUTH-042: maintenance shows 'Katalist is being updated. Please try again shortly.' and sends nothing", async () => {
  state.config = { status: 200, body: { mode: "sms", staticCode: null, maintenance: true } };
  await mount();
  await toCodeStepAttempt();
  assert.equal(note("kg-contact-note"), "Katalist is being updated. Please try again shortly.");
  assert.equal(state.signInWithOtpCalls.length, 0);
});

test.skip("AUTH-042: a 503 from login-config is treated as maintenance", async () => {
  state.config = { status: 503, body: { error: "maintenance" } };
  await mount();
  await toCodeStepAttempt();
  assert.equal(note("kg-contact-note"), "Katalist is being updated. Please try again shortly.");
});

test.skip("AUTH-043: while sending, the button reads 'Preparing code', is disabled, and a second submit is ignored", async () => {
  state.config.body = { mode: "sms", staticCode: null, maintenance: false };
  let release;
  state.signInWithOtp = () => new Promise((r) => (release = () => r({ error: null })));
  await mount();
  await typePhone("9876543210");
  await submitContact();
  const button = screen.getByRole("button", { name: "Preparing code" });
  assert.equal(button.disabled, true);
  await submitContact();
  assert.equal(state.signInWithOtpCalls.length, 1);
  await act(async () => {
    release();
    await sleep(0);
  });
  await waitFor(() => screen.getByRole("heading", { name: "Enter the code." }));
});

test.skip("AUTH-044: 'Demo accounts' shows only when demo mode is on; 'Take the tour' links to /welcome", async () => {
  await mount();
  assert.ok(!screen.queryByRole("button", { name: "Demo accounts" }));
  assert.equal(screen.getByRole("link", { name: "Take the tour" }).getAttribute("href"), "/welcome");
  cleanup();
  state.demo = true;
  await mount();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Use mobile number" }));
  });
  assert.ok(screen.getByRole("button", { name: "Demo accounts" }));
});

test.skip("DEMO-001: with demo mode on, /auth opens on 'Pick a seat.' with five personas; choosing one signs in and enters returnTo", async () => {
  state.demo = true;
  await mount("/lists");
  assert.ok(screen.getByRole("heading", { name: "Pick a seat." }));
  const personas = screen.getAllByRole("button").filter((b) => b.className.includes("kg-persona"));
  assert.equal(personas.length, 5);
  await act(async () => {
    fireEvent.click(personas[1]);
  });
  assert.deepEqual(state.demoSignIns, ["arjun"]);
  assert.deepEqual(state.navigations, [{ to: "/lists", replace: true }]);
});

// ── Code entry ──────────────────────────────────────────────────────────────────────────────────

test.skip("AUTH-060: the SMS code step reads 'Enter the code.' / 'Sent to +91 98765 43210.' with Change number and a 30 s resend", async () => {
  state.config.body = { mode: "sms", staticCode: null, maintenance: false };
  await mount();
  await toCodeStep();
  assert.match(document.body.textContent, /Sent to \+91 98765 43210\./);
  assert.ok(screen.getByRole("button", { name: "Change number" }));
  const resend = screen.getByRole("button", { name: /^Resend code in (30|29)s$/ });
  assert.equal(resend.disabled, true);
  assert.ok(!screen.queryByText(/Temporary sign-in code/));
});

test.skip("AUTH-060: the static code step reads 'Signing in as +91 98765 43210.'", async () => {
  await mount();
  await toCodeStep();
  assert.match(document.body.textContent, /Signing in as \+91 98765 43210\./);
});

test.skip("AUTH-062: digits only, capped at 6, and the sixth digit verifies without pressing the button", async () => {
  await mount();
  await toCodeStep();
  await typeCode("4a8b2");
  assert.equal(codeInput().value, "482");
  assert.equal(state.phoneLoginCalls.length, 0);
  await typeCode("4829134567");
  await waitFor(() => assert.equal(state.phoneLoginCalls.length, 1));
  assert.deepEqual(state.phoneLoginCalls[0], { phone: "+919876543210", otp: "482913" });
});

test.skip("AUTH-063: submitting fewer than 6 digits shows 'Enter all 6 digits.' and does not call the server", async () => {
  await mount();
  await toCodeStep();
  await typeCode("482");
  await act(async () => {
    fireEvent.submit(codeInput().closest("form"));
  });
  assert.equal(note("kg-code-note"), "Enter all 6 digits.");
  assert.equal(state.phoneLoginCalls.length, 0);
});

test.skip("AUTH-066: each known phone-login refusal shows the server's own message and keeps the code step", async () => {
  const original = console.error;
  console.error = () => {};
  try {
    await mount();
    await toCodeStep();
    for (const [code, error] of [
      ["wrong_code", "That code did not match. Check it and try again."],
      ["invalid_phone", "Enter a valid mobile number."],
      ["rate_limited", "Too many attempts. Wait a few minutes and try again."],
      ["maintenance", "Katalist is being updated. Please try again shortly."],
      ["disabled", "Sign-in with a code is not available right now."],
    ]) {
      state.phoneLogin = () => ({ status: code === "rate_limited" ? 429 : 400, body: { code, error } });
      await typeCode("111111");
      await settle(30);
      assert.equal(note("kg-code-note"), error, code);
      assert.equal(codeInput().value, "", "the rejected code is cleared");
      assert.ok(screen.getByRole("heading", { name: "Enter the code." }));
    }
  } finally {
    console.error = original;
  }
});

test.skip("AUTH-067: another non-2xx (503 unavailable) shows the server's error text", async () => {
  state.phoneLogin = () => ({ status: 503, body: { code: "unavailable", error: "Sign-in is temporarily unavailable. Try again." } });
  const original = console.error;
  console.error = () => {};
  try {
    await mount();
    await toCodeStep();
    await typeCode("482913");
    await settle(30);
  } finally {
    console.error = original;
  }
  assert.equal(note("kg-code-note"), "Sign-in is temporarily unavailable. Try again.");
});

test.skip("AUTH-068: a 200 without token_hash or properties.hashed_token asks for a new code", async () => {
  state.phoneLogin = () => ({ status: 200, body: { email: "x@example.test" } });
  const original = console.error;
  console.error = () => {};
  try {
    await mount();
    await toCodeStep();
    await typeCode("482913");
    await settle(30);
  } finally {
    console.error = original;
  }
  assert.equal(note("kg-code-note"), "We couldn’t prepare a verification session. Request a new code and try again.");
  assert.equal(state.verifyOtpCalls.length, 0);
});

test.skip("AUTH-065, AUTH-068: properties.hashed_token is accepted as the magic-link hash", async () => {
  state.phoneLogin = () => ({ status: 200, body: { properties: { hashed_token: "hash-2" } } });
  await mount();
  await toCodeStep();
  await typeCode("482913");
  await waitFor(() => assert.deepEqual(state.verifyOtpCalls[0], { token_hash: "hash-2", type: "magiclink" }));
});

test.skip("AUTH-069: an older server's access_token + refresh_token signs in with setSession", async () => {
  state.phoneLogin = () => ({ status: 200, body: { access_token: "tok-new", refresh_token: "ref-1" } });
  await mount();
  await toCodeStep();
  await typeCode("482913");
  await waitFor(() => assert.deepEqual(state.setSessionCalls, [{ access_token: "tok-new", refresh_token: "ref-1" }]));
  assert.equal(state.verifyOtpCalls.length, 0);
  await waitFor(() => screen.getByRole("heading", { name: "You're in." }));
});

test.skip("AUTH-070: a dropped phone-login request says the sign-in server could not be reached", async () => {
  state.phoneLogin = () => new TypeError("Failed to fetch");
  const original = console.error;
  console.error = () => {};
  try {
    await mount();
    await toCodeStep();
    await typeCode("482913");
    await settle(30);
  } finally {
    console.error = original;
  }
  assert.equal(note("kg-code-note"), "Katalist’s sign-in server could not be reached. Check that the app is online and try again.");
});

test.skip("AUTH-070: when SIGNED_IN still arrives after a transport error, the gate continues and drops the connection error", async () => {
  state.phoneLogin = () => new TypeError("Failed to fetch");
  const original = console.error;
  console.error = () => {};
  try {
    await mount("/court");
    await toCodeStep();
    await typeCode("482913");
    await settle(30);
  } finally {
    console.error = original;
  }
  await act(async () => {
    sessionStore.set({ session: { access_token: "tok-late", user: state.user }, loading: false });
  });
  await waitFor(() => assert.deepEqual(state.navigations.at(-1), { to: "/court", replace: true }));
  assert.doesNotMatch(document.body.textContent, /could not be reached/);
});

test.skip("AUTH-071: a second verify while the first is in flight is ignored", async () => {
  let release;
  state.phoneLogin = () => new Promise((r) => (release = () => r({ status: 200, body: { token_hash: "hash-1" } })));
  await mount();
  await toCodeStep();
  await typeCode("482913");
  await act(async () => {
    fireEvent.submit(codeInput().closest("form"));
  });
  await settle();
  assert.equal(state.phoneLoginCalls.length, 1);
  assert.equal(screen.getByRole("button", { name: "Change number" }).disabled, true);
  await act(async () => {
    release();
    await sleep(10);
  });
});

test.skip("AUTH-072: resend is disabled for 30 s, then re-sends the SMS, clears the code and restarts the countdown", async () => {
  state.config.body = { mode: "sms", staticCode: null, maintenance: false };
  await mount();
  await toCodeStep();
  await typeCode("12");
  advanceClock(31_000);
  await settle(1100);
  const resend = screen.getByRole("button", { name: "Resend code" });
  assert.equal(resend.disabled, false);
  await act(async () => {
    fireEvent.click(resend);
  });
  await settle();
  assert.equal(state.signInWithOtpCalls.length, 2);
  assert.equal(codeInput().value, "");
  assert.equal(note("kg-code-note"), "We sent a new code.");
  assert.ok(screen.getByRole("button", { name: /^Resend code in (30|29)s$/ }));
});

test.skip("AUTH-072: a static-mode resend sends no SMS and says the temporary code is shown below", async () => {
  await mount();
  await toCodeStep();
  advanceClock(31_000);
  await settle(1100);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Resend code" }));
  });
  await settle();
  assert.equal(state.signInWithOtpCalls.length, 0);
  assert.equal(note("kg-code-note"), "Your temporary code is shown below.");
});

test.skip("AUTH-073: after 5 minutes the code expires: cells read-only, note, focus on 'Send a new code', which resends", async () => {
  state.config.body = { mode: "sms", staticCode: null, maintenance: false };
  await mount();
  await toCodeStep();
  assert.match(document.body.textContent, /Code expires in (5:00|4:59)/);
  advanceClock(5 * 60_000 + 1000);
  await settle(1100);
  await settle(60);
  assert.match(document.body.textContent, /Code expired/);
  assert.equal(codeInput().readOnly, true);
  assert.equal(note("kg-code-note"), "This code has expired. Send a new code to continue.");
  const cta = screen.getByRole("button", { name: "Send a new code" });
  assert.equal(document.activeElement, cta);
  await act(async () => {
    fireEvent.submit(codeInput().closest("form"));
  });
  await settle();
  assert.equal(state.signInWithOtpCalls.length, 2);
});

test.skip("AUTH-075: Change number returns to the phone step with the code and countdown discarded", async () => {
  await mount();
  await toCodeStep();
  await typeCode("48");
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Change number" }));
  });
  await settle();
  assert.ok(screen.getByRole("heading", { name: "Unlock your space." }));
  assert.equal(phoneInput().value, "98765 43210");
  assert.equal(document.activeElement, phoneInput());
  await submitContact();
  await waitFor(() => screen.getByRole("heading", { name: "Enter the code." }));
  assert.equal(codeInput().value, "");
});

test.skip("AUTH-078: verifying for more than 5 s shows 'Still verifying…'; Change number and Resend stay disabled", async () => {
  let release;
  state.phoneLogin = () => new Promise((r) => (release = () => r({ status: 200, body: { token_hash: "hash-1" } })));
  await mount();
  await toCodeStep();
  await typeCode("482913");
  assert.equal(screen.getByRole("status").textContent, "");
  assert.equal(screen.getByRole("button", { name: "Change number" }).disabled, true);
  assert.equal(screen.getByRole("button", { name: /^Resend code/ }).disabled, true);
  await settle(5100);
  assert.equal(screen.getByRole("status").textContent, "Still verifying…");
  await act(async () => {
    release();
    await sleep(10);
  });
});

test.skip("AUTH-079: verify and success are announced politely; a rejected code vibrates [20,40,20]", async () => {
  const vibrations = [];
  Object.defineProperty(navigator, "vibrate", { configurable: true, value: (p) => (vibrations.push(p), true) });
  const live = () => document.querySelector('.kg-sr-only[aria-live="polite"]').textContent;
  state.phoneLogin = () => ({ status: 401, body: { code: "wrong_code", error: "That code did not match. Check it and try again." } });
  await mount();
  await toCodeStep();
  await typeCode("111111");
  await settle(60);
  assert.ok(vibrations.some((p) => JSON.stringify(p) === "[20,40,20]"));
  state.phoneLogin = () => ({ status: 200, body: { token_hash: "hash-1" } });
  await typeCode("482913");
  await waitFor(() => assert.match(live(), /Code accepted\. Opening your space\.|You're in\. Your space is unlocked\./));
  delete navigator.vibrate;
});

// ── Completion ──────────────────────────────────────────────────────────────────────────────────

test("AUTH-090: a complete profile plays 'You're in.' with the first name, then 'Open Katalist' enters returnTo", async () => {
  await mount("/lists/abc");
  await signInByQr();
  await waitFor(() => screen.getByRole("heading", { name: "You're in." }));
  assert.match(document.body.textContent, /Welcome in, Asha\./);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Open Katalist" }));
  });
  assert.deepEqual(state.navigations, [{ to: "/lists/abc", replace: true }]);
});

test("AUTH-090, AUTH-093: without a click the gate enters returnTo by itself about 1.6 s after unlocking", async () => {
  await mount("/connect/abc");
  await signInByQr();
  // Checked straight after the code resolves: under a busy machine, waiting for the heading first can outlast the 1.6 s timer.
  assert.equal(state.navigations.length, 0, "the gate must not leave immediately");
  await waitFor(() => screen.getByRole("heading", { name: "You're in." }));
  await waitFor(() => assert.deepEqual(state.navigations, [{ to: "/connect/abc", replace: true }]), { timeout: 5000 });
});

test("AUTH-092: a profile read error after sign-in shows the profile note and stays on the gate", async () => {
  state.profileError = { code: "XX000" };
  await mount();
  await signInByQr();
  await settle(60);
  assert.equal(note("kg-note-qr"), "We signed you in, but couldn’t load your profile. Try again.");
  assert.equal(state.navigations.length, 0);
});

test("AUTH-095: a visitor already signed in with a complete profile is sent straight to returnTo with no animation", async () => {
  sessionStore.set({ session: { access_token: "tok-old", user: state.user }, loading: false });
  await mount("/buckets");
  await waitFor(() => assert.deepEqual(state.navigations, [{ to: "/buckets", replace: true }]));
  assert.equal(screen.getByRole("heading", { name: "You're in.", hidden: true }).closest("section").hidden, true);
});

test("AUTH-095: a visitor already signed in with an incomplete profile sees the profile step", async () => {
  state.profile = { display_name: "Katalist User", email: null, phone_e164: null };
  sessionStore.set({ session: { access_token: "tok-old", user: state.user }, loading: false });
  await mount();
  await waitFor(() => screen.getByRole("heading", { name: "One last thing." }));
  assert.equal(state.navigations.length, 0);
});

test("AUTH-096: the identity swap is held from verify until the gate leaves, and a hold is released on unmount", async () => {
  await mount();
  await signInByQr();
  await waitFor(() => screen.getByRole("heading", { name: "You're in." }));
  assert.equal(state.holds, 1);
  assert.equal(state.releases, 0, "still held while 'You're in.' plays");
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Open Katalist" }));
  });
  assert.equal(state.releases, 1);
  assert.ok(peekGateHandoff(), "a handoff is left for the remount");
  cleanup();
  clearGateHandoff();
  resetState();
  let release;
  state.verifyOtp = () => new Promise((r) => (release = () => r({ data: { user: state.user, session: { access_token: "tok-new" } }, error: null })));
  const { unmount } = await mount();
  await signInByQr();
  assert.equal(state.holds, 1);
  unmount();
  assert.equal(state.releases, 1, "unmount mid-verify releases the hold");
  release();
});

test("AUTH-096: a remount within 3 s resumes on the final 'You're in.' frame and enters; an older handoff is ignored", async () => {
  setGateHandoff({ frame: null, welcomeName: "Asha Rao" });
  await mount("/court");
  const welcome = screen.getByRole("heading", { name: "You're in." }).closest("section");
  assert.equal(welcome.hidden, false);
  assert.match(welcome.textContent, /Welcome in, Asha\./);
  assert.deepEqual(state.navigations, [{ to: "/court", replace: true }]);
  assert.equal(peekGateHandoff(), null, "the handoff is consumed");
  setGateHandoff({ frame: null, welcomeName: "Old" });
  advanceClock(3001);
  assert.equal(peekGateHandoff(), null);
});

test("AUTH-097: the profile is read only after getSession() reflects the new session", async () => {
  state.sessionReadyAfter = 3;
  await mount();
  await signInByQr();
  await waitFor(() => screen.getByRole("heading", { name: "You're in." }));
  const firstProfileRead = state.events.indexOf("profile-read");
  const ready = state.events.indexOf("session-ready");
  assert.ok(state.events.filter((e) => e === "session-not-ready").length >= 3);
  assert.ok(ready >= 0 && ready < firstProfileRead, `events: ${state.events.join(",")}`);
});

// ── Profile completion ──────────────────────────────────────────────────────────────────────────

async function toProfileStep(profile = { display_name: "Katalist User", email: "user-919876543210@users.katalist.invalid", phone_e164: null }) {
  state.profile = profile;
  // A static-mode account: placeholder email; Supabase reports the Auth phone without the leading +.
  state.user = { ...state.user, email: "user-919876543210@users.katalist.invalid" };
  await mount("/court");
  await signInByQr();
  await waitFor(() => screen.getByRole("heading", { name: "One last thing." }));
}
const field = (label) => screen.getByLabelText(label);
async function fill(label, value) {
  await act(async () => {
    fireEvent.change(field(label), { target: { value } });
  });
}
async function submitProfile() {
  await act(async () => {
    fireEvent.submit(field("Full name").closest("form"));
  });
  await settle();
}

test("ONB-001: the profile step never prefills 'Katalist User' or a placeholder email, and takes the phone from the Auth user", async () => {
  await toProfileStep();
  assert.equal(field("Full name").value, "");
  assert.equal(field("Email address (optional)").value, "");
  assert.match(field("Mobile number").value, /^\+?919876543210$/);
});

test("ONB-001: a real saved name and email are prefilled", async () => {
  await toProfileStep({ display_name: "Asha Rao", email: "asha@example.test", phone_e164: null });
  assert.equal(field("Full name").value, "Asha Rao");
  assert.equal(field("Email address (optional)").value, "asha@example.test");
});

test("ONB-002: an empty name or one over 100 characters is refused inline and nothing is saved", async () => {
  await toProfileStep();
  await submitProfile();
  assert.equal(document.getElementById("kg-profile-name-hint").textContent, "Enter your name (up to 100 characters).");
  await fill("Full name", "x".repeat(101));
  await submitProfile();
  assert.equal(document.getElementById("kg-profile-name-hint").textContent, "Enter your name (up to 100 characters).");
  assert.equal(state.upserts.length, 0);
});

test("ONB-003: an invalid optional email is refused; an empty email is saved as null", async () => {
  await toProfileStep();
  await fill("Full name", "Asha Rao");
  await fill("Email address (optional)", "asha@");
  await submitProfile();
  assert.equal(document.getElementById("kg-profile-email-hint").textContent, "Enter a valid email address.");
  assert.equal(state.upserts.length, 0);
  await fill("Email address (optional)", "");
  await submitProfile();
  await waitFor(() => assert.equal(state.upserts.length, 1));
  assert.equal(state.upserts[0].row.email, null);
});

test("ONB-004: the web phone field is editable; under 8 digits is refused and a number without + gets the dial code", async () => {
  await toProfileStep();
  await fill("Full name", "Asha Rao");
  await fill("Mobile number", "1234567");
  await submitProfile();
  assert.equal(document.getElementById("kg-profile-phone-hint").textContent, "Enter a valid mobile number.");
  await fill("Mobile number", "98765 43210");
  await submitProfile();
  await waitFor(() => assert.equal(state.upserts.length, 1));
  assert.equal(state.upserts[0].row.phone_e164, "+919876543210");
});

test("ONB-005: valid details upsert {id, display_name, phone_e164, email} on id and unlock the gate", async () => {
  await toProfileStep();
  await fill("Full name", "  Asha   Rao ");
  await fill("Email address (optional)", "Asha@Example.test");
  await submitProfile();
  await waitFor(() => assert.equal(state.upserts.length, 1));
  assert.deepEqual(state.upserts[0], { row: { id: "u1", display_name: "Asha Rao", phone_e164: "+919876543210", email: "asha@example.test" }, opts: { onConflict: "id" } });
  await waitFor(() => screen.getByRole("heading", { name: "You're in." }));
  assert.match(document.body.textContent, /Welcome in, Asha\./);
});

test("ONB-006: if the session changed between verify and save, nothing is written and the person is asked to sign in again", async () => {
  await toProfileStep();
  state.currentUserId = "u-other";
  await fill("Full name", "Asha Rao");
  await submitProfile();
  assert.equal(state.upserts.length, 0);
  assert.equal(note("kg-profile-note"), "Your sign-in session changed. Please sign in again.");
});

test("ONB-007: saveProfile without a profile user id says the sign-in session expired", async () => {
  let api;
  function Probe() {
    api = useOtpSignIn("/");
    return null;
  }
  await act(async () => {
    render(h(Probe));
  });
  await act(async () => {
    api.setFullName("Asha Rao");
    api.setProfilePhone("+919876543210");
  });
  let saved;
  await act(async () => {
    saved = await api.saveProfile();
  });
  assert.equal(saved, false);
  assert.deepEqual(api.note, { text: "Your sign-in session expired. Please sign in again.", error: true });
  assert.equal(state.upserts.length, 0);
});

test("ONB-008: a number that already belongs to another profile gets a readable message, not the raw constraint text", async () => {
  await toProfileStep();
  state.upsertError = { code: "23505", message: 'duplicate key value violates unique constraint "profiles_phone_e164_key"' };
  await fill("Full name", "Asha Rao");
  await submitProfile();
  const text = note("kg-profile-note");
  assert.ok(text.length > 0);
  assert.doesNotMatch(text, /duplicate key|constraint|profiles_phone_e164_key/);
});

test("ONB-009: a failed save shows 'We couldn’t save your profile. Please try again.', keeps the inputs and re-enables Continue", async () => {
  await toProfileStep();
  state.upsertError = { code: "XX000" };
  await fill("Full name", "Asha Rao");
  await submitProfile();
  assert.equal(note("kg-profile-note"), "We couldn’t save your profile. Please try again.");
  assert.equal(field("Full name").value, "Asha Rao");
  assert.equal(screen.getByRole("button", { name: "Continue" }).disabled, false);
});

test("ONB-014: the dial ring lights two segments per finished field (name 2+, phone 8+ digits, valid email)", async () => {
  await toProfileStep();
  state.lit.length = 0;
  await fill("Full name", "As");
  assert.equal(state.lit.at(-1), 4, "name + the prefilled phone");
  await fill("Email address (optional)", "asha@example.test");
  assert.equal(state.lit.at(-1), 6);
  await fill("Mobile number", "123");
  assert.equal(state.lit.at(-1), 4);
});

test("ONB-015: each profile field has a visible label, aria-invalid on error and an attached error/hint id", async () => {
  await toProfileStep();
  await fill("Email address (optional)", "bad");
  await submitProfile();
  for (const [label, id] of [["Full name", "kg-profile-name"], ["Mobile number", "kg-profile-phone"], ["Email address (optional)", "kg-profile-email"]]) {
    const input = field(label);
    assert.equal(input.id, id);
    assert.ok(document.querySelector(`label[for="${id}"]`));
  }
  assert.equal(field("Full name").getAttribute("aria-invalid"), "true");
  assert.equal(field("Full name").getAttribute("aria-describedby"), "kg-profile-name-hint");
  assert.equal(field("Email address (optional)").getAttribute("aria-invalid"), "true");
  assert.equal(document.getElementById(field("Email address (optional)").getAttribute("aria-describedby")).textContent, "Enter a valid email address.");
});

// ── QR sign-in (the only web sign-in, 8 Dec 2026) ───────────────────────────────────────────────

test("QR-WEB-001: /auth shows only the QR code; an approval signs in with the one-time hash and plays 'You're in.'", async () => {
  let polls = 0;
  state.qrPoll = () => (++polls < 2 ? { status: 200, body: { status: "waiting" } } : { status: 200, body: { status: "approved", token_hash: "hash-qr" } });
  await mount("/court");
  assert.equal(screen.queryByLabelText("Phone number"), null, "no phone field on the web");
  assert.ok(screen.getByText(/Sign in on a computer/));
  await signInByQr();
  assert.deepEqual(state.verifyOtpCalls[0], { token_hash: "hash-qr", type: "magiclink" });
  assert.equal(state.qrPolls[0].id, "qr-1");
  assert.ok(state.qrPolls[0].secret.length >= 20, "the browser proves itself with its secret");
  await waitFor(() => screen.getByRole("heading", { name: "You're in." }));
});

test("QR-WEB-002: an expired code is replaced by a new one; after a few, the page waits for 'Show a new code'", async () => {
  state.qrPoll = () => ({ status: 200, body: { status: "expired" } });
  await mount();
  await waitFor(() => screen.getByText("This code expired."), { timeout: 15000 });
  assert.equal(state.qrStarts, 5, "the first code and four automatic refreshes");
  state.qrPoll = () => ({ status: 200, body: { status: "waiting" } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Show a new code" }));
  });
  await waitFor(() => assert.ok(screen.getByAltText(/Sign-in code/)));
  assert.equal(state.qrStarts, 6);
  assert.equal(state.verifyOtpCalls.length, 0);
});
