import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { createElement as h, Fragment, useState } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 03 CALL-043 (web): a scheduled meeting's "Join now", both on the
 * List page's Upcoming meetings card (src/routes/lists.$listId.tsx) and on the
 * global reminder card (src/features/lists/MeetingReminderCard.tsx). The real
 * route and reminder card are rendered; the call engine (useListCall), the
 * call window (ListCallPanel, which echoes its title prop like the real one)
 * and the ring transport (ringPeople) are scripted.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.sessionStorage = window.sessionStorage;
globalThis.Element = window.Element;
globalThis.Node = window.Node;

const ME = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const RAVI = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const MEERA = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const LIST = "l1";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const state = {
  members: [],
  history: { messages: [], hasMore: false, isLoadingMore: false },
  joinOk: true,
  meetings: [],
  reminder: null,
};
const log = { joins: 0, leaves: 0, cameraToggles: 0, system: [], rings: [], historyLoads: 0, navigations: [], dismissed: [] };
const MAX_JOINS = 6; // bounds a join/rejoin loop so a failing test cannot hang

const root = path.resolve(import.meta.dirname, "../..");
mock.module(pathToFileURL(path.join(root, "src/features/lists/list-workspace.css")).href, { namedExports: {} });
mock.module("@tanstack/react-router", {
  namedExports: {
    createFileRoute: () => (opts) => ({ ...opts, useParams: () => ({ listId: LIST }) }),
    Link: ({ to, children, viewTransition: _vt, ...rest }) => h("a", { href: to, ...rest }, children),
    useNavigate: () => (to) => { log.navigations.push(to); return Promise.resolve(); },
    useRouterState: ({ select }) => select({ location: { searchStr: window.location.search } }),
  },
});
mock.module("@/components/layout/AppShell", { namedExports: { AppShell: ({ children }) => h("main", null, children) } });
mock.module("@/features/catchup/ThingStatusCapsule", { namedExports: { ThingStatusCapsule: () => null } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: ({ name }) => h("span", { "data-avatar": name }) } });
mock.module("@/components/katalist/ScreenSkeletons", { namedExports: { ListDetailSkeleton: () => null, Shimmer: () => null } });
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ user: { id: ME }, session: { user: { id: ME, app_metadata: {} } } }) } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => false, isPreviewMode: () => false, demoEnabled: false } });
mock.module("@/features/things/PDFViewer", { namedExports: {} });
mock.module("@/features/court/court-view-model", { namedExports: { formatCourtDue: () => "" } });
mock.module("@/features/lists/use-list-things", { namedExports: { useListThings: () => ({ things: [], myActorId: "actor-me", isLoading: false }) } });
mock.module("@/features/lists/use-list-things-filter", { namedExports: { useListThingsFilter: () => ({ value: "all", setValue: () => {} }) } });
mock.module("@/features/lists/use-lists", {
  namedExports: {
    useList: () => ({
      list: { id: LIST, name: "Clinic rollout", role: "owner", ownerLine: "Owned by you", coverUrl: null, members: state.members },
      isLoading: false, error: null, refetch: async () => {},
    }),
    useLists: () => ({ lists: [], isLoading: false }),
  },
});
mock.module("@/features/demo/identities", { namedExports: { currentDemoActorId: () => "actor-me" } });
mock.module("@/features/things/use-local-version", { namedExports: { useLocalVersion: () => 0 } });
mock.module("@/features/lists/use-list-messages", {
  namedExports: {
    useListMessages: () => ({ messages: [], accessLost: false, sendSystem: { mutate: (body) => log.system.push(body) } }),
    useListSystemHistory: () => ({ ...state.history, loadMore: async () => { log.historyLoads++; } }),
    useListMessageSearch: () => ({ data: [], isFetching: false, error: null, hasMore: false, isLoadingMore: false, loadMore: async () => {} }),
  },
});
mock.module("@/features/lists/ListChatPanel", { namedExports: { ListChatPanel: () => null } });
mock.module("@/features/lists/components/ListInviteDialog", { namedExports: { ListInviteDialog: () => null } });
mock.module("@/features/lists/components/ListMembersSection", { namedExports: { ListMembersSection: () => null } });
mock.module("@/features/lists/components/ListThingsSection", { namedExports: { ListThingsSection: () => null } });
mock.module("@/features/lists/use-list-meetings", {
  namedExports: { useListMeetings: () => ({ meetings: state.meetings, isLoading: false, error: null, refetch: async () => {}, cancel: { mutate: () => {} } }) },
});
mock.module("@/features/lists/ScheduleMeetingDialog", { namedExports: { ScheduleMeetingDialog: () => null } });
mock.module("@/features/people/directory", { namedExports: { matchAvatarByName: () => null, useProfileDirectory: () => [] } });
mock.module("@/features/people/use-assignable", { namedExports: { useAssignablePeople: () => [] } });
mock.module("@/features/people/presence", { namedExports: { usePresence: () => new Set() } });
mock.module("@/features/things/rpc", { namedExports: { rpcAddListMember: async () => {}, rpcChangeListRole: async () => {}, rpcRemoveListMember: async () => {} } });
mock.module("@/features/code-activity/CodeActivityBoundary", { namedExports: { CodeActivityBoundary: ({ children }) => h(Fragment, null, children) } });
mock.module("@/features/code-activity/use-code-activity-enabled", { namedExports: { useCodeActivityEnabled: () => false } });
mock.module("@/features/designs/DesignsBoundary", { namedExports: { DesignsBoundary: ({ children }) => h(Fragment, null, children) } });
mock.module("@/features/qa/QaBoundary", { namedExports: { QaBoundary: ({ children }) => h(Fragment, null, children) } });
mock.module("@/features/qa/use-qa-enabled", { namedExports: { useQaEnabled: () => false } });
mock.module("@/components/ui/dropdown-menu", {
  namedExports: {
    DropdownMenu: ({ children }) => h(Fragment, null, children),
    DropdownMenuTrigger: ({ children }) => h(Fragment, null, children),
    DropdownMenuContent: ({ children }) => h("div", null, children),
    DropdownMenuItem: ({ children, onClick }) => h("button", { type: "button", onClick }, children),
  },
});
mock.module("sonner", { namedExports: { toast: Object.assign(() => {}, { success: () => {}, error: () => {} }) } });
mock.module("@/features/calls/call-identity", { namedExports: { useSelfCallIdentity: (n) => ({ name: n ?? "Me", avatarUrl: null }) } });
mock.module("@/features/calls/call-lobby", { namedExports: { ringPeople: async (input) => { log.rings.push(input); return input.memberIds.length; } } });
// Scripted call engine: join() flips connecting -> joined (or fails), like the real hook.
mock.module("@/features/calls/use-list-call", {
  namedExports: {
    useListCall: function useFakeListCall() {
      const [joined, setJoined] = useState(false);
      const [connecting, setConnecting] = useState(false);
      const [cameraOff, setCameraOff] = useState(false);
      return {
        joined, connecting, cameraOff,
        lifecycle: joined ? "connected" : connecting ? "joining" : "idle",
        join: async () => {
          log.joins++;
          if (log.joins > MAX_JOINS) return false;
          setConnecting(true);
          await Promise.resolve();
          setConnecting(false);
          if (state.joinOk) setJoined(true);
          return state.joinOk;
        },
        leave: () => { log.leaves++; setJoined(false); setCameraOff(false); },
        toggleCamera: () => { log.cameraToggles++; setCameraOff((c) => !c); },
      };
    },
  },
});
// The call window: only its Invite and hang-up controls matter here.
mock.module("@/features/calls/ListCallPanel", {
  namedExports: {
    ListCallPanel: ({ call, onInvite, title }) =>
      call.joined
        ? h("section", { "aria-label": title ? `${title} call` : "Call" },
          h("p", { "data-testid": "call-title" }, title ?? "Call"),
          h("button", { type: "button", onClick: onInvite }, "Invite"),
          h("button", { type: "button", onClick: () => call.leave() }, "End call"))
        : null,
  },
});
mock.module("@/features/hub/use-conversations", {
  namedExports: {
    useConversation: () => ({
      conversation: {
        id: LIST, kind: "group", context: "work", title: "Design crew", avatarUrl: null, ownerId: ME,
        others: [{ id: RAVI, name: "Ravi", initials: "R", avatarUrl: null }, { id: MEERA, name: "Meera", initials: "M", avatarUrl: null }],
        memberCount: 3,
      },
      isLoading: false, error: null, refetch: () => {},
    }),
  },
});
mock.module("@/features/hub/components/HubFilesPanel", { namedExports: { HubFilesPanel: () => null } });
mock.module("@/features/hub/use-hub-files", { namedExports: { getHubFileUrl: async () => null, searchHubFiles: async () => [] } });
mock.module("@/features/hub/chat-read-state", { namedExports: { markConversationAsRead: () => {} } });

