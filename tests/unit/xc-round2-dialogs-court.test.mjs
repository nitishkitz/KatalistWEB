import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement as h, Fragment, act, cloneElement, createContext, useContext, useState } from "react";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 07 XC-DLG-001 (part 2): the Thing detail modal
 * (InlineThingDetailWorkspace.tsx, CourtDetailModal), CatchUpOverlay,
 * TourOverlay (mounted by TourProvider.tsx), NotificationPanel.tsx and
 * AssignedThingAlerts.tsx are labelled modals: role dialog with an accessible
 * name, focus in on open and back to the opener on close, Escape closes, Tab
 * stays inside. The real dialog shells render (real Radix Dialog); the Thing
 * detail body, Magic Box, PDF viewer, WebGL genie and data hooks are stubbed.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.HTMLFormElement ??= window.HTMLFormElement;
globalThis.Node ??= window.Node;
globalThis.Element ??= window.Element;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
globalThis.CSS ??= { escape: (s) => String(s) };

const state = {};
function reset() {
  Object.assign(state, {
    thing: null,
    thingLoading: false,
    notifications: [],
  });
}
reset();
beforeEach(reset);
afterEach(() => cleanup());

const toast = Object.assign(() => {}, { success: () => {}, error: () => {}, info: () => {}, message: () => {} });
mock.module("sonner", { namedExports: { toast, Toaster: () => null } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: ({ name }) => h("span", { "data-avatar": name }) } });
mock.module("@tanstack/react-router", { namedExports: { useNavigate: () => async () => {}, Link: ({ children }) => h("a", null, children) } });
mock.module("@/integrations/supabase/client", { namedExports: { supabase: { from: () => ({}), rpc: async () => ({ data: null, error: null }) } } });
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ session: { user: { id: "u-me" } }, user: { id: "u-me" } }), getStoredDemoSession: () => null, DEMO_PERSONAS: [] } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => false, isPreviewMode: () => false, demoEnabled: () => false } });
mock.module("@/features/things/ThingDetailContent", {
  namedExports: {
    ThingDetailContent: ({ initialThing, headerAction }) =>
      h("div", { "data-testid": "thing-detail" }, headerAction ?? null, h("h1", null, initialThing?.title), h("button", { type: "button" }, "Catch")),
  },
});
mock.module("@/features/things/PDFViewer", { namedExports: { PDFViewer: () => null } });
mock.module("@/features/court/MagicBox", { namedExports: { MagicBox: () => null } });
mock.module("@/features/things/use-thing", {
  namedExports: { useThing: (id) => ({ thing: id ? state.thing : null, isLoading: Boolean(id) && state.thingLoading, error: null, refetch: async () => {} }) },
});
mock.module("@/features/catchup/use-brief-genie", { namedExports: { useBriefGenie: () => ({ panelRef: () => {}, capture: () => {} }) } });
mock.module("@/features/things/run-thing-action", { namedExports: { runThingAction: async () => ({ status: "performed" }) } });
mock.module("@/features/doorman/use-doorman", { namedExports: { useDoorman: () => ({ dismiss: { mutateAsync: async () => {} } }), isDoormanEnabled: () => false } });
mock.module(new URL("../../src/features/tour/use-tour-target.ts", import.meta.url).href, {
  namedExports: { useTourTarget: () => ({ element: null, box: null, settled: true, radius: 12 }), TARGET_TIMEOUT_MS: 1500 },
});
const idle = () => ({ mutate: () => {}, mutateAsync: async () => {}, isPending: false });
mock.module("@/features/notifications/use-notifications", {
  namedExports: {
    useNotifications: () => ({
      items: state.notifications, isLoading: false, error: null, preview: false, unread: state.notifications.length, unreadCount: state.notifications.length,
      markOne: idle(), markAll: idle(), retry: async () => {}, hasMore: false, loadingMore: false, loadMore: async () => {},
    }),
  },
});
mock.module("@/features/notifications/use-notification-targets", {
  namedExports: { useNotificationTargets: () => ({ things: [], lists: [], ready: true, actorId: "actor-me", error: null, retry: async () => {} }) },
});
mock.module("@/features/people/use-assignable", { namedExports: { useAssignablePeople: () => [] } });
mock.module("@/features/things/rpc", { namedExports: { rpcCatchAndStart: async () => {}, rpcReassignThing: async () => {}, isUuid: () => true } });
mock.module("@/features/things/query-updates", { namedExports: { withOptimisticPatch: async (_qc, _id, _patch, fn) => fn() } });
mock.module("@/features/catchup/catchup-entry", { namedExports: { requestCatchupOpen: () => {} } });
// Only the bell popover is a stand-in (it is not under test); the dialogs stay real Radix.
const PopoverCtx = createContext({ open: false, onOpenChange: () => {} });
mock.module("@/components/ui/popover", {
  namedExports: {
    Popover: ({ open, onOpenChange, children }) => h(PopoverCtx.Provider, { value: { open, onOpenChange } }, children),
    PopoverTrigger: ({ children }) => {
      const ctx = useContext(PopoverCtx);
      return cloneElement(children, { onClick: () => ctx.onOpenChange(!ctx.open) });
    },
    PopoverContent: ({ children }) => (useContext(PopoverCtx).open ? h("div", { "data-testid": "bell-popover" }, children) : null),
    PopoverAnchor: ({ children }) => h(Fragment, null, children),
  },
});

