import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, createContext, Fragment } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 03 §5 (web List meetings): the "Schedule Meeting" dialog
 * (src/features/lists/ScheduleMeetingDialog.tsx) and the List Chat tab's
 * "Upcoming meetings" panel (src/routes/lists.$listId.tsx), both on the REAL
 * useListMeetings hook against a scripted Supabase client. The rest of the
 * List page (calls, Things, members, chat timeline) is stubbed.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ME = "11111111-1111-4111-8111-111111111111";
const RAVI = "33333333-3333-4333-8333-333333333333";

const db = {};
const toasts = [];
let currentList;
let currentListId;

function resetDb() {
  db.meetings = [];
  db.meetingsError = null;
  db.meetingsGate = null;
  db.meetingReads = 0;
  db.rpcCalls = [];
  db.rpc = () => ({ data: crypto.randomUUID(), error: null });
}

function builder(table) {
  const run = async () => {
    if (table === "list_meetings") {
      db.meetingReads++;
      if (db.meetingsGate) await db.meetingsGate;
      return db.meetingsError ? { data: null, error: db.meetingsError } : { data: db.meetings, error: null };
    }
    return { data: [], error: null };
  };
  const node = new Proxy({}, {
    get(_t, prop) {
      if (prop === "then") return (resolve, reject) => run().then(resolve, reject);
      if (prop === "maybeSingle" || prop === "single") return async () => ({ data: null, error: null });
      return () => node;
    },
  });
  return node;
}
const channel = { on: () => channel, subscribe: () => channel };
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      from: (table) => builder(table),
      rpc: async (name, args) => { db.rpcCalls.push([name, args]); return db.rpc(name, args); },
      channel: () => channel,
      removeChannel: async () => {},
      storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) },
    },
  },
});
mock.module("@/hooks/useSession", {
  namedExports: {
    useSession: () => ({ user: { id: ME, app_metadata: {} }, session: { access_token: "t", user: { id: ME, app_metadata: {} } } }),
    DEMO_PERSONAS: [],
    getStoredDemoSession: () => null,
  },
});
mock.module("@/components/ui/date-time-field", {
  namedExports: {
    DateTimeField: ({ id, value, onChange }) => h("input", { id, "aria-label": "Starts", type: "text", value, onChange }),
  },
});
mock.module("sonner", {
  namedExports: {
    toast: Object.assign((m) => toasts.push(["info", m]), {
      success: (m) => toasts.push(["ok", m]),
      error: (m) => toasts.push(["error", m]),
      info: (m) => toasts.push(["info", m]),
    }),
  },
});

