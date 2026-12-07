import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, afterEach, beforeEach } from "node:test";
import { createElement as h, Fragment, act } from "react";
import { render, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { format } from "date-fns";

/**
 * Catalogue 02 (Court and Things), web Thing detail rows:
 * CATCH-009, CATCH-016, CATCH-019, SNOOZE-008, DESC-010, ACT-004, ACT-007,
 * ACT-009, ACT-010, ACT-011, ACT-014, ASSIGN-009, DUE-011, SOLVED-005.
 *
 * The real ThingDetailContent, ThingStatusControls, capabilities and
 * optimistic-patch helpers run. Only the boundaries are scripted: the rpc
 * module, Supabase, toasts, the Thing read (served from the React Query
 * cache so optimistic patches and rollbacks are visible), the personal
 * snooze read, buckets, and the rich-text description editor (replaced by a
 * stub that records the canEdit it is given). Radix dropdowns are rendered
 * flat so their items can be clicked in jsdom.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
// Radix Popover (the Court due picker) checks these browser globals.
for (const name of ["Element", "Node", "SVGElement", "DocumentFragment", "DOMRect"]) globalThis[name] ??= window[name];

const THING_ID = "11111111-1111-4111-8111-111111111111";
const ME = { id: "actor-me", name: "Me", initials: "ME" };
const RAVI = { id: "actor-ravi", name: "Ravi", initials: "RA" };
const PRIYA = { id: "actor-priya", name: "Priya", initials: "PR" };

/* ---------- scripted boundaries ---------- */

const state = {
  calls: [],
  impl: {},
  notices: { success: [], error: [], info: [] },
  snooze: new Map(),
  buckets: [],
  description: [],
};

function resetState() {
  state.calls = [];
  state.impl = {};
  state.notices = { success: [], error: [], info: [] };
  state.snooze = new Map();
  state.buckets = [];
  state.description = [];
}

const rpcNames = [
  "rpcUnsnoozeThing", "rpcSetOwnerImportance", "rpcSnoozeThing", "rpcSetMyCourtLane", "rpcComment",
  "rpcAddThingFile", "rpcAddToBucket", "rpcAssignOutsideKatalist", "rpcCancelThing", "rpcCatchThing",
  "rpcCatchAndStart", "rpcNudgeThing", "rpcReopenThing", "rpcRemoveFromBucket", "rpcReassignThing",
  "rpcSetDue", "rpcSetPersonalPace", "rpcSetWorkStatus", "rpcShred", "rpcSortThing",
];
const rpcExports = { isUuid: () => true };
for (const name of rpcNames) {
  rpcExports[name] = async (...args) => {
    state.calls.push([name, ...args]);
    const impl = state.impl[name];
    if (impl) return impl(...args);
    if (name === "rpcAssignOutsideKatalist") return { path: "/bridge/tok-1", token: "tok-1", actorId: "a", expiresAt: "" };
    return null;
  };
}
const callsOf = (name) => state.calls.filter((c) => c[0] === name);

const toastFn = (...args) => state.notices.info.push(args);
toastFn.success = (...args) => state.notices.success.push(args);
toastFn.error = (...args) => state.notices.error.push(args);
toastFn.info = (...args) => state.notices.info.push(args);
toastFn.message = (...args) => state.notices.info.push(args);
toastFn.warning = (...args) => state.notices.info.push(args);
toastFn.loading = () => "t";
toastFn.dismiss = () => {};
mock.module("sonner", { namedExports: { toast: toastFn, Toaster: () => null } });

mock.module("@/hooks/useSession", {
  namedExports: {
    getStoredDemoSession: () => null,
    useSession: () => ({ session: { user: { id: "profile-me", user_metadata: {} } }, user: { id: "profile-me" } }),
  },
});
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => false, isPreviewMode: () => false } });
mock.module("@/features/demo/identities", {
  namedExports: { currentDemoPerson: () => ({ name: "Demo" }), currentDemoActorId: () => "demo-actor" },
});
mock.module("@/features/people/resolve-actors", { namedExports: { resolveActorPeople: async () => new Map() } });
mock.module("@/features/things/local-state", {
  namedExports: {
    getSnoozedUntil: () => null,
    addCommentLocal: () => {},
    getActivity: () => [],
    getComments: () => [],
    getBucketRefs: () => [],
  },
});
mock.module("@/features/things/use-local-version", { namedExports: { useLocalVersion: () => 0 } });
mock.module("@/features/things/rpc", { namedExports: rpcExports });
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      from: () => {
        const node = {
          select: () => node, eq: () => node, is: () => node, in: () => node, gt: () => node,
          order: () => node, limit: () => node, or: () => node,
          abortSignal: async () => ({ data: [], error: null }),
          then: (resolve) => resolve({ data: [], error: null }),
        };
        return node;
      },
      rpc: async () => ({ data: null, error: null }),
      channel: () => ({ on() { return this; }, subscribe() { return this; } }),
      removeChannel: () => {},
    },
  },
});
mock.module("@/features/court/use-court", { namedExports: { useCourt: () => ({ myActorId: ME.id }) } });
// The Thing read is served straight from the ["thing", id] cache entry, so
// what the detail shows is exactly what the optimistic patch / rollback wrote.
mock.module("@/features/things/use-thing", {
  namedExports: {
    useThing: (id) => {
      const q = useQuery({ queryKey: ["thing", id], queryFn: async () => null, enabled: false });
      return { thing: q.data ?? null, isLoading: false, error: null, refetch: async () => {} };
    },
  },
});
mock.module("@/features/people/use-assignable", { namedExports: { useAssignablePeople: () => [RAVI, PRIYA] } });
mock.module("@/features/people/directory", { namedExports: { useAvatarUrl: () => null, matchAvatarByName: () => null } });
mock.module("@/features/buckets/use-buckets", {
  namedExports: { useBuckets: () => ({ buckets: state.buckets, preview: false }) },
});
mock.module("@/features/things/read-state", { namedExports: { markThingAsRead: () => {} } });
mock.module("@/lib/file-utils", {
  namedExports: { processFileForUpload: async (f) => ({ id: f.name, name: f.name, type: "other" }) },
});
mock.module("@/features/things/attachments", {
  namedExports: {
    signThingAttachmentPaths: async () => new Map(),
    uploadThingAttachment: async () => ({ id: "x", name: "x", type: "other" }),
  },
});
mock.module("@/features/things/personal-shred", { namedExports: { invalidatePersonalSurfaces: async () => {} } });
const realSnooze = await import("@/features/things/personal-snooze");
mock.module("@/features/things/personal-snooze", {
  namedExports: {
    ...realSnooze,
    usePersonalSnooze: () => ({ until: state.snooze }),
    invalidateSnoozeSurfaces: async () => {},
  },
});
mock.module("@/features/things/description/ThingDescription", {
  namedExports: {
    ThingDescription: ({ canEdit }) => {
      state.description.push(canEdit);
      return h("div", { "data-testid": "description", "data-can-edit": String(canEdit) });
    },
  },
});
const realDropdown = await import("@/components/ui/dropdown-menu");
mock.module("@/components/ui/dropdown-menu", {
  namedExports: {
    ...realDropdown,
    DropdownMenu: ({ children }) => h(Fragment, null, children),
    DropdownMenuTrigger: ({ children }) => h(Fragment, null, children),
    DropdownMenuContent: ({ children }) => h("div", { role: "menu" }, children),
    DropdownMenuItem: ({ children, onSelect, onClick, disabled }) =>
      h("button", {
        type: "button",
        role: "menuitem",
        disabled,
        onClick: (e) => { onSelect?.(e); onClick?.(e); },
      }, children),
  },
});

