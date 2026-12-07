import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, afterEach, beforeEach } from "node:test";
import { createElement as h, Fragment, act } from "react";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 02 (Court and Things), web notification panel Thing detail:
 * THING-002 (a deleted or inaccessible Thing shows the unavailable copy
 * with Try again) and THING-004 ("Loading Thing…" while the detail loads).
 * The real NotificationBell runs; the notification feed, targets, Thing
 * read, router and the detail body are scripted. Popover and Dialog are
 * rendered inline so the flow can be driven in jsdom.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const THING_ID = "44444444-4444-4444-8444-444444444444";
const state = { thingRead: { thing: null, isLoading: false }, refetches: 0, requested: [], details: [] };
const reset = () => Object.assign(state, { thingRead: { thing: null, isLoading: false }, refetches: 0, requested: [], details: [] });

mock.module("sonner", { namedExports: { toast: Object.assign(() => {}, { success() {}, error() {}, info() {} }), Toaster: () => null } });
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ user: { id: "profile-me" } }), getStoredDemoSession: () => null, DEMO_PERSONAS: [] } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: () => null } });
mock.module("@tanstack/react-router", { namedExports: { useNavigate: () => async () => {} } });
mock.module("@/features/catchup/catchup-entry", { namedExports: { requestCatchupOpen: () => {} } });
mock.module("@/features/people/use-assignable", { namedExports: { useAssignablePeople: () => [] } });
mock.module("@/features/things/rpc", { namedExports: { rpcCatchAndStart: async () => {}, rpcReassignThing: async () => {} } });
mock.module("@/features/notifications/use-notifications", {
  namedExports: {
    useNotifications: () => ({
      items: [{
        id: "n-1", kind: "thing_comment", title: "New comment", body: "Ravi commented", thingId: THING_ID,
        listId: null, actorId: null, read: true, createdAt: "2026-12-06T10:00:00.000Z", preview: null,
      }],
      unreadCount: 0, unread: false, isLoading: false, error: null, hasMore: false, loadingMore: false,
      retry: async () => {}, loadMore: async () => {}, preview: false,
      markOne: { mutate: () => {}, isPending: false }, markAll: { mutate: () => {}, isPending: false },
    }),
  },
});
mock.module("@/features/notifications/use-notification-targets", {
  namedExports: { useNotificationTargets: () => ({ things: [], lists: [], ready: true, actorId: "actor-me", error: null, retry: async () => {} }) },
});
mock.module("@/features/things/use-thing", {
  namedExports: {
    useThing: (id) => {
      state.requested.push(id);
      return id ? { ...state.thingRead, refetch: async () => { state.refetches += 1; } } : { thing: null, isLoading: false, refetch: async () => {} };
    },
  },
});
mock.module("@/features/things/ThingDetailContent", {
  namedExports: { ThingDetailContent: ({ initialThing }) => { state.details.push(initialThing?.id); return h("div", { "data-testid": "thing-detail" }, initialThing?.title); } },
});
const passthrough = ({ children }) => h(Fragment, null, children);
mock.module("@/components/ui/popover", {
  namedExports: { Popover: passthrough, PopoverTrigger: passthrough, PopoverContent: ({ children }) => h("div", null, children), PopoverAnchor: passthrough },
});
mock.module("@/components/ui/dialog", {
  namedExports: {
    Dialog: ({ open, children }) => (open ? h(Fragment, null, children) : null),
    DialogContent: ({ children }) => h("div", { role: "dialog" }, children),
    DialogTitle: ({ children }) => h("h2", null, children),
    DialogDescription: ({ children }) => h("p", null, children),
  },
});

const { NotificationBell } = await import("@/features/notifications/NotificationPanel");

async function openThingFromNotification() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  await act(async () => { render(h(QueryClientProvider, { client: qc }, h(NotificationBell))); });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /View Thing/ })); });
}

beforeEach(reset);
afterEach(cleanup);

test("THING-002: a deleted or inaccessible Thing opened from a notification shows the unavailable copy", async () => {
  state.thingRead = { thing: null, isLoading: false };
  await openThingFromNotification();
  assert.ok(state.requested.includes(THING_ID), "the panel read the notification's Thing");
  assert.ok(screen.getByText("This Thing is no longer available or couldn't be loaded."));
  assert.equal(screen.queryByTestId("thing-detail"), null, "no detail body for a missing Thing");
});

test("THING-002: Try again on the unavailable Thing re-reads it", async () => {
  state.thingRead = { thing: null, isLoading: false };
  await openThingFromNotification();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
  assert.equal(state.refetches, 1);
});

test("THING-004: while the Thing loads the notification panel shows \"Loading Thing…\"", async () => {
  state.thingRead = { thing: null, isLoading: true };
  await openThingFromNotification();
  const status = screen.getByRole("status");
  assert.equal(status.textContent, "Loading Thing…");
  assert.equal(screen.queryByText("This Thing is no longer available or couldn't be loaded."), null, "no unavailable copy while loading");
});

test("THING-004: once loaded the Thing detail replaces the loading state", async () => {
  state.thingRead = { thing: { id: THING_ID, title: "Send the audit pack" }, isLoading: false };
  await openThingFromNotification();
  assert.equal(screen.queryByText("Loading Thing…"), null);
  assert.ok(screen.getByTestId("thing-detail"));
  assert.deepEqual([...new Set(state.details)], [THING_ID]);
});
