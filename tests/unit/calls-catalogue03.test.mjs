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
 * Catalogue 03 CALL-007 / 010 / 014 / 044 / 045 (web): how the List page
 * (src/routes/lists.$listId.tsx) and the DM/group workspace
 * (src/features/hub/components/ConversationWorkspace.tsx) start, answer,
 * leave and invite into a call. The real route/workspace and the real
 * StartCallDialog are rendered; the call engine (useListCall), the call
 * window (ListCallPanel) and the ring transport (ringPeople) are scripted.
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
};
const log = { joins: 0, leaves: 0, cameraToggles: 0, system: [], rings: [], historyLoads: 0 };
const MAX_JOINS = 6; // bounds a join/rejoin loop so a failing test cannot hang

const root = path.resolve(import.meta.dirname, "../..");
mock.module(pathToFileURL(path.join(root, "src/features/lists/list-workspace.css")).href, { namedExports: {} });
mock.module("@tanstack/react-router", {
  namedExports: {
    createFileRoute: () => (opts) => ({ ...opts, useParams: () => ({ listId: LIST }) }),
    Link: ({ to, children, viewTransition: _vt, ...rest }) => h("a", { href: to, ...rest }, children),
    useNavigate: () => () => Promise.resolve(),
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
  namedExports: { useListMeetings: () => ({ meetings: [], isLoading: false, error: null, refetch: async () => {}, cancel: { mutate: () => {} } }) },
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
    ListCallPanel: ({ call, onInvite }) =>
      call.joined
        ? h("section", { "aria-label": "Call window" },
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

const { Route } = await import("@/routes/lists.$listId");
const ListDetailPage = Route.component;
const { ConversationWorkspace } = await import("@/features/hub/components/ConversationWorkspace");

const flush = async (n = 12) => {
  for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setImmediate(r)); });
};
const member = (name, extra = {}) => ({ name, initials: name.slice(0, 2).toUpperCase(), role: "collaborator", avatarUrl: null, ...extra });

beforeEach(() => {
  state.members = [
    member("Me", { profileId: ME, actorId: "actor-me", role: "owner" }),
    member("Ravi", { profileId: RAVI, actorId: "actor-ravi" }),
  ];
  state.history = { messages: [], hasMore: false, isLoadingMore: false };
  state.joinOk = true;
  for (const k of Object.keys(log)) log[k] = Array.isArray(log[k]) ? [] : 0;
  window.sessionStorage.clear();
  window.history.replaceState(null, "", `/lists/${LIST}`);
});
afterEach(() => cleanup());

async function mountList() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  let r;
  await act(async () => { r = render(h(QueryClientProvider, { client: qc }, h(ListDetailPage))); });
  await flush();
  return r;
}
async function mountConversation(tab = "chat") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  let r;
  await act(async () => {
    r = render(h(QueryClientProvider, { client: qc }, h(ConversationWorkspace, { listId: LIST, tab, onTabChange: () => {} })));
  });
  await flush();
  return r;
}
const click = async (el) => { await act(async () => { fireEvent.click(el); }); await flush(); };
const dialog = () => screen.getByRole("dialog");

// ── CALL-007 (web List) ─────────────────────────────────────────────────────
test("CALL-007: starting a video call from a List posts 'started a call' once and rings the picked people with callType video (B-W-A3)", async () => {
  await mountList();
  await click(screen.getByRole("button", { name: "Call" }));
  await click(within(dialog()).getByRole("button", { name: "Start Call" }));
  assert.equal(log.joins, 1, "the caller joins the call");
  assert.deepEqual(log.system, ["started a call"], "one 'started a call' system message");
  assert.equal(log.rings.length, 1, "one ring request");
  assert.equal(log.rings[0].listId, LIST);
  assert.deepEqual(log.rings[0].memberIds, [RAVI], "rings the selected people, never the caller");
  assert.equal(log.rings[0].callType, "video", "a List video ring carries callType so the banner can say 'Video Call'");
});

test("CALL-007: starting an audio call from a List drops the camera and rings with callType audio (B-W-A3)", async () => {
  await mountList();
  await click(screen.getByRole("button", { name: "Call" }));
  await click(within(dialog()).getByRole("button", { name: "Audio call" }));
  await click(within(dialog()).getByRole("button", { name: "Start Call" }));
  assert.equal(log.cameraToggles, 1, "audio-only turns the camera off right after joining");
  assert.deepEqual(log.system, ["started a call"]);
  assert.equal(log.rings.length, 1);
  assert.equal(log.rings[0].callType, "audio", "a List audio ring carries callType audio");
});

test("CALL-007: a failed join posts nothing and rings nobody", async () => {
  state.joinOk = false;
  await mountList();
  await click(screen.getByRole("button", { name: "Call" }));
  await click(within(dialog()).getByRole("button", { name: "Start Call" }));
  assert.equal(log.joins, 1);
  assert.deepEqual(log.system, []);
  assert.deepEqual(log.rings, []);
});

