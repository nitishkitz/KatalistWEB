import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement as h } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 02 (Court and Things), web deck and lane rows: DECK-002, 003,
 * 011, 012, 021, 022; SNOOZE-001, SNOOZE-011; LANE-004, LANE-006; UNDO-007.
 *
 * Renders the real CourtLaneStack, the real ThingStackCard and the real
 * useStackGesture. Only the network (rpc, runThingAction), toasts, Coey lane
 * moves and decorative pieces (icons, avatars, chip previews) are mocked.
 * jsdom has no PointerEvent, so pointer events are dispatched as
 * MouseEvents carrying pointerId / pointerType / isPrimary.
 */

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has no pointer capture API; the gesture hook calls it on the card.
const proto = window.HTMLElement.prototype;
if (!proto.hasPointerCapture) {
  proto.hasPointerCapture = function hasPointerCapture(id) {
    return this.__capturedPointer === id;
  };
  proto.setPointerCapture = function setPointerCapture(id) {
    this.__capturedPointer = id;
  };
  proto.releasePointerCapture = function releasePointerCapture() {
    this.__capturedPointer = undefined;
  };
}

const toastCalls = [];
function record(kind) {
  return (...args) => {
    toastCalls.push({ kind, args });
  };
}
const toastFn = Object.assign(record("default"), {
  success: record("success"),
  error: record("error"),
  info: record("info"),
  warning: record("warning"),
  message: record("message"),
  dismiss: () => {},
});
mock.module("sonner", { namedExports: { toast: toastFn, Toaster: () => null } });

const rpcCalls = [];
let sortImpl = async () => {};
let snoozeImpl = async () => {};
let catchImpl = async () => {};
mock.module("@/features/things/rpc", {
  namedExports: {
    rpcSortThing: async (...args) => {
      rpcCalls.push(["sort", ...args]);
      return sortImpl(...args);
    },
    rpcSnoozeThing: async (...args) => {
      rpcCalls.push(["snooze", ...args]);
      return snoozeImpl(...args);
    },
    rpcCatchAndStart: async (...args) => {
      rpcCalls.push(["catch", ...args]);
      return catchImpl(...args);
    },
  },
});

const actionCalls = [];
let actionOutcome = { status: "performed" };
mock.module("@/features/things/run-thing-action", {
  namedExports: {
    runThingAction: async (_qc, action) => {
      actionCalls.push(action);
      return actionOutcome;
    },
  },
});

const coeyMoves = [];
mock.module("@/features/court/coey/use-coey-lane-move", {
  namedExports: {
    useCoeyLaneMove: () => ({
      dialog: null,
      move: async (thing, lane) => {
        coeyMoves.push([thing.id, lane]);
        return false;
      },
    }),
  },
});

mock.module("@/hooks/use-motion-preference", {
  namedExports: {
    getEffectiveReducedMotion: () => true,
    subscribeToMotionPreference: () => () => {},
    useMotionPreference: () => ({ reduceMotion: true, setReduceMotion: () => {} }),
  },
});

mock.module("@/features/people/directory", {
  namedExports: {
    useAvatarUrl: () => null,
    matchAvatarByName: () => null,
    fetchProfileIdentitiesByIds: async () => [],
  },
});

mock.module("@/features/court/KatalistIcon", {
  namedExports: { KatalistIcon: () => h("span", { "data-icon": "" }) },
});

mock.module("@/features/court/CourtChipPreview", {
  namedExports: {
    useCourtPreviewData: () => null,
    HoverPreview: ({ children }) => children,
    ListAvatar: () => null,
    ListPreviewCard: () => null,
    BucketPreviewCard: () => null,
  },
});

mock.module("@/features/thing-references/ThingReferenceContextMenu", {
  namedExports: {
    ThingReferenceContextMenu: ({ children }) => children,
    ThingReferenceOverflowMenu: () => null,
  },
});

const { CourtLaneStack } = await import("@/features/court/CourtLaneStack");

const ME = "actor-me";
const OWNER = "actor-owner";

function person(id, name) {
  return { id, name, initials: name.slice(0, 2).toUpperCase(), avatarUrl: null };
}

function makeThing(id, title, overrides = {}) {
  return {
    id,
    title,
    owner: person(OWNER, "Olivia Owner"),
    creator: person(OWNER, "Olivia Owner"),
    assignee: person(ME, "Maya Me"),
    acknowledgement: "caught",
    workStatus: "under_progress",
    ownerImportance: "now",
    personalPace: "now",
    dueAt: null,
    files: [],
    commentCount: 0,
    attachmentCount: 0,
    updatedAt: "2026-12-01T10:00:00.000Z",
    createdAt: "2026-12-01T09:00:00.000Z",
    ...overrides,
  };
}

function newClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
}

function renderStack({ lane = "now", things, courtThings, onOpen = () => {}, onRefresh = async () => {} }) {
  const qc = newClient();
  const utils = render(
    h(
      QueryClientProvider,
      { client: qc },
      h(CourtLaneStack, {
        lane,
        things,
        courtThings: courtThings ?? { now: [], next: [], later: [], [lane]: things },
        myActorId: ME,
        onOpen,
        onRefresh,
      }),
    ),
  );
  return { ...utils, qc };
}

function pointer(el, type, { x = 0, y = 0, id = 1, kind = "touch", primary = true, button = 0 } = {}) {
  const event = new window.MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button,
  });
  Object.defineProperty(event, "pointerId", { value: id });
  Object.defineProperty(event, "pointerType", { value: kind });
  Object.defineProperty(event, "isPrimary", { value: primary });
  el.dispatchEvent(event);
}

/** The swipeable wrapper around the active card. */
function swipeSurface(container) {
  const node = container.querySelector("[data-feedback-lane]");
  assert.ok(node, "expected the active card's swipe surface");
  return node;
}

function openButton(title) {
  return screen.getByRole("button", { name: `Open ${title}` });
}

async function swipe(target, dx, options = {}) {
  await act(async () => {
    pointer(target, "pointerdown", { x: 100, y: 100, ...options });
    pointer(target, "pointermove", { x: 100 + dx / 2, y: 101, ...options });
    pointer(target, "pointermove", { x: 100 + dx, y: 102, ...options });
    pointer(target, "pointerup", { x: 100 + dx, y: 102, ...options });
  });
}

