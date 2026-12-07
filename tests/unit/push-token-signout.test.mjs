import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { mock, test } from "node:test";

/** Review 7 Dec 2026 (D3): signing out removes this browser's push token while the session still exists. */
const deletes = [];
let deleteError = null;
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: { from: (table) => ({ delete: () => ({ eq: async (col, value) => { deletes.push([table, col, value]); return { error: deleteError }; } }) }) },
  },
});
mock.module("@/features/calls/autojoin-signal", { namedExports: { requestAutojoin: () => {} } });
mock.module("@/features/calls/call-lobby", { namedExports: { deliverLocalRing: () => false } });
const { unregisterPushToken } = await import("@/features/push/push-registration");

test("removes the remembered token and forgets it", async () => {
  deletes.length = 0;
  localStorage.setItem("katalist.push.token", "tok-1");
  await unregisterPushToken();
  assert.deepEqual(deletes, [["device_tokens", "token", "tok-1"]]);
  assert.equal(localStorage.getItem("katalist.push.token"), null);
});

test("does nothing without a token, and keeps it when the delete fails (retried next sign-out)", async () => {
  deletes.length = 0;
  localStorage.removeItem("katalist.push.token");
  await unregisterPushToken();
  assert.equal(deletes.length, 0);
  localStorage.setItem("katalist.push.token", "tok-2");
  deleteError = { code: "42501", message: "permission denied" };
  await unregisterPushToken();
  assert.equal(localStorage.getItem("katalist.push.token"), "tok-2");
  deleteError = null;
});