// ── The rest of the List page ───────────────────────────────────────────────
mock.module("@tanstack/react-router", {
  namedExports: {
    createFileRoute: () => (opts) => ({ ...opts, useParams: () => ({ listId: currentListId }) }),
    Link: ({ children, to, ...rest }) => h("a", { href: to, ...rest }, children),
    useNavigate: () => async () => {},
    useRouterState: ({ select }) => select({ location: { searchStr: "" } }),
    useRouter: () => ({ navigate: async () => {} }),
  },
});
mock.module("@/components/layout/AppShell", { namedExports: { AppShell: ({ children }) => h("main", null, children) } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: ({ name }) => h("span", { "data-avatar": name }) } });
mock.module("@/features/catchup/ThingStatusCapsule", { namedExports: { ThingStatusCapsule: () => null } });
mock.module("@/features/calls/use-list-call", {
  namedExports: { useListCall: () => ({ joined: false, connecting: false, join: async () => true, leave: () => {}, toggleCamera: () => {} }) },
});
mock.module("@/features/calls/call-identity", { namedExports: { useSelfCallIdentity: () => ({ name: "Me", avatarUrl: null }) } });
mock.module("@/features/calls/ListCallPanel", { namedExports: { ListCallPanel: () => null } });
mock.module("@/features/calls/call-lobby", { namedExports: { ringPeople: async () => {} } });
mock.module("@/features/calls/StartCallDialog", { namedExports: { StartCallDialog: () => null } });
mock.module("@/features/calls/autojoin-signal", { namedExports: { consumeAutojoin: () => false, onAutojoin: () => () => {} } });
mock.module("@/features/lists/use-list-things", { namedExports: { useListThings: () => ({ things: [], myActorId: "actor-me", isLoading: false }) } });
mock.module("@/features/lists/use-list-things-filter", { namedExports: { useListThingsFilter: () => ({ value: "all", setValue: () => {} }) } });
mock.module("@/features/lists/use-lists", {
  namedExports: { useList: () => ({ list: currentList, isLoading: false, error: null, refetch: async () => {} }) },
});
mock.module("@/features/lists/use-list-messages", {
  namedExports: { useListMessages: () => ({ sendSystem: { mutate: () => {} } }) },
});
mock.module("@/features/lists/ListChatPanel", { namedExports: { ListChatPanel: () => h("div", null, "chat timeline") } });
mock.module("@/features/lists/components/ListInviteDialog", { namedExports: { ListInviteDialog: () => null } });
mock.module("@/features/lists/components/ListMembersSection", { namedExports: { ListMembersSection: () => null } });
mock.module("@/features/lists/components/ListThingsSection", { namedExports: { ListThingsSection: () => h("div", null, "things section") } });
mock.module("@/features/people/directory", {
  namedExports: {
    matchAvatarByName: () => null,
    matchProfile: () => null,
    useAvatarUrl: () => null,
    getProfileIdentities: async () => [],
    fetchProfileIdentities: async () => [],
    fetchProfileIdentitiesByIds: async () => [],
    useProfileDirectory: () => [],
    useProfileDirectoryQuery: () => ({ data: [] }),
    ProfileDirectoryContext: createContext([]),
    DEFAULT_AVATARS: {},
  },
});
mock.module("@/features/people/use-assignable", { namedExports: { useAssignablePeople: () => [] } });
mock.module("@/features/things/rpc", {
  namedExports: { rpcAddListMember: async () => {}, rpcChangeListRole: async () => {}, rpcRemoveListMember: async () => {} },
});
mock.module("@/features/code-activity/CodeActivityBoundary", { namedExports: { CodeActivityBoundary: ({ children }) => children } });
mock.module("@/features/code-activity/use-code-activity-enabled", { namedExports: { useCodeActivityEnabled: () => false } });
mock.module("@/features/designs/DesignsBoundary", { namedExports: { DesignsBoundary: ({ children }) => children } });
mock.module("@/features/qa/QaBoundary", { namedExports: { QaBoundary: ({ children }) => children } });
mock.module("@/features/qa/use-qa-enabled", { namedExports: { useQaEnabled: () => false } });
// Radix menus need pointer events jsdom lacks; a flat stand-in keeps every item clickable.
mock.module("@/components/ui/dropdown-menu", {
  namedExports: {
    DropdownMenu: ({ children }) => h(Fragment, null, children),
    DropdownMenuTrigger: ({ children }) => h(Fragment, null, children),
    DropdownMenuContent: ({ children }) => h("div", { role: "menu" }, children),
    DropdownMenuItem: ({ children, onClick }) => h("button", { type: "button", role: "menuitem", onClick: (e) => onClick?.(e) }, children),
  },
});

const { ScheduleMeetingDialog } = await import("@/features/lists/ScheduleMeetingDialog");
const { Route } = await import("@/routes/lists.$listId");
const ListDetailPage = Route.component;

let qc;
beforeEach(() => {
  resetDb();
  toasts.length = 0;
  currentListId = crypto.randomUUID();
  currentList = listRow("collaborator");
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: 0 } } });
});
afterEach(() => cleanup());