test("CALL-007: answering (arriving with ?call=1) joins without posting 'started a call' or ringing anyone", async () => {
  window.history.replaceState(null, "", `/lists/${LIST}?call=1`);
  await mountList();
  assert.equal(log.joins, 1, "the answer joins the call");
  assert.deepEqual(log.system, [], "answering is not starting");
  assert.deepEqual(log.rings, []);
});

// ── CALL-010 ────────────────────────────────────────────────────────────────
test("CALL-010: a List member without a profile id is skipped and everyone else is still rung (B-W-A5)", async () => {
  state.members.push(member("Walk-in guest"));
  await mountList();
  await click(screen.getByRole("button", { name: "Call" }));
  await click(within(dialog()).getByRole("button", { name: "Start Call" }));
  assert.equal(log.rings.length, 1);
  const ids = log.rings[0].memberIds;
  assert.ok(ids.includes(RAVI), "the member with a profile still rings");
  assert.deepEqual(ids.filter((id) => !UUID_RE.test(id)), [], `only profile ids are sent to the uuid[] ring_call; got ${JSON.stringify(ids)}`);
});

test("CALL-010: inviting mid-call never sends a name fallback as a profile id (B-W-A5)", async () => {
  state.members.push(member("Walk-in guest"));
  await mountList();
  await click(screen.getByRole("button", { name: "Call" }));
  await click(within(dialog()).getByRole("button", { name: "Start Call" }));
  log.rings.length = 0;
  await click(screen.getByRole("button", { name: "Invite" }));
  await click(within(dialog()).getByRole("button", { name: "Send Invite" }));
  assert.equal(log.rings.length, 1);
  assert.deepEqual(log.rings[0].memberIds.filter((id) => !UUID_RE.test(id)), [], `invite ids: ${JSON.stringify(log.rings[0].memberIds)}`);
});

// ── CALL-014 (web-unit part; the e2e spec is separate) ──────────────────────
test("CALL-014: arriving at /lists/$id?call=1 joins the call once", async () => {
  window.history.replaceState(null, "", `/lists/${LIST}?call=1`);
  await mountList();
  assert.equal(log.joins, 1);
  assert.ok(screen.getByRole("button", { name: "Leave call" }));
});

test("CALL-014: after answering into ?call=1, 'Leave call' keeps the user out of the call (B-W-A1)", async () => {
  window.history.replaceState(null, "", `/lists/${LIST}?call=1`);
  await mountList();
  assert.equal(log.joins, 1);
  await click(screen.getByRole("button", { name: "Leave call" }));
  await flush(20);
  assert.equal(log.leaves, 1);
  assert.equal(log.joins, 1, `leaving must not rejoin; join() ran ${log.joins} times`);
  assert.ok(screen.getByRole("button", { name: "Call" }), "the header offers Call again, not Leave call");
  assert.notEqual(new URLSearchParams(window.location.search).get("call"), "1", "the one-shot ?call=1 should be consumed");
});

test("CALL-014: hanging up from the call window after answering into ?call=1 also stays out (B-W-A1)", async () => {
  window.history.replaceState(null, "", `/lists/${LIST}?call=1`);
  await mountList();
  await click(screen.getByRole("button", { name: "End call" }));
  await flush(20);
  assert.equal(log.joins, 1, `join() ran ${log.joins} times after hanging up`);
});

test("CALL-014: a failed join from ?call=1 is tried once, not in a loop (B-W-A1)", async () => {
  state.joinOk = false;
  window.history.replaceState(null, "", `/lists/${LIST}?call=1`);
  await mountList();
  await flush(30);
  assert.equal(log.joins, 1, `a failed auto-join must not retry by itself; join() ran ${log.joins} times`);
});

// ── CALL-045 ────────────────────────────────────────────────────────────────
test("CALL-045: an in-call List invite rings the selected people once and does not re-post 'started a call' (B-W-A4)", async () => {
  state.members.push(member("Meera", { profileId: MEERA, actorId: "actor-meera" }));
  await mountList();
  await click(screen.getByRole("button", { name: "Call" }));
  await click(within(dialog()).getByRole("button", { name: "Start Call" }));
  assert.deepEqual(log.system, ["started a call"]);
  log.rings.length = 0;
  await click(screen.getByRole("button", { name: "Invite" }));
  const picker = dialog();
  assert.ok(within(picker).getByText("Invite people"));
  await click(within(picker).getByRole("checkbox", { name: "Select Ravi" })); // leave only Meera selected
  await click(within(dialog()).getByRole("button", { name: "Send Invite" }));
  assert.equal(log.rings.length, 1, "one ring request per invite");
  assert.deepEqual(log.rings[0].memberIds, [MEERA], "only the selected people are rung");
  assert.deepEqual(log.system, ["started a call"], "an invite is not a new call: no second 'started a call'");
  assert.equal(log.joins, 1, "inviting does not touch the caller's own join state");
});