const { ThingDetailContent } = await import("@/features/things/ThingDetailContent");
const { InteractionBlockerProvider } = await import("@/components/katalist/InteractionBlockerProvider");
const { laneOf } = await import("@/domain/thing");

/* ---------- fixtures ---------- */

function makeThing(over = {}) {
  const now = new Date().toISOString();
  return {
    id: THING_ID,
    title: "Send the audit pack",
    creator: ME,
    owner: ME,
    assignee: ME,
    acknowledgement: "caught",
    workStatus: "under_progress",
    ownerImportance: "next",
    personalPace: "next",
    dueAt: null,
    dueHasTime: false,
    context: "work",
    listId: null,
    listName: null,
    cancelledAt: null,
    sortedAt: null,
    caughtAt: now,
    updatedAt: now,
    ...over,
  };
}
/** Ravi asked me; I have not caught it yet. */
const waitingForMe = (over = {}) => makeThing({
  creator: RAVI, owner: RAVI, assignee: ME, acknowledgement: "waiting_for_catch", workStatus: "not_started",
  personalPace: null, caughtAt: null, ...over,
});
/** I own it, Ravi holds it. */
const ownedHeldByRavi = (over = {}) => makeThing({
  assignee: RAVI, acknowledgement: "waiting_for_catch", workStatus: "not_started", personalPace: null, caughtAt: null, ...over,
});
const sortedOwned = (over = {}) => makeThing({ workStatus: "sorted", sortedAt: new Date().toISOString(), ...over });
const cancelledOwned = (over = {}) => ownedHeldByRavi({ workStatus: "cancelled", cancelledAt: new Date().toISOString(), ...over });

