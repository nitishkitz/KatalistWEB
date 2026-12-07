import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach } from "node:test";

/**
 * Catalogue 01: web push registration (src/features/push/push-registration.ts) with Firebase, the service
 * worker, Notification and Supabase replaced by recorders. PUSH-002/003/004 registration, PUSH-008/009
 * foreground messages, NOTIF-005 (web) sendTestPush.
 */
const state = {
  supported: true,
  permission: "granted",
  token: "tok-web-1",
  tokenGate: null,
  upserts: [],
  upsertError: null,
  shown: [],
  onMessage: null,
  rings: [],
  ringShown: false,
  toasts: [],
  autojoins: [],
  session: { access_token: "jwt-1" },
};
mock.module("firebase/app", { namedExports: { initializeApp: () => ({ app: 1 }), getApps: () => [] } });
mock.module("firebase/messaging", {
  namedExports: {
    isSupported: async () => state.supported,
    getMessaging: () => ({ messaging: 1 }),
    getToken: async (_m, opts) => {
      state.tokenOpts = opts;
      if (state.tokenGate) await state.tokenGate;
      return state.token;
    },
    onMessage: (_m, cb) => {
      state.onMessage = cb;
      return () => {
        state.onMessage = null;
      };
    },
  },
});
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      from: (table) => ({
        upsert: async (row, opts) => (state.upserts.push({ table, row, opts }), { error: state.upsertError }),
        delete: () => ({ eq: async () => ({ error: null }) }),
      }),
      auth: { getSession: async () => ({ data: { session: state.session } }) },
    },
  },
});
mock.module("@/features/calls/autojoin-signal", { namedExports: { requestAutojoin: (id) => state.autojoins.push(id) } });
mock.module("@/features/calls/call-lobby", { namedExports: { deliverLocalRing: (r) => (state.rings.push(r), state.ringShown) } });
const toastFn = (title, opts) => state.toasts.push({ title, opts });
toastFn.success = (m) => state.toasts.push({ title: m, kind: "success" });
toastFn.error = (m) => state.toasts.push({ title: m, kind: "error" });
mock.module("sonner", { namedExports: { toast: toastFn } });

globalThis.sessionStorage = window.sessionStorage;
const registration = { showNotification: async (title, opts) => state.shown.push({ title, opts }) };
const swCalls = [];
function installBrowserPush() {
  const notification = { get permission() { return state.permission; }, requestPermission: async () => state.permission };
  window.Notification = notification;
  globalThis.Notification = notification;
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { register: async (url) => (swCalls.push(url), registration), ready: Promise.resolve(registration) },
  });
}
function removeBrowserPush() {
  delete window.Notification;
  delete globalThis.Notification;
  delete navigator.serviceWorker;
}

const { registerPushForUser, disposePushForUser, sendTestPush } = await import("@/features/push/push-registration");

beforeEach(() => {
  Object.assign(state, { supported: true, permission: "granted", token: "tok-web-1", tokenGate: null, upserts: [], upsertError: null, shown: [], rings: [], ringShown: false, toasts: [], autojoins: [], session: { access_token: "jwt-1" } });
  swCalls.length = 0;
  localStorage.clear();
  sessionStorage.clear();
  installBrowserPush();
});

test("PUSH-002: without Notification or a service worker, registration returns 'unsupported' and saves nothing", async () => {
  removeBrowserPush();
  assert.deepEqual(await registerPushForUser("u1", () => {}), { ok: false, reason: "unsupported" });
  assert.equal(state.upserts.length, 0);
});

test("PUSH-002: when Firebase isSupported() is false, registration returns 'unsupported'", async () => {
  state.supported = false;
  assert.deepEqual(await registerPushForUser("u1", () => {}), { ok: false, reason: "unsupported" });
  assert.equal(swCalls.length, 0);
});

test("PUSH-002: a denied prompt returns 'denied' and saves no token", async () => {
  state.permission = "denied";
  assert.deepEqual(await registerPushForUser("u1", () => {}), { ok: false, reason: "denied" });
  assert.equal(state.upserts.length, 0);
});

test("PUSH-002: a granted browser registers /firebase-messaging-sw.js, gets a VAPID token, upserts it on token and remembers it", async () => {
  assert.deepEqual(await registerPushForUser("u1", () => {}), { ok: true });
  assert.deepEqual(swCalls, ["/firebase-messaging-sw.js"]);
  assert.equal(typeof state.tokenOpts.vapidKey, "string");
  assert.equal(state.tokenOpts.serviceWorkerRegistration, registration);
  assert.deepEqual(state.upserts, [{ table: "device_tokens", row: { profile_id: "u1", token: "tok-web-1" }, opts: { onConflict: "token" } }]);
  assert.equal(localStorage.getItem("katalist.push.token"), "tok-web-1");
});