mock.module(pathToFileURL(path.join(root, "src/assets/notifications/meeting-coey.png")).href, { defaultExport: "meeting-coey.png" });
mock.module("@/components/katalist/Logo", { namedExports: { Logo: () => null } });
mock.module("@/features/lists/use-upcoming-meetings-reminder", {
  namedExports: { useUpcomingMeetingReminder: () => ({ reminder: state.reminder, inProgress: true, dismiss: (id) => log.dismissed.push(id) }) },
});

const { Route } = await import("@/routes/lists.$listId");
const ListDetailPage = Route.component;
const { MeetingReminderCard } = await import("@/features/lists/MeetingReminderCard");
const { consumeAutojoin } = await import("@/features/calls/autojoin-signal");

const flush = async (n = 12) => {
  for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setImmediate(r)); });
};
const member = (name, extra = {}) => ({ name, initials: name.slice(0, 2).toUpperCase(), role: "collaborator", avatarUrl: null, ...extra });
const TITLE = "Design critique";
const liveMeeting = () => ({
  id: "mt1", listId: LIST, title: TITLE, createdBy: RAVI,
  startsAt: new Date(Date.now() - 5 * 60_000).toISOString(), endsAt: new Date(Date.now() + 25 * 60_000).toISOString(),
});

beforeEach(() => {
  state.members = [
    member("Me", { profileId: ME, actorId: "actor-me", role: "owner" }),
    member("Ravi", { profileId: RAVI, actorId: "actor-ravi" }),
    member("Meera", { profileId: MEERA, actorId: "actor-meera" }),
  ];
  state.joinOk = true;
  state.meetings = [liveMeeting()];
  state.reminder = null;
  for (const k of Object.keys(log)) log[k] = Array.isArray(log[k]) ? [] : 0;
  window.sessionStorage.clear();
  consumeAutojoin(LIST);
  window.history.replaceState(null, "", `/lists/${LIST}`);
});
afterEach(() => cleanup());