async function flush() {
  await act(async () => {
    for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function liveRegionText(container) {
  return container.querySelector('[aria-live="polite"]')?.textContent ?? "";
}

function toastsOf(kind) {
  return toastCalls.filter((call) => call.kind === kind).map((call) => call.args[0]);
}

beforeEach(() => {
  toastCalls.length = 0;
  rpcCalls.length = 0;
  actionCalls.length = 0;
  coeyMoves.length = 0;
  sortImpl = async () => {};
  snoozeImpl = async () => {};
  catchImpl = async () => {};
  actionOutcome = { status: "performed" };
});

afterEach(() => {
  cleanup();
});

// ─── DECK-002 ────────────────────────────────────────────────────────────

test("DECK-002: a right drag of at least 54 px on a caught card removes it at once, runs sort_thing, toasts and announces", async () => {
  const first = makeThing("thing-a", "Send the board pack");
  const second = makeThing("thing-b", "Book the venue");
  let resolveSort;
  sortImpl = () => new Promise((resolve) => (resolveSort = resolve));
  const { container } = renderStack({ things: [first, second] });

  await swipe(openButton(first.title), 60);

  // Optimistic: gone before the RPC settles.
  assert.ok(screen.queryByRole("button", { name: `Open ${first.title}` }) === null);
  assert.ok(openButton(second.title), "the next card takes the top of the stack");
  assert.deepEqual(rpcCalls.filter((c) => c[0] === "sort").map((c) => c[1]), ["thing-a"]);
  assert.equal(liveRegionText(container), "Send the board pack sorted in NOW.");

  await act(async () => resolveSort());
  await flush();
  assert.deepEqual(toastsOf("success"), ["Nicely sorted."]);
});

test("DECK-002: a right drag shorter than 54 px does not sort", async () => {
  const first = makeThing("thing-a", "Send the board pack");
  renderStack({ things: [first] });

  await swipe(openButton(first.title), 50);
  await flush();

  assert.equal(rpcCalls.length, 0);
  assert.ok(openButton(first.title));
});

// ─── DECK-003 ────────────────────────────────────────────────────────────

test("DECK-003: on a card waiting for my Catch the right drag resists (x0.18) while dragging", async () => {
  const waiting = makeThing("thing-w", "Approve the invoice", {
    acknowledgement: "waiting_for_catch",
    workStatus: "not_started",
  });
  const { container } = renderStack({ things: [waiting] });
  const surface = swipeSurface(container);
  const target = openButton(waiting.title);

  await act(async () => {
    pointer(target, "pointerdown", { x: 100, y: 100 });
    pointer(target, "pointermove", { x: 200, y: 101 });
  });
  const match = /translate3d\(([-\d.]+)px/.exec(surface.style.transform);
  assert.ok(match, `expected a translate3d transform, got ${surface.style.transform}`);
  assert.ok(Math.abs(Number(match[1]) - 18) < 0.01, `expected 100 px x 0.18 = 18 px, got ${match[1]}`);
  await act(async () => pointer(target, "pointerup", { x: 200, y: 101 }));
});

test("DECK-003: releasing that drag shows \"Catch this task before sorting.\" and runs no RPC", async () => {
  const waiting = makeThing("thing-w", "Approve the invoice", {
    acknowledgement: "waiting_for_catch",
    workStatus: "not_started",
  });
  renderStack({ things: [waiting] });

  await swipe(openButton(waiting.title), 80);
  await flush();

  assert.deepEqual(toastsOf("info"), ["Catch this task before sorting."]);
  assert.equal(rpcCalls.length, 0, "no catch, sort or snooze RPC may run");
  assert.ok(openButton(waiting.title), "the card stays in the stack");
});

// ─── DECK-011 ────────────────────────────────────────────────────────────

test("DECK-011: a plain click on the card opens the Thing (control)", async () => {
  const thing = makeThing("thing-a", "Send the board pack");
  const opened = [];
  renderStack({ things: [thing], onOpen: (t) => opened.push(t.id) });

  await act(async () => fireEvent.click(openButton(thing.title)));

  assert.deepEqual(opened, ["thing-a"]);
});

test("DECK-011: the click that follows an axis-locked drag does not open the Thing", async () => {
  const thing = makeThing("thing-a", "Send the board pack");
  const opened = [];
  renderStack({ things: [thing], onOpen: (t) => opened.push(t.id) });
  const target = openButton(thing.title);

  await act(async () => {
    pointer(target, "pointerdown", { x: 100, y: 100 });
    pointer(target, "pointermove", { x: 130, y: 101 });
    pointer(target, "pointerup", { x: 130, y: 101 });
    fireEvent.click(target);
  });

  assert.deepEqual(opened, [], "a preview drag must not open the card");
  assert.equal(rpcCalls.length, 0);
});

// ─── DECK-012 ────────────────────────────────────────────────────────────

test("DECK-012: while the Snooze menu is open a new right drag is ignored", async () => {
  const thing = makeThing("thing-a", "Send the board pack");
  renderStack({ things: [thing] });

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Snooze" })));
  assert.ok(screen.getByText("Snooze for…"));

  await swipe(openButton(thing.title), 90);
  await flush();

  assert.equal(rpcCalls.length, 0, "no sort may start under the open Snooze menu");
});

test("DECK-012: while a Catch is pending a new left drag does not open the Snooze menu", async () => {
  const waiting = makeThing("thing-w", "Approve the invoice", {
    acknowledgement: "waiting_for_catch",
    workStatus: "not_started",
  });
  let resolveCatch;
  catchImpl = () => new Promise((resolve) => (resolveCatch = resolve));
  renderStack({ things: [waiting] });

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Catch" })));
  assert.deepEqual(rpcCalls.map((c) => c[0]), ["catch"]);

  await swipe(openButton(waiting.title), -90);
  assert.ok(screen.queryByText("Snooze for…") === null, "gesture must be ignored while the action is pending");

  await act(async () => resolveCatch());
  await flush();
});

// ─── DECK-021 ────────────────────────────────────────────────────────────

test("DECK-021: a non-primary pointer does not start a gesture", async () => {
  const thing = makeThing("thing-a", "Send the board pack");
  renderStack({ things: [thing] });

  await swipe(openButton(thing.title), 90, { primary: false, id: 7 });
  await flush();

  assert.equal(rpcCalls.length, 0);
  assert.ok(openButton(thing.title));
});

test("DECK-021: a mouse drag with a button other than the left one does not start a gesture", async () => {
  const thing = makeThing("thing-a", "Send the board pack");
  renderStack({ things: [thing] });

  await swipe(openButton(thing.title), 90, { kind: "mouse", button: 2 });
  await flush();

  assert.equal(rpcCalls.length, 0);
});

test("DECK-021: a left-button mouse drag does start a gesture (control)", async () => {
  const thing = makeThing("thing-a", "Send the board pack");
  renderStack({ things: [thing] });

  await swipe(openButton(thing.title), 90, { kind: "mouse", button: 0 });
  await flush();

  assert.deepEqual(rpcCalls.map((c) => c[0]), ["sort"]);
});

test("DECK-021: pointer cancel resets the offset and the later release does nothing", async () => {
  const thing = makeThing("thing-a", "Send the board pack");
  const { container } = renderStack({ things: [thing] });
  const surface = swipeSurface(container);
  const target = openButton(thing.title);

  await act(async () => {
    pointer(target, "pointerdown", { x: 100, y: 100 });
    pointer(target, "pointermove", { x: 170, y: 101 });
  });
  assert.match(surface.style.transform, /translate3d\(70px/);

  await act(async () => pointer(target, "pointercancel", { x: 170, y: 101 }));
  assert.match(surface.style.transform, /translate3d\(0px/);

  await act(async () => pointer(target, "pointerup", { x: 170, y: 101 }));
  await flush();
  assert.equal(rpcCalls.length, 0);
});

// ─── SNOOZE-001 / SNOOZE-011 ─────────────────────────────────────────────

test("SNOOZE-001: a left swipe opens the Snooze menu with 1 hour, 6 hours, Next day and Cancel", async () => {
  const thing = makeThing("thing-a", "Send the board pack");
  renderStack({ things: [thing] });

  await swipe(openButton(thing.title), -70);

  assert.ok(screen.getByText("Snooze for…"));
  for (const label of ["1 hour", "6 hours", "Next day", "Cancel"]) {
    assert.ok(screen.getByRole("button", { name: label }), `missing ${label}`);
  }
  assert.equal(rpcCalls.length, 0, "opening the menu writes nothing");
});

test("SNOOZE-001: choosing 1 hour snoozes until now + 1 h, removes the card at once and toasts \"Snoozed for 1 hour.\"", async () => {
  const thing = makeThing("thing-a", "Send the board pack");
  const other = makeThing("thing-b", "Book the venue");
  let resolveSnooze;
  snoozeImpl = () => new Promise((resolve) => (resolveSnooze = resolve));
  renderStack({ things: [thing, other] });

  await swipe(openButton(thing.title), -70);
  const before = Date.now();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "1 hour" })));

  assert.ok(screen.queryByRole("button", { name: `Open ${thing.title}` }) === null, "removed before the RPC settles");
  const call = rpcCalls.find((c) => c[0] === "snooze");
  assert.ok(call, "snooze_thing must be called");
  assert.equal(call[1], "thing-a");
  assert.ok(call[2] instanceof Date);
  const delta = call[2].getTime() - before;
  assert.ok(delta > 3_590_000 && delta < 3_610_000, `expected about one hour ahead, got ${delta} ms`);

  await act(async () => resolveSnooze());
  await flush();
  assert.deepEqual(toastsOf("success"), ["Snoozed for 1 hour."]);
});

test("SNOOZE-001: Cancel closes the Snooze menu without writing", async () => {
  const thing = makeThing("thing-a", "Send the board pack");
  renderStack({ things: [thing] });

  await swipe(openButton(thing.title), -70);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Cancel" })));

  assert.ok(screen.queryByText("Snooze for…") === null);
  assert.equal(rpcCalls.length, 0);
  assert.ok(openButton(thing.title));
});

test("SNOOZE-011: when snooze_thing fails the card comes back and an error toast shows", async () => {
  const thing = makeThing("thing-a", "Send the board pack");
  snoozeImpl = async () => {
    throw new Error("network down");
  };
  renderStack({ things: [thing] });

  await swipe(openButton(thing.title), -70);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "6 hours" })));
  await flush();

  assert.ok(openButton(thing.title), "the card must return to the stack");
  assert.equal(toastsOf("error").length, 1, "one error toast");
  assert.equal(toastsOf("success").length, 0, "no success toast on failure");
});