test("CALL-045: an in-call DM/group invite rings the selected people once and does not re-post 'started a call' (B-W-A4)", async () => {
  await mountConversation("call");
  await click(screen.getByRole("button", { name: "Video call" }));
  await click(within(dialog()).getByRole("button", { name: "Start Call" }));
  assert.deepEqual(log.system, ["started a call"]);
  log.rings.length = 0;
  await click(screen.getByRole("button", { name: "Invite" }));
  await click(within(dialog()).getByRole("checkbox", { name: "Select Ravi" }));
  await click(within(dialog()).getByRole("button", { name: "Send Invite" }));
  assert.equal(log.rings.length, 1);
  assert.deepEqual(log.rings[0].memberIds, [MEERA]);
  assert.equal(log.rings[0].callType, "video", "the invite keeps the call's type");
  assert.deepEqual(log.system, ["started a call"], "no second 'started a call' for an invite");
});

// ── CALL-044 ────────────────────────────────────────────────────────────────
test("CALL-044: the DM/group header 'Video call' opens the picker on video and starting rings everyone with callType video", async () => {
  await mountConversation("chat");
  await click(screen.getByRole("button", { name: "Video call" }));
  const picker = dialog();
  assert.equal(within(picker).getByRole("button", { name: "Video Call" }).getAttribute("aria-pressed"), "true");
  await click(within(picker).getByRole("button", { name: "Start Call" }));
  assert.equal(log.joins, 1);
  assert.equal(log.cameraToggles, 0);
  assert.deepEqual(log.system, ["started a call"]);
  assert.deepEqual(log.rings, [{ listId: LIST, memberIds: [RAVI, MEERA], callType: "video" }]);
});

test("CALL-044: the DM/group header 'Audio call' opens the picker on audio; starting drops the camera and rings with callType audio", async () => {
  await mountConversation("chat");
  await click(screen.getByRole("button", { name: "Audio call" }));
  assert.equal(within(dialog()).getByRole("button", { name: "Audio call" }).getAttribute("aria-pressed"), "true");
  await click(within(dialog()).getByRole("button", { name: "Start Call" }));
  assert.equal(log.cameraToggles, 1);
  assert.deepEqual(log.rings, [{ listId: LIST, memberIds: [RAVI, MEERA], callType: "audio" }]);
});

test("CALL-044: the Call tab says 'Start a call with <title>' and 'Everyone in this conversation will be notified.', and its Audio / Video buttons start the call", async () => {
  await mountConversation("call");
  assert.ok(screen.getByText("Start a call with Design crew"));
  assert.ok(screen.getByText("Everyone in this conversation will be notified."));
  await click(screen.getByRole("button", { name: "Audio" }));
  assert.equal(within(dialog()).getByRole("button", { name: "Audio call" }).getAttribute("aria-pressed"), "true");
  await click(within(dialog()).getByRole("button", { name: "Start Call" }));
  assert.equal(log.joins, 1);
  assert.equal(log.rings[0].callType, "audio");
  assert.ok(screen.getByText("You are in the call. Controls are at the bottom of the screen."));
  assert.equal(screen.queryByText("Start a call with Design crew"), null);
});

test("CALL-044: the Call tab's Video button opens the picker on video", async () => {
  await mountConversation("call");
  await click(screen.getByRole("button", { name: "Video" }));
  assert.equal(within(dialog()).getByRole("button", { name: "Video Call" }).getAttribute("aria-pressed"), "true");
});

test("CALL-044: Call history lists the system rows and 'Load older call history' loads more", async () => {
  state.history = {
    messages: [
      { id: "s1", author: "Ravi", body: "started a call", kind: "system", at: "2026-12-07T09:00:00Z" },
      { id: "s2", author: "Meera", body: "started the meeting \"Standup\"", kind: "system", at: "2026-12-06T09:00:00Z" },
    ],
    hasMore: true,
    isLoadingMore: false,
  };
  await mountConversation("call");
  assert.ok(screen.getByText("Call history"));
  assert.match(document.body.textContent, /Ravi started a call/);
  assert.match(document.body.textContent, /Meera started the meeting "Standup"/);
  await click(screen.getByRole("button", { name: "Load older call history" }));
  assert.equal(log.historyLoads, 1);
});

test("CALL-044: Call history is hidden when there is none, and 'Load older call history' is hidden when there is nothing older", async () => {
  await mountConversation("call");
  assert.equal(screen.queryByText("Call history"), null);
  assert.equal(screen.queryByRole("button", { name: "Load older call history" }), null);
  cleanup();
  state.history = { messages: [{ id: "s1", author: "Ravi", body: "started a call", kind: "system", at: "2026-12-07T09:00:00Z" }], hasMore: false, isLoadingMore: false };
  await mountConversation("call");
  assert.ok(screen.getByText("Call history"));
  assert.equal(screen.queryByRole("button", { name: "Load older call history" }), null);
});

test("CALL-044: while joined, the header call buttons leave the call instead of opening the picker", async () => {
  await mountConversation("chat");
  await click(screen.getByRole("button", { name: "Video call" }));
  await click(within(dialog()).getByRole("button", { name: "Start Call" }));
  assert.equal(log.joins, 1);
  await click(screen.getByRole("button", { name: "Audio call" }));
  assert.equal(log.leaves, 1);
  assert.equal(screen.queryByRole("dialog"), null);
});