async function mountList() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await act(async () => { render(h(QueryClientProvider, { client: qc }, h(ListDetailPage))); });
  await flush();
}
const click = async (el) => { await act(async () => { fireEvent.click(el); }); await flush(); };
async function joinNowOnListPage() {
  await mountList();
  await click(screen.getByRole("button", { name: "Chat" })); // Upcoming meetings live in the Chat tab's side panel
  assert.ok(screen.getByText(TITLE), "the live meeting is listed");
  await click(screen.getByRole("button", { name: "Join now" }));
}

// ── List page: Upcoming meetings → Join now ────────────────────────────────
test("CALL-043: 'Join now' on a live meeting joins the call", async () => {
  await joinNowOnListPage();
  assert.equal(log.joins, 1);
  assert.ok(screen.getByRole("button", { name: "Leave call" }), "the List header now offers Leave call");
});

test("CALL-043: 'Join now' posts exactly one 'started the meeting \"<title>\"' and no 'started a call'", async () => {
  await joinNowOnListPage();
  assert.deepEqual(log.system, [`started the meeting "${TITLE}"`]);
  assert.equal(log.system.includes("started a call"), false);
});

test("CALL-043: the call started from 'Join now' is titled with the meeting", async () => {
  await joinNowOnListPage();
  const win = screen.getByTestId("call-title").closest("section");
  assert.equal(screen.getByTestId("call-title").textContent, TITLE, `the call window shows the meeting title, not "${screen.getByTestId("call-title").textContent}"`);
  assert.equal(win.getAttribute("aria-label"), `${TITLE} call`);
});