function newClient() {
  // Queries keep their data (no gc timer is scheduled for Infinity);
  // mutations must use gcTime 0 or node --test never exits.
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: 0 } },
  });
}

let qc;
async function mount(thing, { variant = "court", copies = 1 } = {}) {
  qc = newClient();
  qc.setQueryData(["thing", thing.id], thing);
  const children = Array.from({ length: copies }, (_, i) =>
    h("div", { key: i, "data-testid": `detail-${i}` }, h(ThingDetailContent, { initialThing: thing, variant })));
  let utils;
  await act(async () => {
    utils = render(h(QueryClientProvider, { client: qc }, h(InteractionBlockerProvider, null, ...children)));
  });
  return utils;
}
const cached = () => qc.getQueryData(["thing", THING_ID]);
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 15)); });
const click = (el) => act(async () => { fireEvent.click(el); });
const button = (name, root = screen) => root.queryByRole("button", { name });
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};
/** PaceSegmentedControl renders an editable pace as a labelled group of pressable buttons. */
const paceEditable = () =>
  screen.queryAllByRole("group").some((g) => /pace/i.test(g.getAttribute("aria-label") ?? ""));
async function openMore(root = screen) {
  const more = button("Show more Thing actions", root);
  if (more) await click(more);
  return Boolean(more);
}

beforeEach(resetState);
afterEach(() => { cleanup(); qc?.clear(); });

/* ================= P1 ================= */

test("CATCH-009: the Court variant offers one Catch (catch-and-start) and no status selector, catch-only button or Actions menu", async () => {
  await mount(waitingForMe(), { variant: "court" });
  await openMore();
  assert.equal(screen.queryByText("Work Status"), null, "no Work Status selector");
  assert.equal(button(/^Not Started/), null, "no Not Started status button");
  assert.equal(button(/^Under Progress/), null, "no Under Progress status button");
  assert.equal(button(/Caught It/), null, "no catch-only button");
  assert.equal(button(/^(Change status|Start|Actions)$/), null, "no Change status / Start / Actions control");
  await click(button(/^Catch$/));
  await settle();
  assert.equal(callsOf("rpcCatchAndStart").length, 1, "Catch runs catch_and_start");
  assert.equal(callsOf("rpcCatchThing").length, 0, "Catch never runs a catch-only write");
  assert.equal(callsOf("rpcSetWorkStatus").length, 0);
});

test("CATCH-009: the default variant offers no Work Status selector and no catch-only \"Caught It\" button", async () => {
  await mount(waitingForMe(), { variant: "default" });
  const statusHeading = Boolean(screen.queryByText("Work Status"));
  const statusButtons = Boolean(button(/^Not Started/) || button(/^Under Progress/));
  await openMore();
  const caughtIt = Boolean(button(/Caught It/));
  assert.deepEqual(
    { statusHeading, statusButtons, caughtIt },
    { statusHeading: false, statusButtons: false, caughtIt: false },
    "default variant must not offer status changes or a catch-only Catch",
  );
});

test("ACT-004: the owner of a cancelled Thing gets a Reopen control in the Court detail that calls reopen", async () => {
  await mount(cancelledOwned(), { variant: "court" });
  await openMore();
  const reopen = button(/Reopen/i);
  assert.ok(reopen, "a Reopen control is offered to the owner of a cancelled Thing");
  await click(reopen);
  await settle();
  assert.deepEqual(callsOf("rpcReopenThing").map((c) => c[1]), [THING_ID]);
});