// ─── DECK-022 ────────────────────────────────────────────────────────────

test("DECK-022: the Snooze overlay is a named dialog and focus moves into it", async () => {
  const thing = makeThing("thing-a", "Send the board pack");
  renderStack({ things: [thing] });

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Snooze" })));
  await flush();

  const dialog = screen.queryByRole("dialog");
  assert.ok(dialog, "the Snooze overlay must expose role=dialog");
  assert.match(dialog.getAttribute("aria-label") ?? dialog.getAttribute("aria-labelledby") ?? "", /\S/);
  assert.ok(dialog.contains(document.activeElement), "focus must move into the Snooze dialog");
});

test("DECK-022: Escape closes the Snooze overlay and focus returns to the card", async () => {
  const thing = makeThing("thing-a", "Send the board pack");
  renderStack({ things: [thing] });

  const snoozeButton = screen.getByRole("button", { name: "Snooze" });
  snoozeButton.focus();
  await act(async () => fireEvent.click(snoozeButton));
  await flush();
  const inside = screen.getByRole("button", { name: "1 hour" });
  await act(async () => fireEvent.keyDown(document.activeElement ?? inside, { key: "Escape" }));
  await flush();

  assert.ok(screen.queryByText("Snooze for…") === null, "Escape must close the overlay");
  const card = swipeSurfaceFromDocument();
  assert.ok(card.contains(document.activeElement), "focus must return to the card");
});