const { withOpener, checkLabelledModal, settle } = await import("../support/xc-dialog-a11y.mjs");
const { CourtDetailModal } = await import("@/features/court/CourtDetailModal");
const { InlineThingDetailWorkspace } = await import("@/features/things/InlineThingDetailWorkspace");
const { CatchUpOverlay } = await import("@/features/catchup/CatchUpOverlay");
const { TourOverlay } = await import("@/features/tour/TourOverlay");
const { NotificationBell } = await import("@/features/notifications/NotificationPanel");
const { AssignedThingAlerts, OPEN_ASSIGNED_THING_EVENT } = await import("@/features/notifications/AssignedThingAlerts");

const wrap = (el) => h(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }) }, el);

function makeThing(id, overrides = {}) {
  return {
    id,
    title: `Send the audit pack ${id}`,
    workStatus: "not_started",
    acknowledgement: "caught",
    personalPace: null,
    ownerImportance: "next",
    assignee: { id: "me", name: "Asha Rao", initials: "AR", avatarUrl: null },
    owner: { id: "owner-1", name: "Ravi Kumar", initials: "RK", avatarUrl: null },
    creator: { id: "owner-1", name: "Ravi Kumar", initials: "RK", avatarUrl: null },
    listName: "Standalone",
    dueAt: null,
    commentCount: 0,
    attachmentCount: 0,
    files: [],
    description: null,
    updatedAt: "2026-12-01T10:00:00Z",
    ...overrides,
  };
}
const t1 = makeThing("t1");
const t2 = makeThing("t2");

const report = (name, failures) => assert.deepEqual(failures, [], `${name}:\n  ${failures.join("\n  ")}`);

test("XC-DLG-001: CourtDetailModal (Thing detail modal) is a labelled modal with focus in/out, Escape and Tab trap", async () => {
  state.thing = t1;
  const failures = await checkLabelledModal({
    mount: () => wrap(withOpener(({ open, onClose }) => h(CourtDetailModal, { thing: open ? t1 : null, isOpen: open, onClose }))),
  });
  report("CourtDetailModal", failures);
});

test("XC-DLG-001: InlineThingDetailWorkspace (Thing detail modal, navigator mode) is a labelled modal with focus in/out, Escape and Tab trap", async () => {
  // The modal branch is the one with a Thing navigator (items + onSelectThing); the opener is a row in the
  // page content passed as children, as on a List or Bucket page.
  const Host = () => {
    const [selected, setSelected] = useState(null);
    return h(InlineThingDetailWorkspace, {
      thing: selected,
      onClose: () => setSelected(null),
      items: [t1, t2],
      onSelectThing: () => {},
      backLabel: "Launch plan",
    }, h("button", { type: "button", "data-testid": "xc-opener", onClick: () => setSelected(t1) }, "Open Send the audit pack"));
  };
  const failures = await checkLabelledModal({
    mount: () => wrap(h(Host)),
    // The opener lives in the page content, so after close compare against the opener that is in the page now.
    openerAfterClose: () => screen.queryByTestId("xc-opener"),
  });
  report("InlineThingDetailWorkspace", failures);
});