test("ACT-004: the owner of a cancelled Thing gets a Reopen control in the default detail that calls reopen", async () => {
  await mount(cancelledOwned(), { variant: "default" });
  await openMore();
  const reopen = button(/Reopen/i);
  assert.ok(reopen, "a Reopen control is offered to the owner of a cancelled Thing");
  await click(reopen);
  await settle();
  assert.deepEqual(callsOf("rpcReopenThing").map((c) => c[1]), [THING_ID]);
});

test("ACT-004: a cancelled Thing offers no Reopen to someone who is not the owner", async () => {
  await mount(cancelledOwned({ owner: RAVI, creator: RAVI, assignee: ME }), { variant: "court" });
  await openMore();
  assert.equal(button(/Reopen/i), null);
});

/* ================= P2 ================= */

test("CATCH-016: Catch from the Thing detail puts the Thing in the owner's importance lane, not a hard-coded Next", async () => {
  const pending = deferred();
  state.impl.rpcCatchAndStart = () => pending.promise;
  await mount(waitingForMe({ ownerImportance: "later" }), { variant: "court" });
  await click(button(/^Catch$/));
  const optimistic = cached();
  assert.equal(optimistic.acknowledgement, "caught", "the optimistic patch applied");
  const lane = laneOf(optimistic);
  await act(async () => { pending.resolve(); });
  await settle();
  assert.equal(lane, "later", `optimistic lane should follow ownerImportance "later" (personalPace was ${optimistic.personalPace})`);
});

test("CATCH-019: Catch with an expired session shows the not-authenticated error and leaves the Thing unchanged", async () => {
  state.impl.rpcCatchAndStart = async () => { throw new Error("not authenticated"); };
  await mount(waitingForMe(), { variant: "court" });
  await click(button(/^Catch$/));
  await settle();
  assert.ok(state.notices.error.some((a) => /not authenticated/i.test(String(a[0]))), `error toast: ${JSON.stringify(state.notices.error.map((a) => a[0]))}`);
  assert.equal(cached().acknowledgement, "waiting_for_catch", "acknowledgement rolled back");
  assert.equal(cached().workStatus, "not_started", "work status rolled back");
  assert.ok(button(/^Catch$/), "Catch is still offered");
  assert.equal(state.notices.success.length, 0);
});

test("CATCH-019: Mark Sorted with an expired session shows the not-authenticated error and leaves the Thing unchanged", async () => {
  state.impl.rpcSortThing = async () => { throw new Error("not authenticated"); };
  await mount(makeThing(), { variant: "court" });
  await click(button(/Mark Sorted/));
  await settle();
  assert.ok(state.notices.error.some((a) => /not authenticated/i.test(String(a[0]))), `error toast: ${JSON.stringify(state.notices.error.map((a) => a[0]))}`);
  assert.equal(cached().workStatus, "under_progress", "work status rolled back");
  assert.equal(cached().sortedAt, null, "sortedAt rolled back");
  assert.ok(button(/Mark Sorted/), "Mark Sorted is still offered");
});

test("SNOOZE-008: the detail Snooze menu offers 1 hour / 6 hours / Next day and 6 hours snoozes for six hours", async () => {
  await mount(makeThing(), { variant: "court" });
  assert.ok(button(/Snooze/), "Snooze trigger present");
  const labels = screen.getAllByRole("menuitem").map((n) => n.textContent).filter((t) => /hour|day/i.test(t));
  assert.deepEqual(labels, ["1 hour", "6 hours", "Next day"]);
  const before = Date.now();
  await click(screen.getByRole("menuitem", { name: "6 hours" }));
  await settle();
  const [call] = callsOf("rpcSnoozeThing");
  assert.equal(call?.[1], THING_ID);
  const delta = call[2].getTime() - before;
  assert.ok(Math.abs(delta - 6 * 3600_000) < 60_000, `snoozed ~6 h ahead (got ${Math.round(delta / 60000)} min)`);
  assert.deepEqual(state.notices.success.map((a) => a[0]), ["Snoozed for 6 hours."]);
});

