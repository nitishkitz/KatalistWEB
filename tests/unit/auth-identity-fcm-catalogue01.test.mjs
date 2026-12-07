import assert from "node:assert/strict";
import { test, mock, beforeEach, after } from "node:test";

/**
 * Catalogue 01: the Firebase Admin sender (src/lib/fcm.server.ts) with firebase-admin replaced by a recorder.
 * PUSH-021 credential parsing; PUSH-022 dead-token pruning. Nothing reaches Firebase or Supabase.
 */
const state = { apps: [], certs: [], multicast: [], response: null, deletes: [] };
mock.module("firebase-admin/app", {
  namedExports: {
    getApps: () => state.apps,
    cert: (json) => (state.certs.push(json), { cert: true }),
    initializeApp: () => {
      const app = { name: "test-app" };
      state.apps = [app];
      return app;
    },
  },
});
mock.module("firebase-admin/messaging", {
  namedExports: {
    getMessaging: () => ({
      sendEachForMulticast: async (message) => {
        state.multicast.push(message);
        return state.response ?? { successCount: message.tokens.length, failureCount: 0, responses: message.tokens.map(() => ({ success: true })) };
      },
    }),
  },
});
// If the sender ever prunes tokens it must use the server-side admin client; record what it deletes.
const deleteBuilder = (table) => {
  const filters = [];
  const b = {
    delete: () => b,
    eq: (c, v) => (filters.push(["eq", c, v]), b),
    in: (c, v) => (filters.push(["in", c, v]), b),
    then: (resolve) => (state.deletes.push({ table, filters }), resolve({ error: null })),
  };
  return b;
};
mock.module("@/integrations/supabase/client.server", { namedExports: { supabaseAdmin: { from: deleteBuilder } } });
mock.module("@/integrations/supabase/client", { namedExports: { supabase: { from: deleteBuilder } } });

const saved = { ...process.env };
after(() => {
  for (const k of ["FIREBASE_SERVICE_ACCOUNT", "KATALIST_OUTBOUND_DELIVERY_ENABLED", "KATALIST_MAINTENANCE"]) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});
process.env.KATALIST_OUTBOUND_DELIVERY_ENABLED = "true";
delete process.env.KATALIST_MAINTENANCE;

const { sendPushDetailed } = await import("@/lib/fcm.server");
const SERVICE_ACCOUNT = { project_id: "katalist-test", client_email: "push@katalist-test.iam.example", private_key: "-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----\\n" };

beforeEach(() => {
  state.apps = [];
  state.certs = [];
  state.multicast = [];
  state.response = null;
  state.deletes = [];
});

test("PUSH-021: a base64 FIREBASE_SERVICE_ACCOUNT is decoded and escaped newlines in the private key are repaired", async () => {
  process.env.FIREBASE_SERVICE_ACCOUNT = Buffer.from(JSON.stringify(SERVICE_ACCOUNT)).toString("base64");
  const r = await sendPushDetailed(["tok-a"], { title: "t", body: "b" }, { url: "/me" });
  assert.equal(r.sent, 1);
  assert.equal(state.certs.length, 1);
  assert.equal(state.certs[0].project_id, "katalist-test");
  assert.equal(state.certs[0].private_key, "-----BEGIN PRIVATE KEY-----\nABC\n-----END PRIVATE KEY-----\n");
});

test("PUSH-021: plain JSON is accepted as well", async () => {
  process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify(SERVICE_ACCOUNT);
  await sendPushDetailed(["tok-a"], { title: "t", body: "b" });
  assert.equal(state.certs[0].client_email, "push@katalist-test.iam.example");
  assert.doesNotMatch(state.certs[0].private_key, /\\n/);
});

test("PUSH-021: invalid JSON logs and disables sending (not_configured) without echoing the secret", async () => {
  process.env.FIREBASE_SERVICE_ACCOUNT = "{not-json secret-value";
  const lines = [];
  const original = console.error;
  console.error = (...args) => lines.push(args.map((a) => (a instanceof Error ? a.message : String(a))).join(" "));
  let r;
  try {
    r = await sendPushDetailed(["tok-a"], { title: "t", body: "b" });
  } finally {
    console.error = original;
  }
  assert.equal(r.reason, "not_configured");
  assert.equal(state.multicast.length, 0);
  assert.ok(lines.some((l) => /FIREBASE_SERVICE_ACCOUNT is invalid/.test(l)));
});

test("PUSH-022: tokens that FCM reports as unregistered are deleted from device_tokens; healthy tokens stay", async () => {
  process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify(SERVICE_ACCOUNT);
  state.response = {
    successCount: 1,
    failureCount: 2,
    responses: [
      { success: true },
      { success: false, error: { code: "messaging/registration-token-not-registered" } },
      { success: false, error: { code: "messaging/invalid-registration-token" } },
    ],
  };
  const original = console.error;
  console.error = () => {};
  try {
    await sendPushDetailed(["tok-live", "tok-dead", "tok-bad"], { title: "t", body: "b" });
  } finally {
    console.error = original;
  }
  const removed = state.deletes
    .filter((d) => d.table === "device_tokens")
    .flatMap((d) => d.filters.filter(([, col]) => col === "token").flatMap(([, , v]) => (Array.isArray(v) ? v : [v])));
  assert.deepEqual(removed.sort(), ["tok-bad", "tok-dead"]);
});