test("CALL-043: a meeting that is not live yet shows no 'Join now'", async () => {
  state.meetings = [{ ...liveMeeting(), startsAt: new Date(Date.now() + 60 * 60_000).toISOString(), endsAt: new Date(Date.now() + 90 * 60_000).toISOString() }];
  await mountList();
  await click(screen.getByRole("button", { name: "Chat" }));
  assert.ok(screen.getByText(TITLE));
  assert.equal(screen.queryByRole("button", { name: "Join now" }), null);
});

test("CALL-043: a failed 'Join now' posts nothing and rings nobody", async () => {
  state.joinOk = false;
  await joinNowOnListPage();
  assert.equal(log.joins, 1);
  assert.deepEqual(log.system, []);
  assert.deepEqual(log.rings, []);
});

test("CALL-043 (decision needed, current behaviour): every attendee who presses 'Join now' rings every List member with a profile id", async () => {
  await joinNowOnListPage();
  assert.equal(log.rings.length, 1, "one ring request per Join now");
  assert.equal(log.rings[0].listId, LIST);
  assert.deepEqual([...log.rings[0].memberIds].sort(), [ME, RAVI, MEERA].sort(), "today: all members' profile ids, including the joiner's own");
  assert.equal(log.rings[0].callType, undefined, "today: no callType (same gap as CALL-007 / B-W-A3)");
  // A second attendee pressing Join now (fresh page) rings everyone again.
  cleanup();
  await joinNowOnListPage();
  assert.equal(log.rings.length, 2, "today: each attendee's Join now rings everyone again");
  assert.equal(log.system.filter((s) => s.startsWith("started the meeting")).length, 2, "today: each attendee's Join now posts its own 'started the meeting'");
});

// ── Global reminder card → Join now ────────────────────────────────────────
test("CALL-043: the reminder card's 'Join now' dismisses the reminder and opens the List with an auto-join handoff", async () => {
  state.reminder = { id: "mt1", listId: LIST, listKind: "list", listName: "Clinic rollout", title: TITLE, startsAt: liveMeeting().startsAt };
  await act(async () => { render(h(MeetingReminderCard)); });
  assert.ok(screen.getByText(TITLE));
  await click(screen.getByRole("button", { name: "Join now" }));
  assert.deepEqual(log.dismissed, ["mt1"]);
  assert.deepEqual(log.navigations, [{ to: "/lists/$listId", params: { listId: LIST }, search: { call: "1" } }]);
  assert.equal(window.sessionStorage.getItem(`katalist.autojoin.${LIST}`), "1");
  assert.equal(consumeAutojoin(LIST), true, "the in-memory auto-join signal is set");
});

test("CALL-043: a DM/group meeting reminder's 'Join now' opens the conversation instead", async () => {
  state.reminder = { id: "mt2", listId: LIST, listKind: "group", listName: "Design crew", title: TITLE, startsAt: liveMeeting().startsAt };
  await act(async () => { render(h(MeetingReminderCard)); });
  await click(screen.getByRole("button", { name: "Join now" }));
  assert.deepEqual(log.navigations, [{ to: "/team/$conversationId", params: { conversationId: LIST }, search: { call: "1" } }]);
});

test("CALL-043 (decision needed, current behaviour): joining from the reminder card is an answer: the List joins but posts nothing, rings nobody and the call carries the List name", async () => {
  state.reminder = { id: "mt1", listId: LIST, listKind: "list", listName: "Clinic rollout", title: TITLE, startsAt: liveMeeting().startsAt };
  await act(async () => { render(h(MeetingReminderCard)); });
  await click(screen.getByRole("button", { name: "Join now" }));
  cleanup();
  window.history.replaceState(null, "", `/lists/${LIST}?call=1`);
  await mountList();
  assert.equal(log.joins, 1, "the List page auto-joins");
  assert.deepEqual(log.system, [], "today: no 'started the meeting' from the reminder path");
  assert.deepEqual(log.rings, [], "today: nobody is rung from the reminder path");
  assert.equal(screen.getByTestId("call-title").textContent, "Clinic rollout", "today: titled with the List name");
});