test("SNOOZE-008: Next day snoozes until 9 AM tomorrow and says so", async () => {
  await mount(makeThing(), { variant: "court" });
  await click(screen.getByRole("menuitem", { name: "Next day" }));
  await settle();
  const until = callsOf("rpcSnoozeThing")[0][2];
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  assert.equal(until.getDate(), tomorrow.getDate());
  assert.equal(until.getHours(), 9);
  assert.equal(until.getMinutes(), 0);
  assert.deepEqual(state.notices.success.map((a) => a[0]), ["Snoozed until tomorrow, 9 AM."]);
});

test("SNOOZE-008: a snoozed Thing shows \"Until <MMM d, h:mm a>\" and Wake now calls unsnooze and says it is back", async () => {
  const until = new Date(Date.now() + 3 * 3600_000).toISOString();
  state.snooze = new Map([[THING_ID, until]]);
  for (const variant of ["court", "default"]) {
    resetState();
    state.snooze = new Map([[THING_ID, until]]);
    await mount(makeThing(), { variant });
    assert.ok(screen.getByText(`Until ${format(new Date(until), "MMM d, h:mm a")}`), `${variant}: Until label`);
    assert.equal(screen.queryAllByRole("menuitem").filter((n) => /hour|day/i.test(n.textContent)).length, 0, `${variant}: no snooze menu while snoozed`);
    await click(button("Wake now"));
    await settle();
    assert.deepEqual(callsOf("rpcUnsnoozeThing").map((c) => c[1]), [THING_ID], `${variant}: unsnooze_thing called`);
    assert.deepEqual(state.notices.success.map((a) => a[0]), ["Thing is back in your Court."], `${variant}: toast`);
    cleanup();
  }
});

test("DESC-010: the owner cannot edit the description of a sorted Thing", async () => {
  for (const variant of ["court", "default"]) {
    state.description = [];
    await mount(sortedOwned(), { variant });
    assert.equal(state.description.at(-1), false, `${variant}: canEdit must be false on a sorted Thing`);
    cleanup();
  }
});

test("DESC-010: the owner cannot edit the description of a cancelled Thing", async () => {
  for (const variant of ["court", "default"]) {
    state.description = [];
    await mount(cancelledOwned(), { variant });
    assert.equal(state.description.at(-1), false, `${variant}: canEdit must be false on a cancelled Thing`);
    cleanup();
  }
});

test("DESC-010: the owner can still edit the description of an active Thing (control)", async () => {
  await mount(makeThing(), { variant: "court" });
  assert.equal(state.description.at(-1), true);
});

test("ACT-007: \"Shred for me\" on a sorted Thing in the default detail shreds it and says so", async () => {
  await mount(sortedOwned(), { variant: "default" });
  assert.ok(await openMore(), "more actions offered on a sorted Thing");
  await click(button("Shred for me"));
  await settle();
  assert.deepEqual(callsOf("rpcShred").map((c) => c[1]), [THING_ID]);
  assert.deepEqual(state.notices.success.map((a) => a[0]), ["Shredded from your surfaces."]);
});

test("ACT-007: \"Shred for me\" is offered on an active Thing I neither own nor hold, and not on my own active Thing (default detail)", async () => {
  await mount(makeThing({ owner: RAVI, creator: RAVI, assignee: PRIYA, acknowledgement: "waiting_for_catch", workStatus: "not_started" }), { variant: "default" });
  await openMore();
  assert.ok(button("Shred for me"), "offered to a bystander");
  cleanup();
  await mount(makeThing(), { variant: "default" });
  await openMore();
  assert.equal(button("Shred for me"), null, "not offered on my own active Thing");
});

test("ACT-007: \"Shred for me\" is reachable on a sorted Thing in the Court detail (the variant every caller uses)", async () => {
  await mount(sortedOwned(), { variant: "court" });
  await openMore();
  assert.ok(button("Shred for me"), "Shred for me is offered on a terminal Thing");
});

test("ACT-007: \"Shred for me\" is reachable in the Court detail for a Thing I neither own nor hold", async () => {
  await mount(makeThing({ owner: RAVI, creator: RAVI, assignee: PRIYA, acknowledgement: "waiting_for_catch", workStatus: "not_started" }), { variant: "court" });
  await openMore();
  assert.ok(button("Shred for me"), "Shred for me is offered to a bystander");
});