function swipeSurfaceFromDocument() {
  const node = document.querySelector("[data-feedback-lane]");
  assert.ok(node);
  return node;
}

test("DECK-022: Tab from the last Snooze control stays inside the overlay", async () => {
  const thing = makeThing("thing-a", "Send the board pack");
  renderStack({ things: [thing] });

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Snooze" })));
  await flush();
  const dialog = screen.queryByRole("dialog");
  assert.ok(dialog, "the Snooze overlay must expose role=dialog");
  const cancel = screen.getByRole("button", { name: "Cancel" });
  cancel.focus();
  await act(async () => fireEvent.keyDown(cancel, { key: "Tab" }));
  assert.ok(dialog.contains(document.activeElement), "Tab must not leave the dialog");
});

// ─── LANE-004 / LANE-006 ─────────────────────────────────────────────────

function dropEvent(payload) {
  const raw = payload == null ? "" : JSON.stringify(payload);
  const event = new window.Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", {
    value: {
      types: ["application/katalist-thing", "text/plain"],
      getData: (type) => (type === "application/katalist-thing" || type === "text/plain" ? raw : ""),
      dropEffect: "move",
    },
  });
  return event;
}

function laneSection(container, lane) {
  const node = container.querySelector(`section[data-court-lane="${lane}"]`);
  assert.ok(node);
  return node;
}

test("LANE-004: dropping a card on the lane it came from does nothing", async () => {
  const thing = makeThing("thing-a", "Send the board pack");
  const { container } = renderStack({ lane: "now", things: [thing] });

  await act(async () => {
    laneSection(container, "now").dispatchEvent(
      dropEvent({ thingId: thing.id, fromLane: "now", title: thing.title }),
    );
  });
  await flush();

  assert.equal(actionCalls.length, 0, "no lane write");
  assert.equal(coeyMoves.length, 0, "no Coey move");
  assert.equal(toastCalls.length, 0, "no toast");
});

test("LANE-006: when the move succeeds but the refresh fails, the info toast shows and no failure is reported", async () => {
  const moving = makeThing("thing-m", "Draft the memo", { personalPace: "next", ownerImportance: "next" });
  const { container } = renderStack({
    lane: "now",
    things: [],
    courtThings: { now: [], next: [moving], later: [] },
    onRefresh: async () => {
      throw new Error("offline");
    },
  });

  await act(async () => {
    laneSection(container, "now").dispatchEvent(
      dropEvent({ thingId: moving.id, fromLane: "next", title: moving.title }),
    );
  });
  await flush();

  assert.deepEqual(actionCalls, [{ kind: "set_court_lane", thingId: "thing-m", lane: "now" }]);
  assert.deepEqual(toastsOf("info"), ["Moved. The board will refresh when Katalist reconnects."]);
  assert.equal(toastsOf("error").length, 0, "the move must not be reported as failed");
});

test("LANE-006: a successful move with a working refresh toasts the move (control)", async () => {
  const moving = makeThing("thing-m", "Draft the memo", { personalPace: "next", ownerImportance: "next" });
  const { container } = renderStack({
    lane: "now",
    things: [],
    courtThings: { now: [], next: [moving], later: [] },
  });

  await act(async () => {
    laneSection(container, "now").dispatchEvent(
      dropEvent({ thingId: moving.id, fromLane: "next", title: moving.title }),
    );
  });
  await flush();

  assert.deepEqual(toastsOf("success"), ['Moved "Draft the memo" to NOW']);
  assert.equal(toastsOf("info").length, 0);
});

// ─── UNDO-007 ────────────────────────────────────────────────────────────

test("UNDO-007: a web Court Sort offers an Undo action, matching mobile's 10 s receipt", async () => {
  const thing = makeThing("thing-a", "Send the board pack");
  renderStack({ things: [thing] });

  await swipe(openButton(thing.title), 70);
  await flush();

  const sortToasts = toastCalls.filter((call) => call.args[0] === "Nicely sorted.");
  assert.equal(sortToasts.length, 1);
  const options = sortToasts[0].args[1];
  assert.ok(options && options.action, "the Sort toast must carry an action");
  assert.equal(options.action.label, "Undo");
  assert.ok((options.duration ?? 0) >= 10_000, "the Undo must stay at least 10 s");
});
