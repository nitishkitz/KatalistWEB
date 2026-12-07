import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h } from "react";
import { act } from "react";
import { render, renderHook, cleanup, waitFor, fireEvent, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Comment notifications carry the comment in payload.preview (migration
 * 20261207100000). The inbox reads payload and shows the preview under
 * the Thing title; a database without the payload column still loads the
 * inbox, just without previews.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.Element ??= window.Element;
globalThis.Node ??= window.Node;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const selects = [];
let respond = () => ({ data: [], error: null });
mock.module("@/integrations/supabase/client", {
  namedExports: { supabase: {
    from: () => {
      const call = {};
      const b = {
        select: (cols) => { call.select = cols; selects.push(cols); return b; },
        order: () => b, limit: () => b, or: () => b,
        abortSignal: async () => respond(call),
      };
      return b;
    },
    rpc: async () => ({ data: 0, error: null }),
  } },
});
mock.module("@/hooks/useSession", {
  namedExports: { useSession: () => ({ session: { access_token: "t" }, user: { id: "me" } }), DEMO_PERSONAS: [], getStoredDemoSession: () => null },
});
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => false, isPreviewMode: () => false, demoEnabled: false } });

const { useNotifications, notificationSchema } = await import("@/features/notifications/use-notifications");
const { notificationPreview } = await import("@/features/notifications/notification-model");

function row(extra = {}) {
  return {
    id: "n1", title: "New comment on a Thing", body: "Fix the login bug", read_at: null, created_at: "2026-12-07T10:00:00Z",
    kind: "thing_comment", thing_id: "t1", list_id: null, actor_id: "a1", ...extra,
  };
}

function wrapper({ children }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return h(QueryClientProvider, { client: qc }, children);
}

beforeEach(() => { selects.length = 0; notificationSchema.payload = true; });
afterEach(() => cleanup());

test("the preview is the trimmed payload text, or nothing", () => {
  assert.equal(notificationPreview({ comment_id: "c1", preview: "  Looks good  " }), "Looks good");
  assert.equal(notificationPreview({ preview: "   " }), null);
  assert.equal(notificationPreview({}), null);
  assert.equal(notificationPreview(null), null);
  assert.equal(notificationPreview(["preview"]), null);
  assert.equal(notificationPreview({ preview: 3 }), null);
});

test("the inbox reads payload and carries the comment preview", async () => {
  respond = () => ({ data: [row({ payload: { comment_id: "c1", preview: "Can you check staging?" } })], error: null });
  const { result } = renderHook(() => useNotifications(), { wrapper });
  await waitFor(() => assert.equal(result.current.items.length, 1));
  assert.match(selects[0], /payload/);
  assert.equal(result.current.items[0].preview, "Can you check staging?");
  assert.equal(result.current.items[0].body, "Fix the login bug", "body keeps the Thing title");
});

test("without the payload column the inbox loads again without previews", async () => {
  respond = (call) => call.select.includes("payload")
    ? { data: null, error: { code: "42703", message: "column notifications.payload does not exist" } }
    : { data: [row()], error: null };
  const { result } = renderHook(() => useNotifications(), { wrapper });
  await waitFor(() => assert.equal(result.current.items.length, 1));
  assert.equal(result.current.items[0].preview, null);
  assert.equal(notificationSchema.payload, false);
  assert.equal(selects.length, 2);
  assert.doesNotMatch(selects[1], /payload/);
  assert.equal(result.current.error, null);
});

test("other errors still surface", async () => {
  respond = () => ({ data: null, error: { code: "42501", message: "permission denied" } });
  const { result } = renderHook(() => useNotifications(), { wrapper });
  await waitFor(() => assert.ok(result.current.error));
  assert.equal(notificationSchema.payload, true);
});

test("the bell shows the comment under the Thing title", async () => {
  respond = () => ({ data: [row({ payload: { preview: "Can you check staging?" } })], error: null });
  mock.module("@/features/notifications/use-notification-targets", {
    namedExports: { useNotificationTargets: () => ({ things: [], lists: [], actorId: null, ready: true }) },
  });
  mock.module("@/features/people/use-assignable", { namedExports: { useAssignablePeople: () => [] } });
  mock.module("@/features/things/use-thing", { namedExports: { useThing: () => ({ data: null }) } });
  mock.module("@/features/things/ThingDetailContent", { namedExports: { ThingDetailContent: () => null } });
  mock.module("@tanstack/react-router", { namedExports: { useNavigate: () => async () => {} } });
  const { NotificationBell } = await import("@/features/notifications/NotificationPanel");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await act(async () => { render(h(QueryClientProvider, { client: qc }, h(NotificationBell))); });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /^Notifications/ })); });
  await waitFor(() => assert.ok(screen.getByText("Can you check staging?")));
  assert.ok(screen.getByText("Fix the login bug"));
});