test("SOLVED-005: the control probes detect due, cancel and pace controls on an active Thing I own and hold (control)", async () => {
  await mount(makeThing(), { variant: "court" });
  await openMore();
  assert.deepEqual(
    { editDue: Boolean(button(/^(Edit|Add) due date$/)), cancel: Boolean(button(/Cancel Thing/)), pace: paceEditable(), status: Boolean(button(/^Mark Sorted$/)) },
    { editDue: true, cancel: true, pace: true, status: true },
  );
});

test("SOLVED-005: a sorted Thing in the Court detail offers no due, cancel, pace or status controls, but still offers Shred", async () => {
  await mount(sortedOwned(), { variant: "court" });
  await openMore();
  const found = {
    editDue: Boolean(button(/^(Edit|Add) due date$/)),
    cancel: Boolean(button(/Cancel Thing/)),
    pace: paceEditable(),
    status: Boolean(button(/^(Catch|Mark Sorted|Not Started|Under Progress)$/)),
    shred: Boolean(button("Shred for me")),
  };
  assert.deepEqual(found, { editDue: false, cancel: false, pace: false, status: false, shred: true });
});

test("SOLVED-005: a sorted Thing in the default detail offers no due, cancel, pace or status controls, but still offers Shred", async () => {
  await mount(sortedOwned(), { variant: "default" });
  await openMore();
  const found = {
    editDue: Boolean(screen.queryByText("Edit Due Date")),
    cancel: Boolean(button(/Cancel Thing/)),
    pace: paceEditable(),
    status: Boolean(screen.queryByText("Work Status") || button(/Caught It/) || button(/^Sort$/)),
    shred: Boolean(button("Shred for me")),
  };
  assert.deepEqual(found, { editDue: false, cancel: false, pace: false, status: false, shred: true });
});

test("ACT-009: Nudge from the detail calls nudge and says \"Nudged <name> about “<title>”.\"", async () => {
  await mount(ownedHeldByRavi(), { variant: "default" });
  await openMore();
  await click(button(/^Nudge$/));
  await settle();
  assert.deepEqual(callsOf("rpcNudgeThing").map((c) => c[1]), [THING_ID]);
  assert.deepEqual(state.notices.success.map((a) => a[0]), ["Nudged Ravi about “Send the audit pack”."]);
});

test("ACT-009: a nudge refused by the cooldown says to give it a moment", async () => {
  state.impl.rpcNudgeThing = async () => { throw new Error("nudge cooldown: recently nudged"); };
  await mount(ownedHeldByRavi(), { variant: "default" });
  await openMore();
  await click(button(/^Nudge$/));
  await settle();
  assert.deepEqual(state.notices.error.map((a) => a[0]), ["Give it a moment — this one was just nudged."]);
  assert.equal(state.notices.success.length, 0);
});

test("ACT-009: Nudge is not offered when I hold the Thing myself", async () => {
  await mount(makeThing(), { variant: "default" });
  await openMore();
  assert.equal(button(/^Nudge$/), null);
});

test("ACT-010: choosing a Bucket from the Court detail adds the Thing and says \"Added to Bucket.\"", async () => {
  state.buckets = [{ id: "b-ops", name: "Ops", thingIds: [] }, { id: "b-home", name: "Home jobs", thingIds: [THING_ID] }];
  await mount(makeThing(), { variant: "court" });
  await click(screen.getByRole("menuitem", { name: /Ops/ }));
  await settle();
  assert.deepEqual(callsOf("rpcAddToBucket").map((c) => c.slice(1)), [["b-ops", THING_ID]]);
  assert.deepEqual(state.notices.success.map((a) => a[0]), ["Added to Bucket."]);
});

test("ACT-010: choosing a linked Bucket from the Court detail removes the Thing and says \"Removed from Bucket.\"", async () => {
  state.buckets = [{ id: "b-ops", name: "Ops", thingIds: [] }, { id: "b-home", name: "Home jobs", thingIds: [THING_ID] }];
  await mount(makeThing(), { variant: "court" });
  await click(screen.getByRole("menuitem", { name: /Home jobs/ }));
  await settle();
  assert.deepEqual(callsOf("rpcRemoveFromBucket").map((c) => c.slice(1)), [["b-home", THING_ID]]);
  assert.equal(callsOf("rpcAddToBucket").length, 0);
  assert.deepEqual(state.notices.success.map((a) => a[0]), ["Removed from Bucket."]);
});