test("PUSH-003: a device_tokens upsert error returns 'error', logs the reason and does not remember the token", async () => {
  state.upsertError = { code: "42501", message: "new row violates row-level security policy" };
  const lines = [];
  const original = console.error;
  console.error = (...args) => lines.push(String(args[0]));
  let r;
  try {
    r = await registerPushForUser("u1", () => {});
  } finally {
    console.error = original;
  }
  assert.deepEqual(r, { ok: false, reason: "error" });
  assert.ok(lines.some((l) => l.includes("[push] Could not save this browser's notification token")));
  assert.equal(localStorage.getItem("katalist.push.token"), null);
});

test("PUSH-004: a registration superseded by sign-out (disposePushForUser) before the token arrives never writes a token for the old account", async () => {
  let release;
  state.tokenGate = new Promise((r) => (release = r));
  const pending = registerPushForUser("u-old", () => {});
  await new Promise((r) => setTimeout(r, 5));
  disposePushForUser("u-old");
  release();
  const r = await pending;
  assert.equal(r.ok, false);
  assert.deepEqual(state.upserts, [], "no device_tokens row may be written after the account signed out");
  assert.equal(localStorage.getItem("katalist.push.token"), null);
});

async function registered(navigate = () => {}) {
  assert.deepEqual(await registerPushForUser("u1", navigate), { ok: true });
  assert.equal(typeof state.onMessage, "function");
  return state.onMessage;
}

test("PUSH-008: a foreground message shows a system notification through the worker and a toast", async () => {
  const deliver = await registered();
  deliver({ notification: { title: "Asha caught it", body: "Clinic rollout" }, data: { url: "/?thing=t1" } });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(state.shown.length, 1);
  assert.equal(state.shown[0].title, "Asha caught it");
  assert.equal(state.shown[0].opts.body, "Clinic rollout");
  assert.deepEqual(state.shown[0].opts.data, { url: "/?thing=t1" });
  assert.deepEqual(state.toasts.at(-1), { title: "Asha caught it", opts: { description: "Clinic rollout" } });
});

test("PUSH-008: a message without title or body falls back to 'Katalist' and ''", async () => {
  const deliver = await registered();
  deliver({ data: {} });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(state.shown[0].title, "Katalist");
  assert.equal(state.shown[0].opts.body, "");
});

test("PUSH-009: a foreground incoming_call shown as a ring card shows no toast or system notification", async () => {
  state.ringShown = true;
  const deliver = await registered();
  deliver({ notification: { title: "Call", body: "Riya started a call" }, data: { kind: "incoming_call", listId: "L1", callType: "video" } });
  assert.equal(state.rings.length, 1);
  assert.equal(state.rings[0].listId, "L1");
  assert.equal(state.rings[0].fromName, "Riya");
  assert.equal(state.rings[0].callType, "video");
  assert.equal(state.toasts.length, 0);
  assert.equal(state.shown.length, 0);
});

test("PUSH-009: without a ring card, a 30-second Join toast opens a hub call with ?call=1 and arms autojoin", async () => {
  const navigations = [];
  const deliver = await registered((n) => navigations.push(n));
  deliver({ notification: { title: "Call", body: "Riya started a call" }, data: { kind: "incoming_call", listId: "C9", hub: "1" } });
  const t = state.toasts.at(-1);
  assert.equal(t.opts.duration, 30000);
  assert.equal(t.opts.action.label, "Join");
  t.opts.action.onClick();
  assert.equal(sessionStorage.getItem("katalist.autojoin.C9"), "1");
  assert.deepEqual(state.autojoins, ["C9"]);
  assert.deepEqual(navigations, [{ to: "/team/$conversationId", params: { conversationId: "C9" }, search: { call: "1" } }]);
});

test("PUSH-009: Join for a List call opens /lists/$listId", async () => {
  const navigations = [];
  const deliver = await registered((n) => navigations.push(n));
  deliver({ data: { kind: "incoming_call", listId: "L2", title: "Call", body: "x" } });
  state.toasts.at(-1).opts.action.onClick();
  assert.deepEqual(navigations, [{ to: "/lists/$listId", params: { listId: "L2" } }]);
});

test("NOTIF-005: sendTestPush posts with the bearer token; success is ok, a server error is shown, no session asks to sign in", async () => {
  const realFetch = globalThis.fetch;
  const calls = [];
  try {
    globalThis.fetch = async (url, init) => (calls.push([url, init.headers.authorization]), new Response(JSON.stringify({ sent: 1, attempted: 1 }), { status: 200 }));
    assert.deepEqual(await sendTestPush(), { ok: true });
    assert.deepEqual(calls, [["/api/push/test", "Bearer jwt-1"]]);
    globalThis.fetch = async () => new Response(JSON.stringify({ error: "Push delivery is not configured on the server." }), { status: 503 });
    assert.deepEqual(await sendTestPush(), { ok: false, message: "Push delivery is not configured on the server." });
    globalThis.fetch = async () => {
      throw new TypeError("fetch failed");
    };
    assert.deepEqual(await sendTestPush(), { ok: false, message: "The notification test could not reach the server." });
    state.session = null;
    assert.deepEqual(await sendTestPush(), { ok: false, message: "Sign in again, then retry." });
  } finally {
    globalThis.fetch = realFetch;
  }
});