function listRow(role, extra = {}) {
  return {
    id: currentListId, name: "Launch", context: "work", role, description: null, coverUrl: null,
    ownerLine: role === "owner" ? "Owned by you" : "Owned by Ravi", ownerActorId: role === "owner" ? "actor-me" : "actor-ravi",
    members: [
      { profileId: role === "owner" ? ME : RAVI, name: role === "owner" ? "Me" : "Ravi", role: "owner", initials: "O" },
      { profileId: role === "owner" ? RAVI : ME, name: role === "owner" ? "Ravi" : "Me", role: "collaborator", initials: "C" },
    ],
    memberCount: 2, thingCount: 0, doneCount: 0, inProgressCount: 0, unread: 0, latestActivity: "", updatedAt: "", ...extra,
  };
}
function meetingRow(title, startsInMin, durationMin, createdBy = ME) {
  const start = new Date(Date.now() + startsInMin * 60_000);
  return {
    id: crypto.randomUUID(), list_id: currentListId, title,
    starts_at: start.toISOString(), ends_at: new Date(start.getTime() + durationMin * 60_000).toISOString(), created_by: createdBy,
  };
}
/** datetime-local value (local time), as the start field produces. */
function localInput(date) {
  const p = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}`;
}
const settle = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

const openChanges = [];
async function mountDialog() {
  openChanges.length = 0;
  await act(async () => {
    render(h(QueryClientProvider, { client: qc }, h(ScheduleMeetingDialog, { listId: currentListId, open: true, onOpenChange: (v) => openChanges.push(v) })));
  });
}
async function fill({ title, start, duration }) {
  if (title !== undefined) await act(async () => { fireEvent.change(screen.getByLabelText("Title"), { target: { value: title } }); });
  if (start !== undefined) await act(async () => { fireEvent.change(screen.getByLabelText("Starts"), { target: { value: start } }); });
  if (duration !== undefined) await act(async () => { fireEvent.change(screen.getByLabelText("Duration"), { target: { value: String(duration) } }); });
}
const scheduleButton = () => screen.getByRole("button", { name: /^(Schedule|Scheduling…)$/ });
async function clickSchedule() {
  await act(async () => { fireEvent.click(scheduleButton()); });
  await settle();
}
const errors = () => toasts.filter(([k]) => k === "error").map(([, m]) => m);

// ── MEET-001: Schedule Meeting dialog ───────────────────────────────────────
test("MEET-001: the Schedule Meeting dialog offers a title (e.g. Design Review), a start and the five durations", async () => {
  await mountDialog();
  assert.ok(screen.getByText("Schedule Meeting"));
  assert.equal(screen.getByLabelText("Title").placeholder, "e.g. Design Review");
  assert.ok(screen.getByLabelText("Starts"));
  const options = [...screen.getByLabelText("Duration").querySelectorAll("option")].map((o) => o.textContent);
  assert.deepEqual(options, ["15 min", "30 min", "45 min", "1 hour", "1.5 hours"]);
  assert.equal(screen.getByLabelText("Duration").value, "30", "30 min is the default");
});

test("MEET-001: Schedule calls create_list_meeting with the trimmed title, start and start + duration, then toasts Meeting scheduled.", async () => {
  const start = new Date(Date.now() + 2 * 86_400_000);
  start.setSeconds(0, 0);
  await mountDialog();
  await fill({ title: "  Design Review  ", start: localInput(start), duration: 90 });
  await clickSchedule();
  assert.equal(db.rpcCalls.length, 1);
  const [name, args] = db.rpcCalls[0];
  assert.equal(name, "create_list_meeting");
  assert.deepEqual(args, {
    p_list_id: currentListId,
    p_title: "Design Review",
    p_starts_at: start.toISOString(),
    p_ends_at: new Date(start.getTime() + 90 * 60_000).toISOString(),
  });
  assert.deepEqual(toasts.at(-1), ["ok", "Meeting scheduled."]);
  assert.deepEqual(openChanges, [false], "the dialog closes");
});

test("MEET-001: while scheduling the button reads Scheduling… and is disabled", async () => {
  let release;
  db.rpc = () => new Promise((r) => { release = () => r({ data: "m1", error: null }); });
  await mountDialog();
  await fill({ title: "Standup", start: localInput(new Date(Date.now() + 86_400_000)) });
  await act(async () => { fireEvent.click(scheduleButton()); });
  await waitFor(() => assert.equal(scheduleButton().textContent, "Scheduling…"));
  assert.equal(scheduleButton().disabled, true);
  await act(async () => { release(); });
  await settle();
  assert.deepEqual(toasts.at(-1), ["ok", "Meeting scheduled."]);
});

// ── MEET-002: invalid input ─────────────────────────────────────────────────
test("MEET-002: without a title the dialog says Give the meeting a title. and schedules nothing", async () => {
  await mountDialog();
  await fill({ title: "   ", start: localInput(new Date(Date.now() + 86_400_000)) });
  await clickSchedule();
  assert.deepEqual(errors(), ["Give the meeting a title."]);
  assert.equal(db.rpcCalls.length, 0);
  assert.deepEqual(openChanges, [], "the dialog stays open");
});

test("MEET-002: without a start the dialog says Pick a start time.", async () => {
  await mountDialog();
  await fill({ title: "Standup" });
  await clickSchedule();
  assert.deepEqual(errors(), ["Pick a start time."]);
  assert.equal(db.rpcCalls.length, 0);
});

test("MEET-002: an unreadable start says That start time isn't valid.", async () => {
  await mountDialog();
  await fill({ title: "Standup", start: "not a date" });
  await clickSchedule();
  assert.deepEqual(errors(), ["That start time isn't valid."]);
  assert.equal(db.rpcCalls.length, 0);
});

test("MEET-002: a server refusal for a view-only caller shows a permission error and keeps the dialog open", async () => {
  db.rpc = () => ({ data: null, error: { code: "42501", message: "You don't have permission to schedule a meeting on this list." } });
  await mountDialog();
  await fill({ title: "Standup", start: localInput(new Date(Date.now() + 86_400_000)) });
  await clickSchedule();
  assert.equal(db.rpcCalls.length, 1);
  assert.match(errors().at(-1), /permission/i);
  assert.equal(toasts.some(([k]) => k === "ok"), false, "no Meeting scheduled. toast");
  assert.deepEqual(openChanges, []);
});

// ── MEET-003: a start in the past ───────────────────────────────────────────
test("MEET-003: a start time in the past is refused with a message, not scheduled and hidden", async () => {
  await mountDialog();
  await fill({ title: "Yesterday's sync", start: localInput(new Date(Date.now() - 86_400_000)), duration: 30 });
  await clickSchedule();
  assert.equal(db.rpcCalls.length, 0, "a meeting that has already ended is not created");
  assert.equal(toasts.some(([k, m]) => k === "ok" && m === "Meeting scheduled."), false, "Meeting scheduled. is not shown");
  assert.equal(errors().length, 1, "the user is told why");
});

// ── The List page Chat tab ──────────────────────────────────────────────────
async function mountChatTab() {
  await act(async () => { render(h(QueryClientProvider, { client: qc }, h(ListDetailPage))); });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Chat" })); });
  await settle();
}
const overview = () => screen.getByRole("complementary", { name: "List overview" });

test("MEET-001: on the List Chat tab, Schedule opens the Schedule Meeting dialog", async () => {
  await mountChatTab();
  assert.equal(screen.queryByText("Schedule Meeting"), null);
  await act(async () => { fireEvent.click(within(overview()).getByRole("button", { name: "Schedule" })); });
  await waitFor(() => assert.ok(screen.getByText("Schedule Meeting")));
});

// ── MEET-004: Upcoming meetings states ──────────────────────────────────────
test("MEET-004: while meetings load, a status region reads Loading meetings", async () => {
  db.meetingsGate = new Promise(() => {});
  await mountChatTab();
  assert.ok(within(overview()).getByRole("status", { name: "Loading meetings" }));
  assert.equal(within(overview()).queryByText("No meetings scheduled."), null, "loading is not empty");
});

test("MEET-004: a failed read says Couldn't load meetings. and Retry reads again", async () => {
  db.meetingsError = { message: "upstream timeout", code: "57014" };
  await mountChatTab();
  await waitFor(() => assert.ok(within(overview()).getByText("Couldn't load meetings.")));
  assert.equal(within(overview()).queryByText("No meetings scheduled."), null, "an error is not empty");
  const reads = db.meetingReads;
  db.meetingsError = null;
  db.meetings = [meetingRow("Recovered sync", 60, 30)];
  await act(async () => { fireEvent.click(within(overview()).getByRole("button", { name: "Retry" })); });
  await waitFor(() => assert.ok(within(overview()).getByText("Recovered sync")));
  assert.ok(db.meetingReads > reads);
});

test("MEET-004: with no upcoming meetings it says No meetings scheduled.", async () => {
  db.meetings = [meetingRow("Already ended", -120, 30)];
  await mountChatTab();
  await waitFor(() => assert.ok(within(overview()).getByText("No meetings scheduled.")));
  assert.equal(within(overview()).queryByText("Already ended"), null);
});

test("MEET-004: meetings show soonest first with their time range; See All shows the rest and Show less folds them", async () => {
  db.meetings = [1, 2, 3, 4, 5].map((n) => meetingRow(`Meeting ${n}`, n * 60, 30));
  await mountChatTab();
  await waitFor(() => assert.ok(within(overview()).getByText("Meeting 1")));
  const titles = () => within(overview()).queryAllByText(/^Meeting \d$/).map((n) => n.textContent);
  assert.deepEqual(titles(), ["Meeting 1", "Meeting 2", "Meeting 3"]);
  const card = within(overview()).getByText("Meeting 1").parentElement;
  assert.match(card.textContent, /\d{1,2}:\d{2} [AP]M - \d{1,2}:\d{2} [AP]M/, "start and end time are shown");
  await act(async () => { fireEvent.click(within(overview()).getByRole("button", { name: "See All" })); });
  assert.deepEqual(titles(), ["Meeting 1", "Meeting 2", "Meeting 3", "Meeting 4", "Meeting 5"]);
  await act(async () => { fireEvent.click(within(overview()).getByRole("button", { name: "Show less" })); });
  assert.equal(titles().length, 3);
});

test("MEET-004: three or fewer meetings show no See All toggle", async () => {
  db.meetings = [meetingRow("Only one", 60, 30)];
  await mountChatTab();
  await waitFor(() => assert.ok(within(overview()).getByText("Only one")));
  assert.equal(within(overview()).queryByRole("button", { name: "See All" }), null);
});

// ── MEET-005: cancel ────────────────────────────────────────────────────────
test("MEET-005: the organizer cancels from Meeting actions; cancel_list_meeting runs and Meeting cancelled. shows", async () => {
  const row = meetingRow("Design Review", 120, 30, ME);
  db.meetings = [row];
  await mountChatTab();
  await waitFor(() => assert.ok(within(overview()).getByText("Design Review")));
  assert.ok(within(overview()).getByRole("button", { name: "Meeting actions" }));
  await act(async () => { fireEvent.click(within(overview()).getByRole("menuitem", { name: "Cancel meeting" })); });
  await settle();
  assert.deepEqual(db.rpcCalls, [["cancel_list_meeting", { p_meeting_id: row.id }]]);
  assert.deepEqual(toasts.at(-1), ["ok", "Meeting cancelled."]);
});

test("MEET-005: a collaborator who did not organize the meeting gets no Meeting actions menu", async () => {
  currentList = listRow("collaborator");
  db.meetings = [meetingRow("Ravi's review", 120, 30, RAVI)];
  await mountChatTab();
  await waitFor(() => assert.ok(within(overview()).getByText("Ravi's review")));
  assert.equal(within(overview()).queryByRole("button", { name: "Meeting actions" }), null);
  assert.equal(within(overview()).queryByRole("menuitem", { name: "Cancel meeting" }), null);
});

test("MEET-005: the List owner can cancel a meeting another member organized", async () => {
  currentList = listRow("owner");
  const row = meetingRow("Ravi's review", 120, 30, RAVI);
  db.meetings = [row];
  await mountChatTab();
  await waitFor(() => assert.ok(within(overview()).getByText("Ravi's review")));
  assert.ok(within(overview()).queryByRole("button", { name: "Meeting actions" }), "the owner sees Meeting actions");
  await act(async () => { fireEvent.click(within(overview()).getByRole("menuitem", { name: "Cancel meeting" })); });
  await settle();
  assert.deepEqual(db.rpcCalls, [["cancel_list_meeting", { p_meeting_id: row.id }]]);
});

test("MEET-005: a refused cancel shows the server's reason and the meeting stays", async () => {
  db.rpc = () => ({ data: null, error: { code: "P0001", message: "Only the organizer or list owner can cancel this meeting." } });
  db.meetings = [meetingRow("Design Review", 120, 30, ME)];
  await mountChatTab();
  await waitFor(() => assert.ok(within(overview()).getByText("Design Review")));
  await act(async () => { fireEvent.click(within(overview()).getByRole("menuitem", { name: "Cancel meeting" })); });
  await settle();
  assert.deepEqual(errors().at(-1), "Only the organizer or list owner can cancel this meeting.");
  assert.equal(toasts.some(([k, m]) => k === "ok" && m === "Meeting cancelled."), false);
  assert.ok(within(overview()).getByText("Design Review"));
});