test("ACT-010: the default detail's remove chip and Bucket picker toggle membership", async () => {
  state.buckets = [{ id: "b-ops", name: "Ops", thingIds: [] }, { id: "b-home", name: "Home jobs", thingIds: [THING_ID] }];
  await mount(makeThing(), { variant: "default" });
  await click(button("Remove from Home jobs"));
  await settle();
  const picker = screen.getAllByRole("combobox").find((n) => n.tagName === "SELECT");
  await act(async () => { fireEvent.change(picker, { target: { value: "b-ops" } }); });
  await settle();
  assert.deepEqual(callsOf("rpcRemoveFromBucket").map((c) => c.slice(1)), [["b-home", THING_ID]]);
  assert.deepEqual(callsOf("rpcAddToBucket").map((c) => c.slice(1)), [["b-ops", THING_ID]]);
  assert.deepEqual(state.notices.success.map((a) => a[0]), ["Removed from Bucket.", "Added to Bucket."]);
});

test("ACT-011: Assign outside Katalist surfaces the missing email-or-phone error and issues no link", async () => {
  state.impl.rpcAssignOutsideKatalist = async () => { throw new Error("An email or phone number is required."); };
  await mount(ownedHeldByRavi(), { variant: "default" });
  await openMore();
  await click(button(/Assign outside Katalist/));
  await act(async () => { fireEvent.change(screen.getByPlaceholderText("Display name"), { target: { value: "Dr Rao" } }); });
  await click(button("Create Bridge link"));
  await settle();
  assert.deepEqual(callsOf("rpcAssignOutsideKatalist").map((c) => c[1]), [{ thingId: THING_ID, displayName: "Dr Rao", email: "", phone: "" }]);
  assert.deepEqual(state.notices.error.map((a) => a[0]), ["An email or phone number is required."]);
  assert.equal(button("Copy link"), null, "no Bridge link shown");
});

test("ACT-011: Assign outside Katalist surfaces the missing display-name error", async () => {
  state.impl.rpcAssignOutsideKatalist = async () => { throw new Error("A display name is required."); };
  await mount(ownedHeldByRavi(), { variant: "default" });
  await openMore();
  await click(button(/Assign outside Katalist/));
  await act(async () => { fireEvent.change(screen.getByPlaceholderText("Email"), { target: { value: "rao@example.test" } }); });
  await click(button("Create Bridge link"));
  await settle();
  assert.deepEqual(state.notices.error.map((a) => a[0]), ["A display name is required."]);
});

test("ACT-011: a valid outside assignment shows the Bridge link and Copy link copies it (\"Bridge link copied.\")", async () => {
  const copied = [];
  Object.defineProperty(globalThis.navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (t) => { copied.push(t); } },
  });
  await mount(ownedHeldByRavi(), { variant: "default" });
  await openMore();
  await click(button(/Assign outside Katalist/));
  await act(async () => {
    fireEvent.change(screen.getByPlaceholderText("Display name"), { target: { value: "Dr Rao" } });
    fireEvent.change(screen.getByPlaceholderText("Phone"), { target: { value: "+919000000009" } });
  });
  await click(button("Create Bridge link"));
  await settle();
  assert.ok(screen.getByText("/bridge/tok-1"));
  await click(button("Copy link"));
  await settle();
  assert.deepEqual(copied, [`${window.location.origin}/bridge/tok-1`]);
  assert.deepEqual(state.notices.success.map((a) => a[0]), ["Bridge opened. Share this link.", "Bridge link copied."]);
});

test("ACT-011: Assign outside Katalist is not offered to a non-owner or on a terminal Thing", async () => {
  await mount(waitingForMe(), { variant: "default" });
  await openMore();
  assert.equal(button(/Assign outside Katalist/), null, "not for the assignee");
  cleanup();
  await mount(sortedOwned(), { variant: "default" });
  await openMore();
  assert.equal(button(/Assign outside Katalist/), null, "not on a sorted Thing");
});