test("XC-DLG-001: CatchUpOverlay is a labelled modal with focus in/out, Escape and Tab trap", async () => {
  const failures = await checkLabelledModal({
    mount: () => wrap(withOpener(({ open, onClose }) => h(CatchUpOverlay, {
      open, onClose, moments: [], myActorId: "me", surfaceMoment: async () => {}, onOpenThing: () => {}, onRefresh: () => {},
      isLoading: false, error: null, isEmpty: true, hasFetchedOnce: true,
    }))),
  });
  report("CatchUpOverlay", failures);
});

const tourSteps = [
  { id: "intro", kind: "intro", title: "Welcome to Katalist", body: "A quick look around.", targets: [] },
  { id: "court", kind: "step", title: "This is your Court", body: "Your lanes live here.", targets: [] },
  { id: "outro", kind: "outro", title: "You are set", body: "That is the tour.", targets: [] },
];
for (const [label, index] of [["welcome card", 0], ["counted step", 1]]) {
  test(`XC-DLG-001: TourOverlay (TourProvider.tsx) ${label} is a labelled modal with focus in/out, Escape and Tab trap`, async () => {
    const failures = await checkLabelledModal({
      mount: () => withOpener(({ open, onClose }) => (open ? h(TourOverlay, {
        steps: tourSteps, index, reduceMotion: true, onNext: () => {}, onBack: () => {}, onSkip: onClose, onDecline: onClose, onFinish: onClose,
      }) : null)),
    });
    report(`TourOverlay ${label}`, failures);
  });
}

test("XC-DLG-001: NotificationPanel.tsx All notifications dialog is a labelled modal with focus in/out, Escape and Tab trap", async () => {
  const failures = await checkLabelledModal({
    mount: () => wrap(h(NotificationBell)),
    opener: () => screen.getByRole("button", { name: /^Notifications/ }),
    open: async (bell) => {
      bell.focus();
      await act(async () => { fireEvent.click(bell); });
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: /View all notifications/ })); });
    },
  });
  report("NotificationPanel All notifications", failures);
});

test("XC-DLG-001: NotificationPanel.tsx Thing details dialog is a labelled modal with focus in/out, Escape and Tab trap", async () => {
  state.thing = t1;
  state.notifications = [{ id: "n1", kind: "thing_sorted", thingId: "t1", listId: null, actorId: null, title: "Thing sorted", body: "Send the audit pack", preview: null, createdAt: "2026-12-07T09:00:00Z", read: false }];
  const failures = await checkLabelledModal({
    mount: () => wrap(h(NotificationBell)),
    opener: () => screen.getByRole("button", { name: /^Notifications/ }),
    open: async (bell) => {
      bell.focus();
      await act(async () => { fireEvent.click(bell); });
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: /View Thing|Open Thing/ })); });
    },
  });
  report("NotificationPanel Thing details", failures);
});

for (const [label, setup] of [
  ["unavailable-Thing dialog", () => { state.thing = null; }],
  ["loaded Thing (CourtDetailModal)", () => { state.thing = t1; }],
]) {
  test(`XC-DLG-001: AssignedThingAlerts.tsx ${label} is a labelled modal with focus in/out, Escape and Tab trap`, async () => {
    setup();
    // The opener stands in for the toast's "Open Thing" action, which dispatches the same window event.
    const failures = await checkLabelledModal({
      mount: () => wrap(h(Fragment, null,
        h("button", { type: "button", "data-testid": "xc-opener", onClick: () => window.dispatchEvent(new CustomEvent(OPEN_ASSIGNED_THING_EVENT, { detail: { thingId: "t1", notificationId: "n1" } })) }, "Open Thing"),
        h(AssignedThingAlerts))),
    });
    await settle();
    report(`AssignedThingAlerts ${label}`, failures);
  });
}
