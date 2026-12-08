// The phone can sign this computer out (Linked devices). The browser notices when
// the Auth server says its session is gone and signs out locally; other errors
// (offline, server trouble) never sign anyone out. DEV-LIMIT-WEB-001..003.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

const state = { session: { access_token: "t" }, userError: null, userThrows: false, signOuts: [] };
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      auth: {
        getSession: async () => ({ data: { session: state.session } }),
        getUser: async () => {
          if (state.userThrows) throw new Error("Failed to fetch");
          return { data: { user: state.userError ? null : { id: "u1" } }, error: state.userError };
        },
        signOut: async (opts) => {
          state.signOuts.push(opts);
          return { error: null };
        },
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      },
    },
  },
});
mock.module("@/integrations/supabase/rpcs", { namedExports: { callUngeneratedRpc: async () => ({ data: 0, error: null }) } });
mock.module("@/lib/demo-flag", { namedExports: { demoEnabled: () => false } });
mock.module("@/lib/fixed-otp", { namedExports: { localFixedOtpEnabled: () => false } });
mock.module("@/features/calls/autojoin-signal", { namedExports: { requestAutojoin: () => {} } });
mock.module("@/features/calls/call-lobby", { namedExports: { deliverLocalRing: () => false } });

const { checkSessionStillLive, isSessionGoneError } = await import("@/hooks/useSession");

beforeEach(() => {
  state.session = { access_token: "t" };
  state.userError = null;
  state.userThrows = false;
  state.signOuts = [];
});

test("DEV-LIMIT-WEB-001: a deleted session (session_not_found) signs this browser out locally", async () => {
  state.userError = { status: 403, code: "session_not_found", message: "Session from session_id claim in JWT does not exist" };
  assert.equal(await checkSessionStillLive(), false);
  assert.deepEqual(state.signOuts, [{ scope: "local" }], "local only, so the phone stays signed in");
});

test("DEV-LIMIT-WEB-002: a live session, being offline or another Auth error never signs out", async () => {
  assert.equal(await checkSessionStillLive(), true);
  state.userThrows = true;
  assert.equal(await checkSessionStillLive(), true);
  state.userThrows = false;
  state.userError = { status: 500, message: "Internal error" };
  assert.equal(await checkSessionStillLive(), true);
  state.session = null;
  state.userError = { status: 403, code: "session_not_found" };
  assert.equal(await checkSessionStillLive(), true, "nobody is signed in, nothing to do");
  assert.deepEqual(state.signOuts, []);
});

test("DEV-LIMIT-WEB-003: isSessionGoneError recognises only a missing session", () => {
  assert.equal(isSessionGoneError({ code: "session_not_found" }), true);
  assert.equal(isSessionGoneError({ status: 403, message: "Session from session_id claim in JWT does not exist" }), true);
  assert.equal(isSessionGoneError({ status: 401, message: "Invalid JWT" }), false);
  assert.equal(isSessionGoneError({ status: 0, message: "Failed to fetch" }), false);
  assert.equal(isSessionGoneError(null), false);
});