test("ACT-014: while a Catch is in flight the detail's controls are disabled and a second press writes nothing", async () => {
  const pending = deferred();
  state.impl.rpcCatchAndStart = () => pending.promise;
  await mount(waitingForMe(), { variant: "court" });
  const catchBtn = button(/^Catch$/);
  await click(catchBtn);
  await settle();
  const disabled = {
    catch: catchBtn.disabled,
    reassign: button(/Reassign/).disabled,
    snooze: button(/Snooze/).disabled,
    bucket: button(/Add to Bucket/).disabled,
  };
  await click(catchBtn);
  const writesWhileBusy = callsOf("rpcCatchAndStart").length;
  await act(async () => { pending.resolve(); });
  await settle();
  assert.deepEqual(disabled, { catch: true, reassign: true, snooze: true, bucket: true });
  assert.equal(writesWhileBusy, 1, "one write at a time");
});

test("ACT-014: two open detail panels on the same Thing cannot run two Catch writes at once", async () => {
  const pending = deferred();
  state.impl.rpcCatchAndStart = () => pending.promise;
  await mount(waitingForMe(), { variant: "court", copies: 2 });
  // Both presses land before either panel re-renders, as on two open surfaces.
  const first = within(screen.getByTestId("detail-0")).getByRole("button", { name: /^Catch$/ });
  const second = within(screen.getByTestId("detail-1")).getByRole("button", { name: /^Catch$/ });
  await act(async () => { fireEvent.click(first); fireEvent.click(second); });
  await settle();
  const writes = callsOf("rpcCatchAndStart").length;
  await act(async () => { pending.resolve(); });
  await settle();
  assert.equal(writes, 1, "the cross-surface claim lets only one write through");
});

test("ACT-014: controls are enabled again once the write settles", async () => {
  const pending = deferred();
  state.impl.rpcSortThing = () => pending.promise;
  await mount(makeThing(), { variant: "court" });
  await click(button(/Mark Sorted/));
  await settle();
  assert.equal(button(/Snooze/).disabled, true);
  await act(async () => { pending.reject(new Error("network down")); });
  await settle();
  assert.equal(button(/Snooze/).disabled, false);
  assert.equal(button(/Mark Sorted/).disabled, false);
});

test("DUE-011: a failed due-date removal rolls the optimistic date back (default detail)", async () => {
  const due = new Date(Date.now() + 2 * 86400_000).toISOString();
  state.impl.rpcSetDue = async () => { throw new Error("network down"); };
  await mount(makeThing({ dueAt: due, dueHasTime: true }), { variant: "default" });
  await openMore();
  await click(button("Remove due date"));
  await settle();
  assert.deepEqual(callsOf("rpcSetDue").map((c) => c.slice(1)), [[THING_ID, null, false]]);
  assert.equal(cached().dueAt, due, "dueAt restored");
  assert.equal(cached().dueHasTime, true, "dueHasTime restored");
  assert.equal(state.notices.error.length, 1, "the failure is reported");
  assert.equal(state.notices.success.length, 0);
});

test("DUE-011: a failed due-date change from the Court due picker rolls the optimistic date back", async () => {
  const due = new Date(Date.now() + 5 * 86400_000);
  due.setHours(0, 0, 0, 0);
  state.impl.rpcSetDue = async () => { throw new Error("network down"); };
  await mount(makeThing({ dueAt: due.toISOString(), dueHasTime: false }), { variant: "court" });
  await click(button("Edit due date"));
  await click(button("Tomorrow"));
  await click(button("Apply"));
  await settle();
  assert.equal(callsOf("rpcSetDue").length, 1, "set_due attempted");
  assert.notEqual(callsOf("rpcSetDue")[0][2], due.toISOString(), "a different date was sent");
  assert.equal(cached().dueAt, due.toISOString(), "dueAt restored after the failure");
  assert.equal(state.notices.error.length, 1);
});

/* ================= P3 ================= */

test("ASSIGN-009: the Reassign button is disabled when canReassign is false and enabled when it is true", async () => {
  const cases = [
    ["sorted Thing I own", sortedOwned(), true],
    ["cancelled Thing I own", cancelledOwned(), true],
    ["Thing waiting for my Catch (assignee, not caught)", waitingForMe(), true],
    ["active Thing I own", ownedHeldByRavi(), false],
    ["Thing I hold and have caught", makeThing({ owner: RAVI, creator: RAVI }), false],
  ];
  const got = {};
  for (const [label, thing] of cases) {
    await mount(thing, { variant: "court" });
    got[label] = button(/Reassign/)?.disabled;
    cleanup();
  }
  assert.deepEqual(got, Object.fromEntries(cases.map(([label, , d]) => [label, d])));
});
