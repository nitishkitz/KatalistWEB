import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, act } from "react";
import { render, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 01: the real useUpdateProfile mutation (PROF-006 web, PROF-014 demo guard) and the device-wide
 * font and motion preferences (SET-043). Supabase and the session hook are recorders.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
// The preference hooks broadcast with `new Event(...)`; jsdom only accepts its own Event class.
globalThis.Event = window.Event;
const state = { user: { id: "u1", app_metadata: {} }, updates: [], updateError: null };
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ user: state.user, session: { user: state.user } }) } });
mock.module("@/features/people/directory", { namedExports: { fetchProfileIdentities: async () => [], matchProfile: () => null } });
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      from: (table) => ({
        update: (patch) => ({ eq: async (col, val) => (state.updates.push({ table, patch, where: [col, val] }), { error: state.updateError }) }),
      }),
    },
  },
});
const { useUpdateProfile } = await import("@/features/me/use-profile");
const font = await import("@/hooks/use-font-preference");
const motion = await import("@/hooks/use-motion-preference");

let qc;
let invalidated;
async function hook() {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false, gcTime: 0 } } });
  invalidated = [];
  const original = qc.invalidateQueries.bind(qc);
  qc.invalidateQueries = (f) => (invalidated.push(JSON.stringify(f?.queryKey)), original(f));
  let api;
  function Probe() {
    api = useUpdateProfile();
    return null;
  }
  await act(async () => {
    render(h(QueryClientProvider, { client: qc }, h(Probe)));
  });
  return () => api;
}
beforeEach(() => {
  state.user = { id: "u1", app_metadata: {} };
  state.updates = [];
  state.updateError = null;
  localStorage.clear();
});
afterEach(() => cleanup());

test("PROF-006: saving name and occupation updates the caller's profiles row and refreshes profile, directory, Court and Lists", async () => {
  const api = await hook();
  await act(async () => {
    await api().mutateAsync({ display_name: "Asha Rao", occupation: null });
  });
  assert.deepEqual(state.updates, [{ table: "profiles", patch: { display_name: "Asha Rao", occupation: null }, where: ["id", "u1"] }]);
  for (const key of [["profile", "u1"], ["profile-directory"], ["assignable-people"], ["team-members"], ["court"], ["lists"]]) {
    assert.ok(invalidated.includes(JSON.stringify(key)), `invalidates ${JSON.stringify(key)}`);
  }
});

test("PROF-006: a failed update rejects with the server error and refreshes nothing", async () => {
  state.updateError = { message: "permission denied for table profiles" };
  const api = await hook();
  await act(async () => {
    await assert.rejects(api().mutateAsync({ display_name: "Asha" }), (e) => e.message === "permission denied for table profiles");
  });
  assert.equal(invalidated.length, 0);
});

test("PROF-014: in a demo session a direct profile mutation throws the demo-only message and writes nothing", async () => {
  state.user = { id: "demo-priya", app_metadata: { provider: "demo" } };
  const api = await hook();
  await act(async () => {
    await assert.rejects(api().mutateAsync({ display_name: "Priya" }), /demo-only and aren’t saved to a live profile/);
  });
  assert.equal(state.updates.length, 0);
});

test("SET-043: font and reduced-motion choices are stored per device: a second account on the same browser inherits them", async () => {
  // Account A chooses Inter and reduced motion.
  font.setFontPreference("inter");
  motion.setStoredMotionPreference(true);
  // Account B signs in on the same browser: nothing in the keys is account-scoped.
  state.user = { id: "u2", app_metadata: {} };
  assert.equal(font.readFontPreference(), "inter");
  assert.equal(motion.getStoredMotionPreference(), true);
  assert.equal(localStorage.getItem(font.FONT_PREFERENCE_KEY), "inter");
  assert.equal(document.documentElement.getAttribute("data-katalist-font"), "inter");
  // Choosing the default removes the stored key and the attribute.
  font.setFontPreference(font.DEFAULT_FONT);
  assert.equal(localStorage.getItem(font.FONT_PREFERENCE_KEY), null);
  assert.ok(!document.documentElement.hasAttribute("data-katalist-font"));
});
