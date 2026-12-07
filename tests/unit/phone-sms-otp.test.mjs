import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { after, afterEach, mock, test } from "node:test";
import { act } from "react";
import { cleanup, renderHook, waitFor } from "@testing-library/react";

/**
 * Security behaviour of phone sign-in (converted from a source-grep test in
 * the 7 Dec review). The browser never decides whether a code is right:
 * - SMS mode sends and verifies through Supabase Auth;
 * - temporary static mode posts the code to the server, which alone judges
 *   it, even when the typed code equals the code shown on screen;
 * - the fixed test code is never available in a production build.
 */

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let loginConfig = { mode: "sms", staticCode: null };
let phoneLoginReply = { status: 401, body: { code: "wrong_code", error: "That code is not right." } };
const fetchCalls = [];
globalThis.fetch = async (url, init) => {
  fetchCalls.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : null });
  if (String(url).includes("/api/auth/login-config")) return new Response(JSON.stringify(loginConfig), { status: 200 });
  if (String(url).includes("/api/auth/phone-login")) {
    return new Response(JSON.stringify(phoneLoginReply.body), { status: phoneLoginReply.status });
  }
  throw new Error(`unexpected fetch ${url}`);
};

const authCalls = [];
let verifyResult = { data: { user: null, session: null }, error: { message: "Token has expired or is invalid", status: 403 } };
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      auth: {
        signInWithOtp: async (args) => {
          authCalls.push(["signInWithOtp", args]);
          return { error: null };
        },
        verifyOtp: async (args) => {
          authCalls.push(["verifyOtp", args]);
          return verifyResult;
        },
        setSession: async (args) => {
          authCalls.push(["setSession", args]);
          return { data: { session: null }, error: null };
        },
        getSession: async () => ({ data: { session: null } }),
        getUser: async () => ({ data: { user: null } }),
      },
    },
  },
});
mock.module("@tanstack/react-router", { namedExports: { useNavigate: () => () => {} } });
mock.module("@/hooks/useSession", {
  namedExports: { useSession: () => ({ session: null, loading: true }), signInAsDemo: () => {}, DEMO_PERSONAS: [] },
});
mock.module("@/lib/session-mode", { namedExports: { demoEnabled: () => false } });
mock.module("@/features/people/directory", { namedExports: { useAvatarUrl: () => null } });

const { useOtpSignIn } = await import("../../src/features/auth/use-otp-sign-in.ts");
const { localFixedOtp, smsOtpEnabled } = await import("@/lib/fixed-otp");

function reset() {
  fetchCalls.length = 0;
  authCalls.length = 0;
}

// Unmount after every test: a sent code starts the resend countdown
// interval, which would otherwise keep the test process alive.
afterEach(() => cleanup());
after(() => cleanup());

async function signInHook() {
  const hook = renderHook(() => useOtpSignIn("/"));
  await waitFor(() => assert.ok(fetchCalls.some((call) => call.url.includes("login-config"))));
  await act(async () => hook.result.current.setPhone("98765 43210"));
  return hook;
}

test("SMS mode sends and verifies through Supabase, and a wrong code is rejected by Supabase", async () => {
  reset();
  loginConfig = { mode: "sms", staticCode: null };
  const { result } = await signInHook();
  await act(async () => assert.equal(await result.current.sendCode(), true));
  let outcome;
  await act(async () => { outcome = await result.current.verifyCode("000000"); });
  assert.equal(outcome, "rejected");
  assert.deepEqual(authCalls, [
    ["signInWithOtp", { phone: "+919876543210", options: { shouldCreateUser: true } }],
    ["verifyOtp", { phone: "+919876543210", token: "000000", type: "sms" }],
  ]);
  assert.ok(!fetchCalls.some((call) => call.url.includes("/api/auth/phone-login")), "SMS mode never uses the static endpoint");
  assert.equal(result.current.testOtp, null, "no code is shown in SMS mode");
});

test("static mode sends no SMS and lets the server reject even the code shown on screen", async () => {
  reset();
  loginConfig = { mode: "static", staticCode: "123456" };
  phoneLoginReply = { status: 401, body: { code: "wrong_code", error: "That code is not right." } };
  const { result } = await signInHook();
  await act(async () => assert.equal(await result.current.sendCode(), true));
  assert.equal(result.current.testOtp, "123456");
  let outcome;
  await act(async () => { outcome = await result.current.verifyCode("123456"); });
  assert.equal(outcome, "rejected", "the server's verdict wins over the displayed code");
  assert.deepEqual(fetchCalls.find((call) => call.url.includes("/api/auth/phone-login")).body, { phone: "+919876543210", otp: "123456" });
  assert.deepEqual(authCalls, [], "no SMS and no client-side session in static mode");
  assert.equal(result.current.note.text, "That code is not right.");
});

test("the fixed test code is never available in a production build", () => {
  const saved = globalThis.__KATALIST_TEST_ENV__;
  try {
    globalThis.__KATALIST_TEST_ENV__ = { VITE_KATALIST_ENV: "production", VITE_KATALIST_FIXED_OTP: "111111" };
    assert.equal(localFixedOtp(), null);
    globalThis.__KATALIST_TEST_ENV__ = { PROD: true, VITE_KATALIST_FIXED_OTP: "111111" };
    assert.equal(localFixedOtp(), null, "a production bundle without a test environment label");
    globalThis.__KATALIST_TEST_ENV__ = { PROD: true, VITE_KATALIST_ENV: "uat", VITE_KATALIST_FIXED_OTP: "111111" };
    assert.equal(localFixedOtp(), "111111", "UAT builds may opt in");
    globalThis.__KATALIST_TEST_ENV__ = { VITE_KATALIST_ENV: "development", VITE_KATALIST_FIXED_OTP: "12345" };
    assert.equal(localFixedOtp(), null, "only a six-digit value is accepted");
    globalThis.__KATALIST_TEST_ENV__ = { VITE_KATALIST_PHONE_AUTH: "sms" };
    assert.equal(smsOtpEnabled(), true);
  } finally {
    globalThis.__KATALIST_TEST_ENV__ = saved;
  }
});
