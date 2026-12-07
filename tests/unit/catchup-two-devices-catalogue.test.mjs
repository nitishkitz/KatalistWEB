import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createElement as h } from "react";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createCatchupReceiptsFake } from "../support/catchup-receipts-fake.mjs";

/**
 * Catalogue 02, CUP-021: acting on the same Catch Up moment from two
 * devices. Two independent React trees, each with its own QueryClient (a
 * separate device and cache), run the real useCatchup and the real
 * CatchUpStack for the same person against one shared fake backend
 * (tests/support/catchup-receipts-fake.mjs).
 *
 * The receipt store's own once-only rule is the SQL's, asserted in
 * tests/unit/backend/court-catchup.test.mjs (CUP-003); this file checks the
 * client side: the second device sees the moment as unavailable, does not
 * act on it again, and the person ends up with a single receipt.
 */

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const PROFILE = "profile-me";
const ME = "actor-me";

const thing = {
  id: "thing-1",
  title: "Approve the invoice",
  context: "work",
  workStatus: "not_started",
  acknowledgement: "waiting_for_catch",
  personalPace: null,
  ownerImportance: "next",
  assignee: { id: ME, name: "Maya Me", initials: "MM", avatarUrl: null },
  owner: { id: "actor-owner", name: "Olivia Owner", initials: "OO", avatarUrl: null },
  creator: { id: "actor-owner", name: "Olivia Owner", initials: "OO", avatarUrl: null },
  listName: "Standalone",
  dueAt: null,
  commentCount: 0,
  attachmentCount: 0,
  files: [],
  description: null,
};

const fake = createCatchupReceiptsFake({
  profileId: PROFILE,
  actorId: ME,
  things: [thing],
  moments: [
    {
      moment_key: "nudge:thing-1",
      kind: "nudge",
      thing_id: "thing-1",
      occurred_at: new Date().toISOString(),
      actor_id: null,
      reason: "waiting_for_catch",
    },
  ],
});

mock.module("@/integrations/supabase/client", { namedExports: { supabase: fake.supabase } });

const SESSION = { access_token: "token", user: { id: PROFILE, app_metadata: { provider: "phone" } } };
mock.module("@/hooks/useSession", {
  namedExports: {
    useSession: () => ({ session: SESSION, user: SESSION.user, loading: false }),
    getStoredDemoSession: () => null,
    DEMO_PERSONAS: [],
    signInAsDemo: () => {},
    signOutAll: async () => {},
  },
});
mock.module("@/features/context/use-app-context", {
  namedExports: { useAppContext: () => ({ context: "work", setContext: () => {} }) },
});
mock.module("@/features/things/map-thing-rows", {
  namedExports: {
    mapDbThingRows: async (rows) => rows,
    THING_OVERVIEW_COLUMNS: "*",
    THING_COLUMNS: "*",
  },
});
mock.module("@/features/people/resolve-actors", {
  namedExports: { resolveActorPeople: async () => new Map() },
});

const actions = [];
mock.module("@/features/things/run-thing-action", {
  namedExports: {
    runThingAction: async (_qc, request) => {
      actions.push(request);
      return { status: "performed" };
    },
  },
});
mock.module("@/features/doorman/use-doorman", {
  namedExports: {
    useDoorman: () => ({ dismiss: { mutateAsync: async () => {} } }),
    isDoormanEnabled: () => false,
  },
});
mock.module("@/features/things/ThingDetailContent", {
  namedExports: { ThingDetailContent: () => null },
});

const { useCatchup } = await import("@/features/catchup/use-catchup");
const { CatchUpStack } = await import("@/features/catchup/CatchUpStack");

function Device() {
  const catchup = useCatchup();
  if (!catchup.hasFetchedOnce) return h("p", null, "loading");
  return h(CatchUpStack, {
    moments: catchup.moments,
    myActorId: ME,
    surfaceMoment: catchup.surfaceMoment,
    onOpenThing: () => {},
    onClose: () => {},
    onRefresh: catchup.refresh,
  });
}

const clients = [];
function mountDevice() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { gcTime: 0 } } });
  clients.push(qc);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const view = render(h(QueryClientProvider, { client: qc }, h(Device)), { container: host });
  return { qc, view, screen: within(host) };
}

async function settle() {
  await act(async () => {
    for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

afterEach(() => {
  cleanup();
  for (const qc of clients.splice(0)) qc.clear();
});

test("CUP-021: acting on a moment on one device leaves it unavailable on the other, with one receipt and no second action", async () => {
  const phone = mountDevice();
  const laptop = mountDevice();
  await settle();

  // Both devices start with the same live moment.
  assert.ok(phone.screen.getByText("Catch & Start"));
  assert.ok(laptop.screen.getByText("Catch & Start"));

  // Device 1 acts on it.
  fake.as("phone");
  await act(async () => fireEvent.click(phone.screen.getByText("Catch & Start")));
  await settle();
  assert.equal(actions.length, 1, "the phone ran the action once");
  assert.equal(fake.surfaceCalls("phone").length, 1, "the phone recorded its receipt");

  // Device 2 refreshes (as on focus or the Refresh control) and finds it gone.
  fake.as("laptop");
  await act(async () => {
    await laptop.qc.invalidateQueries({ queryKey: ["catchup"] });
  });
  await settle();

  assert.ok(laptop.screen.getByText(/no longer available/i), "the laptop shows the moment as unavailable");
  assert.equal(laptop.screen.queryAllByText("Catch & Start").length, 0, "the laptop offers no action on it");
  assert.equal(actions.length, 1, "no second action ran");
  assert.equal(fake.surfaceCalls("laptop").length, 0, "the laptop did not record a second receipt");
  assert.deepEqual(
    fake.receipts().map((r) => r.momentKey),
    ["nudge:thing-1"],
    "exactly one receipt for the person",
  );
});
