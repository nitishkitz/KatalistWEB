import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { createElement as h, forwardRef } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InteractionBlockerProvider } from "@/components/katalist/InteractionBlockerProvider";

/**
 * Catalogue 03 CALL-031 / 035 / 037 / 050 / 051: the web call window
 * (src/features/calls/ListCallPanel.tsx) driven by scripted call controls.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.sessionStorage = window.sessionStorage;
// jsdom has no media playback or ResizeObserver; the call tiles use both.
window.HTMLMediaElement.prototype.play = function play() { return Promise.resolve(); };
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
// Radix menus position with floating-ui, which reads these bare globals.
globalThis.Element = window.Element;
globalThis.HTMLElement = window.HTMLElement;
globalThis.Node = window.Node;

const root = path.resolve(import.meta.dirname, "../..");
mock.module(pathToFileURL(path.join(root, "src/features/calls/list-call-panel.css")).href, { namedExports: {} });
mock.module("@/features/people/directory", { namedExports: { useProfileDirectory: () => [] } });
mock.module("@/features/calls/call-identity", {
  namedExports: {
    useSelfCallIdentity: (n) => ({ name: n ?? "Me", avatarUrl: null }),
    findCallProfile: () => null,
    isGenericName: () => false,
  },
});
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: ({ name }) => h("span", { "data-avatar": name }) } });
mock.module("@/features/things/PdfCanvas", { namedExports: { PdfCanvas: () => h("div", null, "pdf") } });
mock.module("@/features/calls/AnnotateCanvas", { namedExports: { AnnotateCanvas: forwardRef(() => h("div", { "data-board": true })) } });
mock.module("@/features/thing-references/ThingReferenceDraftTray", { namedExports: { ThingReferenceDraftTray: () => null } });
mock.module("@/features/thing-references/ThingReferencesSection", { namedExports: { ThingReferenceList: () => null } });
mock.module("@/features/thing-references/use-reference-draft", {
  namedExports: { useReferenceDraft: () => ({ references: [], remove: () => {}, clear: () => {}, onPaste: () => {} }) },
});
const uploads = [];
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: { storage: { from: () => ({ createSignedUrl: async (k) => ({ data: { signedUrl: `https://signed/${k}` }, error: null }) }) } },
  },
});
const toasts = [];
mock.module("sonner", {
  namedExports: { toast: Object.assign((m) => toasts.push(["info", m]), { success: (m) => toasts.push(["ok", m]), error: (m) => toasts.push(["error", m]) }) },
});
let chat;
mock.module("@/features/lists/use-list-messages", { namedExports: { useListMessages: () => chat } });

const { ListCallPanel } = await import("@/features/calls/ListCallPanel");

let calls;
function controls(extra = {}) {
  const fn = (name) => (...a) => { calls.push([name, ...a]); };
  return {
    joined: true, connecting: false, localStream: null, screenStream: null,
    participants: [{ id: "bbb:s2", name: "Ravi", profileId: "bbb", avatarUrl: null, stream: { getTracks: () => [], getVideoTracks: () => [], getAudioTracks: () => [] }, connection: "connected", muted: false, cameraOff: false, sharing: false, whiteboardOpen: false, docUrl: null, docName: null, docKind: null, raisedHand: false }],
    muted: false, cameraOff: false, sharing: false, reactions: [], drawOps: [],
    screenSharerId: null, whiteboardOpenerId: null, docOpenerId: null, docUrl: null, docName: null, docKind: null, docPage: 1,
    raisedHandQueue: [], handRaised: false, lifecycle: "connected", lastError: null, lastErrorKind: null,
    join: async () => true, leave: fn("leave"), toggleMute: fn("toggleMute"), toggleCamera: fn("toggleCamera"),
    toggleScreenShare: async () => { calls.push(["toggleScreenShare"]); }, sendReaction: fn("sendReaction"), sendDraw: fn("sendDraw"),
    toggleHand: fn("toggleHand"), toggleWhiteboard: fn("toggleWhiteboard"), openDoc: fn("openDoc"), closeDoc: fn("closeDoc"), setDocPage: fn("setDocPage"),
    ...extra,
  };
}

const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
let rerender;
async function mount(call, props = {}) {
  const tree = (c) => h(QueryClientProvider, { client: qc }, h(InteractionBlockerProvider, null, h(ListCallPanel, { call: c, selfName: "Me", listId: "l1", title: "Clinic rollout", ...props })));
  let r;
  await act(async () => { r = render(tree(call)); });
  rerender = async (c) => { await act(async () => { r.rerender(tree(c)); }); };
  return r;
}

beforeEach(() => {
  calls = [];
  toasts.length = 0;
  uploads.length = 0;
  chat = {
    messages: [], isLoading: false, error: null, hasMore: false, olderError: false, isLoadingOlder: false,
    loadOlder: async () => { calls.push(["loadOlder"]); }, retry: async (id) => { calls.push(["retry", id]); }, removeFailed: (id) => calls.push(["removeFailed", id]),
    send: { mutateAsync: async () => {}, isPending: false },
    uploadAttachment: async (f) => { uploads.push(f.name); return { key: `l1/me/${f.name}`, name: f.name, mime: f.type, size: f.size }; },
  };
  window.history.replaceState(null, "", "/lists/l1");
  Object.defineProperty(globalThis.navigator, "clipboard", { value: { writeText: async (t) => { calls.push(["copy", t]); } }, configurable: true });
});
afterEach(() => cleanup());

const btn = (name) => screen.getByRole("button", { name });
const bigFile = (name, type, size) => { const f = new File(["x"], name, { type }); Object.defineProperty(f, "size", { value: size }); return f; };

// ── CALL-031 ────────────────────────────────────────────────────────────────
test("CALL-031: Mute and camera controls announce their state with aria-pressed and toggle", async () => {
  await mount(controls());
  assert.equal(btn("Mute").getAttribute("aria-pressed"), "false");
  assert.equal(btn("Turn camera off").getAttribute("aria-pressed"), "false");
  await act(async () => { fireEvent.click(btn("Mute")); fireEvent.click(btn("Turn camera off")); });
  assert.deepEqual(calls.map((c) => c[0]), ["toggleMute", "toggleCamera"]);
  await rerender(controls({ muted: true, cameraOff: true }));
  assert.equal(btn("Unmute").getAttribute("aria-pressed"), "true");
  assert.equal(btn("Turn camera on").getAttribute("aria-pressed"), "true");
});

test("CALL-031: Share screen / Stop sharing and Raise hand / Lower hand reflect state; the hand queue lists names in order", async () => {
  await mount(controls());
  await act(async () => { fireEvent.click(btn("Share screen")); fireEvent.click(btn("Raise hand")); });
  assert.deepEqual(calls.map((c) => c[0]), ["toggleScreenShare", "toggleHand"]);
  await rerender(controls({ sharing: true, screenSharerId: "self", handRaised: true, raisedHandQueue: [{ id: "bbb:s2", name: "Ravi" }, { id: "me", name: "Me" }] }));
  assert.equal(btn("Stop sharing").getAttribute("aria-pressed"), "true");
  assert.equal(btn("Lower hand").getAttribute("aria-pressed"), "true");
  await rerender(controls({ handRaised: true, raisedHandQueue: [{ id: "bbb:s2", name: "Ravi" }, { id: "me", name: "Me" }] }));
  assert.match(document.body.textContent, /Ravi, Me/);
});

test("CALL-031: Reactions offers Like, Love, Clap and Celebrate and sends the pick", async () => {
  await mount(controls());
  const trigger = btn("Reactions");
  await act(async () => { fireEvent.keyDown(trigger, { key: "Enter" }); });
  const menu = screen.getByRole("menu");
  assert.equal(menu.getAttribute("aria-label"), "Choose a reaction");
  const items = within(menu).getAllByRole("menuitem").map((i) => i.textContent);
  assert.equal(items.length, 4);
  assert.deepEqual([items[0], items[1], items[3]], ["Like", "Love", "Celebrate"]);
  assert.match(items[2], /Clap|Applause/);
  await act(async () => { fireEvent.click(within(menu).getByRole("menuitem", { name: "Like" })); });
  assert.deepEqual(calls.at(-1), ["sendReaction", "like"]);
});

test("CALL-031: floating reactions show who reacted", async () => {
  await mount(controls({ reactions: [{ id: "r1", from: "Ravi", emoji: "love" }] }));
  assert.match(document.querySelector(".call-stage").textContent, /Ravi/);
});

test("CALL-031: People and List chat docks are labelled and expand", async () => {
  await mount(controls());
  const people = btn("People, 2 in call");
  assert.equal(people.getAttribute("aria-expanded"), "false");
  await act(async () => { fireEvent.click(people); });
  assert.equal(btn("People, 2 in call").getAttribute("aria-expanded"), "true");
  await act(async () => { fireEvent.click(btn("List chat")); });
  assert.equal(btn("List chat").getAttribute("aria-expanded"), "true");
});

test("CALL-031: Minimize call shows the In call · <n> pill with Mute, Expand and Leave", async () => {
  await mount(controls());
  await act(async () => { fireEvent.click(btn("Minimize call")); });
  assert.ok(screen.getByText("In call · 2"));
  await act(async () => { fireEvent.click(btn("Mute")); fireEvent.click(btn("Leave call")); });
  assert.deepEqual(calls.map((c) => c[0]), ["toggleMute", "leave"]);
  await act(async () => { fireEvent.click(btn("Expand call")); });
  assert.ok(screen.getByRole("dialog", { name: "Clinic rollout call" }));
});

test("CALL-031: Fullscreen asks the browser to make the call window full screen", async () => {
  await mount(controls());
  const dialog = screen.getByRole("dialog", { name: "Clinic rollout call" });
  let asked = 0;
  dialog.requestFullscreen = async () => { asked++; };
  await act(async () => { fireEvent.click(btn("Fullscreen")); });
  assert.equal(asked, 1);
});

test("CALL-031: the footer Leave button leaves the call", async () => {
  await mount(controls());
  const footer = document.querySelector("footer.call-controls");
  await act(async () => { fireEvent.click(within(footer).getByRole("button", { name: "Leave call" })); });
  assert.deepEqual(calls.at(-1), ["leave"]);
});

// ── CALL-050 / CALL-051 ─────────────────────────────────────────────────────
test("CALL-050: the call window is a labelled dialog named '<title> call'", async () => {
  await mount(controls());
  assert.ok(screen.getByRole("dialog", { name: "Clinic rollout call" }));
});

test("CALL-050: the call window is modal (aria-modal) and Escape minimises it instead of doing nothing", async () => {
  await mount(controls());
  const dialog = screen.getByRole("dialog", { name: "Clinic rollout call" });
  const modal = dialog.getAttribute("aria-modal") === "true";
  await act(async () => { fireEvent.keyDown(dialog, { key: "Escape" }); });
  const minimised = Boolean(screen.queryByText("In call · 2"));
  assert.equal(calls.some((c) => c[0] === "leave"), false, "Escape must never leave the call");
  assert.ok(modal, "aria-modal is missing");
  assert.ok(minimised, "Escape does nothing");
});

test("CALL-051: Copy invite link copies a link that opens the conversation without auto-joining", async () => {
  window.history.replaceState(null, "", "/lists/l1?call=1");
  await mount(controls());
  await act(async () => { fireEvent.click(btn("Copy invite link")); });
  const copied = calls.find((c) => c[0] === "copy")?.[1];
  assert.ok(copied, "something was copied");
  assert.ok(btn("Link copied"));
  assert.doesNotMatch(copied, /[?&]call=1/, "the copied link carries ?call=1");
  assert.match(copied, /\/lists\/l1/);
});

// ── CALL-035 ────────────────────────────────────────────────────────────────
async function present(file) {
  const input = document.querySelector('input[type=file][accept*=".pdf"]');
  await act(async () => { fireEvent.change(input, { target: { files: [file] } }); });
}

test("CALL-035: presenting a document over 50 MB is refused", async () => {
  await mount(controls());
  await present(bigFile("deck.pdf", "application/pdf", 50 * 1024 * 1024 + 1));
  assert.deepEqual(toasts.at(-1), ["error", "Files must be 50 MB or smaller."]);
  assert.deepEqual(uploads, []);
});

test("CALL-035: only PDF, Word, Excel and images can be presented", async () => {
  await mount(controls());
  await present(bigFile("song.mp3", "audio/mpeg", 100));
  assert.deepEqual(toasts.at(-1), ["error", "Only PDF, Word, Excel, and image files can be presented."]);
  assert.deepEqual(uploads, []);
});

test("CALL-035: a PDF uploads to list-chat and is shared to everyone by its signed URL", async () => {
  await mount(controls());
  await present(bigFile("deck.pdf", "application/pdf", 1000));
  assert.deepEqual(uploads, ["deck.pdf"]);
  const open = calls.find((c) => c[0] === "openDoc");
  assert.deepEqual(open?.[1], { url: "https://signed/l1/me/deck.pdf", name: "deck.pdf", kind: "pdf" });
});

// ── CALL-037 ────────────────────────────────────────────────────────────────
async function openChat() {
  await act(async () => { fireEvent.click(btn("List chat")); });
}

test("CALL-037: the call chat dock shows No messages yet. and a labelled composer", async () => {
  await mount(controls());
  await openChat();
  assert.ok(screen.getByText("No messages yet."));
  assert.ok(screen.getByRole("textbox", { name: "Message the list" }) || screen.getByLabelText("Message the list"));
  assert.ok(screen.getByPlaceholderText("Message the list…"));
});

test("CALL-037: a failed read is an alert telling the user to reopen the conversation", async () => {
  chat.error = new Error("x");
  await mount(controls());
  await openChat();
  const alert = screen.getByRole("alert");
  assert.equal(alert.textContent, "Couldn't load messages. Reopen the conversation to retry.");
});

test("CALL-037: older messages load on request; pending and failed messages show Sending… and Couldn't send. with Retry/Remove", async () => {
  chat.hasMore = true;
  chat.messages = [
    { id: "m1", body: "hi", author: "Ravi", authorId: "bbb", at: "2026-12-07T10:00:00Z", kind: "message", attachment: null, delivery: "pending", reactions: [] },
    { id: "m2", body: "again", author: "Me", authorId: "me", at: "2026-12-07T10:01:00Z", kind: "message", attachment: null, delivery: "failed", reactions: [] },
  ];
  await mount(controls());
  await openChat();
  await act(async () => { fireEvent.click(btn("Load older messages")); });
  assert.ok(calls.some((c) => c[0] === "loadOlder"));
  assert.ok(screen.getByText("Sending…"));
  assert.ok(screen.getByText("Couldn't send."));
  await act(async () => { fireEvent.click(btn("Retry")); });
  await act(async () => { fireEvent.click(btn("Remove")); });
  assert.ok(calls.some((c) => c[0] === "retry" && c[1] === "m2"));
  assert.ok(calls.some((c) => c[0] === "removeFailed" && c[1] === "m2"));
});
