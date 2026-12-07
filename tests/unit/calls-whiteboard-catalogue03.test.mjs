import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { createElement as h, Component } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InteractionBlockerProvider } from "@/components/katalist/InteractionBlockerProvider";

/**
 * Catalogue 03 CALL-033 / 034 / 036 (web): the call whiteboard. The real
 * ListCallPanel and AnnotateCanvas are rendered with scripted call controls
 * (toolbar, drawing, undo, clear, paste, "Save whiteboard to chat"); the real
 * useListCall + CallRoom run over a scripted Realtime channel for how strokes
 * sync, that nothing persists and that late joiners get no history.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.sessionStorage = window.sessionStorage;
globalThis.Element = window.Element;
globalThis.Node = window.Node;
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
window.HTMLMediaElement.prototype.play = function play() { return Promise.resolve(); };
window.HTMLElement.prototype.setPointerCapture = function setPointerCapture() {};
window.HTMLElement.prototype.releasePointerCapture = function releasePointerCapture() {};
// jsdom has no PointerEvent; give React one that keeps clientX/clientY.
if (!window.PointerEvent) {
  window.PointerEvent = class PointerEvent extends window.MouseEvent {
    constructor(type, init = {}) { super(type, init); this.pointerId = init.pointerId ?? 1; }
  };
}
// jsdom has no 2D canvas; a recording stand-in is enough to replay ops and composite.
const ctxCalls = [];
function fakeContext() {
  const ctx = {};
  for (const name of ["clearRect", "beginPath", "moveTo", "lineTo", "stroke", "strokeRect", "ellipse", "drawImage", "scale"]) {
    ctx[name] = (...a) => { ctxCalls.push([name, ...a]); };
  }
  return ctx;
}
window.HTMLCanvasElement.prototype.getContext = function getContext() { return (this.__ctx ??= fakeContext()); };
window.HTMLCanvasElement.prototype.toBlob = function toBlob(cb) { cb(new Blob(["png"], { type: "image/png" })); };
window.HTMLCanvasElement.prototype.getBoundingClientRect = function rect() { return { left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0 }; };
window.HTMLDivElement.prototype.getBoundingClientRect = function rect() { return { left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0 }; };
// Images "load" at once so pasted images reach the board.
globalThis.Image = class FakeImage {
  constructor() { this.naturalWidth = 100; this.naturalHeight = 50; }
  set src(v) { this._src = v; queueMicrotask(() => this.onload?.()); }
  get src() { return this._src; }
};

// ── WebRTC fakes for the real CallRoom ──────────────────────────────────────
class FakePC {
  constructor() { this.signalingState = "stable"; this.connectionState = "new"; this.iceConnectionState = "new"; }
  addTrack() {}
  async setLocalDescription() { this.localDescription = { type: "offer", sdp: "o", toJSON() { return { type: "offer", sdp: "o" }; } }; this.signalingState = "have-local-offer"; }
  async setRemoteDescription() {}
  async addIceCandidate() {}
  restartIce() {}
  close() {}
  getTransceivers() { return []; }
}
class FakeStream {
  constructor(tracks = []) { this.tracks = [...tracks]; }
  getTracks() { return this.tracks; }
  getVideoTracks() { return this.tracks.filter((t) => t.kind === "video"); }
  getAudioTracks() { return this.tracks.filter((t) => t.kind === "audio"); }
  addTrack(t) { this.tracks.push(t); }
}
globalThis.RTCPeerConnection = FakePC;
globalThis.MediaStream = FakeStream;
globalThis.navigator.mediaDevices = {
  getUserMedia: async () => new FakeStream([{ kind: "audio", id: "a1", enabled: true, stop() {} }, { kind: "video", id: "v1", enabled: true, stop() {} }]),
};
globalThis.fetch = async () => ({ ok: false, json: async () => ({}) });

// ── Supabase: storage for the panel, channels/inserts for the room ──────────
const storageCalls = [];
const tableWrites = [];
let channels = [];
let presence = {};
function makeChannel(name, opts) {
  const ch = { name, opts, handlers: [], sent: [] };
  ch.on = (type, filter, cb) => (ch.handlers.push({ type, filter, cb }), ch);
  ch.subscribe = (cb) => { if (cb && name.startsWith("call:")) cb("SUBSCRIBED"); return ch; };
  ch.track = async () => {};
  ch.untrack = async () => {};
  ch.send = async (m) => { ch.sent.push(m); return "ok"; };
  ch.presenceState = () => presence;
  return ch;
}
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      channel: (name, opts) => { const ch = makeChannel(name, opts); channels.push(ch); return ch; },
      removeChannel: async () => {},
      from: (table) => ({
        insert: (row) => { tableWrites.push({ table, op: "insert", row }); return { then: (resolve) => resolve({ error: null }) }; },
        upsert: (row) => { tableWrites.push({ table, op: "upsert", row }); return { then: (resolve) => resolve({ error: null }) }; },
      }),
      storage: {
        from: (bucket) => ({
          createSignedUrl: async (key, ttl) => { storageCalls.push(["sign", bucket, key, ttl]); return { data: { signedUrl: `https://signed/${bucket}/${key}` }, error: null }; },
          upload: async (key) => { storageCalls.push(["upload", bucket, key]); return { error: null }; },
        }),
      },
    },
  },
});

const root = path.resolve(import.meta.dirname, "../..");
mock.module(pathToFileURL(path.join(root, "src/features/calls/list-call-panel.css")).href, { namedExports: {} });
mock.module("@/features/people/directory", { namedExports: { useProfileDirectory: () => [] } });
mock.module("@/features/calls/call-identity", {
  namedExports: { useSelfCallIdentity: (n) => ({ name: n ?? "Me", avatarUrl: null }), findCallProfile: () => null, isGenericName: () => false },
});
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: ({ name }) => h("span", { "data-avatar": name }) } });
mock.module("@/features/things/PdfCanvas", { namedExports: { PdfCanvas: () => h("div", null, "pdf") } });
mock.module("@/features/thing-references/ThingReferenceDraftTray", { namedExports: { ThingReferenceDraftTray: () => null } });
mock.module("@/features/thing-references/ThingReferencesSection", { namedExports: { ThingReferenceList: () => null } });
mock.module("@/features/thing-references/use-reference-draft", {
  namedExports: { useReferenceDraft: () => ({ references: [], remove: () => {}, clear: () => {}, onPaste: () => {} }) },
});
const toasts = [];
mock.module("sonner", {
  namedExports: { toast: Object.assign((m) => toasts.push(["info", m]), { success: (m) => toasts.push(["ok", m]), error: (m) => toasts.push(["error", m]) }) },
});
let chat;
mock.module("@/features/lists/use-list-messages", { namedExports: { useListMessages: () => chat } });

const { ListCallPanel } = await import("@/features/calls/ListCallPanel");
const { AnnotateCanvas } = await import("@/features/calls/AnnotateCanvas");
const { useListCall } = await import("@/features/calls/use-list-call");

const COLORS = ["#0b0c29", "#fc404d", "#fdb412", "#1cc574", "#3f8efa", "#815cfa"];
const flush = async (n = 10) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setImmediate(r)); }); };

let calls;
const remote = { id: "bbb:s2", name: "Ravi", profileId: "bbb", avatarUrl: null, stream: new FakeStream(), connection: "connected", muted: false, cameraOff: false, sharing: false, whiteboardOpen: false, docUrl: null, docName: null, docKind: null, raisedHand: false };
function controls(extra = {}) {
  const fn = (name) => (...a) => { calls.push([name, ...a]); };
  return {
    joined: true, connecting: false, localStream: null, screenStream: null, participants: [remote],
    muted: false, cameraOff: false, sharing: false, reactions: [], drawOps: [],
    screenSharerId: null, whiteboardOpenerId: "self", docOpenerId: null, docUrl: null, docName: null, docKind: null, docPage: 1,
    raisedHandQueue: [], handRaised: false, lifecycle: "connected", lastError: null, lastErrorKind: null,
    join: async () => true, leave: fn("leave"), toggleMute: fn("toggleMute"), toggleCamera: fn("toggleCamera"),
    toggleScreenShare: async () => {}, sendReaction: fn("sendReaction"), sendDraw: fn("sendDraw"),
    toggleHand: fn("toggleHand"), toggleWhiteboard: fn("toggleWhiteboard"), openDoc: fn("openDoc"), closeDoc: fn("closeDoc"), setDocPage: fn("setDocPage"),
    ...extra,
  };
}
const stroke = (id, extra = {}) => ({ kind: "stroke", id, tool: "pen", color: COLORS[0], width: 0.004, points: [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.4 }], ...extra });

let rerender;
async function mountPanel(call) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const tree = (c) => h(QueryClientProvider, { client: qc }, h(InteractionBlockerProvider, null, h(ListCallPanel, { call: c, selfName: "Me", listId: "l1", title: "Clinic rollout" })));
  let r;
  await act(async () => { r = render(tree(call)); });
  rerender = async (c) => { await act(async () => { r.rerender(tree(c)); }); };
  return r;
}
const btn = (name) => screen.getByRole("button", { name });
const canvas = () => document.querySelector("canvas");
const drawSent = () => calls.filter((c) => c[0] === "sendDraw").map((c) => c[1]);
const imageItem = (file) => ({ items: [{ type: file.type, getAsFile: () => file }] });

beforeEach(() => {
  calls = [];
  toasts.length = 0;
  storageCalls.length = 0;
  tableWrites.length = 0;
  ctxCalls.length = 0;
  channels = [];
  presence = {};
  chat = {
    messages: [], isLoading: false, error: null, hasMore: false, olderError: false, isLoadingOlder: false,
    loadOlder: async () => {}, retry: async () => {}, removeFailed: () => {},
    send: { mutateAsync: async (req) => { calls.push(["chatSend", req]); }, isPending: false },
    uploadAttachment: async (f) => { calls.push(["upload", f]); if (chat.uploadError) throw chat.uploadError; return { key: `l1/me/${f.name}`, name: f.name, mime: f.type, size: f.size }; },
  };
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/lists/l1");
});
afterEach(() => cleanup());

// ── CALL-033: toolbar, drawing, undo, clear, paste ──────────────────────────
test("CALL-033: the whiteboard offers Select, Pen, Eraser, Rectangle, Ellipse, Arrow and six colours; Select is the default", async () => {
  await mountPanel(controls());
  for (const name of ["Select", "Pen", "Eraser", "Rectangle", "Ellipse", "Arrow"]) assert.ok(btn(name), `${name} tool`);
  assert.equal(btn("Select").getAttribute("aria-pressed"), "true");
  const swatches = screen.getAllByRole("button", { name: /^Color: / });
  assert.equal(swatches.length, 6);
  assert.deepEqual(swatches.map((s) => s.getAttribute("aria-label")), COLORS.map((c) => `Color: ${c}`));
  await act(async () => { fireEvent.click(btn("Arrow")); });
  assert.equal(btn("Arrow").getAttribute("aria-pressed"), "true");
  assert.equal(btn("Select").getAttribute("aria-pressed"), "false");
});

test("CALL-033: any participant can draw: a Pen stroke in the chosen colour is sent to the call", async () => {
  await mountPanel(controls());
  await act(async () => { fireEvent.click(btn("Pen")); fireEvent.click(btn(`Color: ${COLORS[1]}`)); });
  const c = canvas();
  await act(async () => { fireEvent.pointerDown(c, { clientX: 20, clientY: 10, pointerId: 1 }); });
  await act(async () => { fireEvent.pointerMove(c, { clientX: 60, clientY: 40, pointerId: 1 }); });
  await act(async () => { fireEvent.pointerMove(c, { clientX: 100, clientY: 50, pointerId: 1 }); });
  await act(async () => { fireEvent.pointerUp(c, { clientX: 100, clientY: 50, pointerId: 1 }); });
  const ops = drawSent();
  assert.equal(ops.length, 1);
  assert.equal(ops[0].kind, "stroke");
  assert.equal(ops[0].tool, "pen");
  assert.equal(ops[0].color, COLORS[1]);
  assert.ok(ops[0].points.length >= 2);
  assert.deepEqual(ops[0].points[0], { x: 0.1, y: 0.1 }, "coordinates are normalised to the board");
});

test("CALL-033: Rectangle, Ellipse and Arrow send shapes; Select does not draw; a tap is not a stroke", async () => {
  await mountPanel(controls());
  const c = canvas();
  const drag = async () => {
    await act(async () => { fireEvent.pointerDown(c, { clientX: 20, clientY: 20 }); });
    await act(async () => { fireEvent.pointerMove(c, { clientX: 120, clientY: 80 }); });
    await act(async () => { fireEvent.pointerUp(c, { clientX: 120, clientY: 80 }); });
  };
  await drag(); // Select (pointer) tool
  assert.equal(drawSent().length, 0, "Select does not draw");
  for (const [label, tool] of [["Rectangle", "rect"], ["Ellipse", "ellipse"], ["Arrow", "arrow"]]) {
    await act(async () => { fireEvent.click(btn(label)); });
    await drag();
    const op = drawSent().at(-1);
    assert.equal(op.kind, "shape");
    assert.equal(op.tool, tool);
    assert.deepEqual([op.x1, op.y1, op.x2, op.y2], [0.1, 0.2, 0.6, 0.8]);
  }
  await act(async () => { fireEvent.click(btn("Pen")); });
  const before = drawSent().length;
  await act(async () => { fireEvent.pointerDown(c, { clientX: 20, clientY: 20 }); fireEvent.pointerUp(c, { clientX: 20, clientY: 20 }); });
  assert.equal(drawSent().length, before, "a tap with the pen sends nothing");
});

test("CALL-033: 'Remove the last scribble' is disabled on an empty board and undoes the last op", async () => {
  await mountPanel(controls());
  assert.equal(btn("Remove the last scribble").disabled, true);
  await rerender(controls({ drawOps: [stroke("s1"), stroke("s2")] }));
  assert.equal(btn("Remove the last scribble").disabled, false);
  await act(async () => { fireEvent.click(btn("Remove the last scribble")); });
  assert.deepEqual(drawSent(), [{ kind: "undo", id: "s2" }]);
});

test("CALL-033: 'Clear board' clears for everyone and says 'Board cleared'", async () => {
  await mountPanel(controls({ drawOps: [stroke("s1")] }));
  await act(async () => { fireEvent.click(btn("Clear board")); });
  assert.deepEqual(drawSent(), [{ kind: "clear" }]);
  assert.deepEqual(toasts.at(-1), ["ok", "Board cleared"]);
});

test("CALL-033: pasting an image onto the board uploads it to the private chat bucket and sends only a signed URL", async () => {
  await mountPanel(controls());
  const file = new File(["img"], "sketch.png", { type: "image/png" });
  await act(async () => { fireEvent.paste(document.body, { clipboardData: imageItem(file) }); });
  await flush();
  assert.equal(calls.filter((c) => c[0] === "upload").length, 1);
  assert.deepEqual(storageCalls.filter((s) => s[0] === "sign").map((s) => s.slice(1, 3)), [["list-chat", "l1/me/sketch.png"]]);
  const op = drawSent().at(-1);
  assert.equal(op?.kind, "image");
  assert.equal(op.url, "https://signed/list-chat/l1/me/sketch.png");
  assert.equal(calls.filter((c) => c[0] === "chatSend").length, 0, "pasting onto the board posts nothing to chat");
});

test("CALL-033: a failed board paste says 'Couldn't paste that image.'", async () => {
  chat.uploadError = new Error("quota");
  await mountPanel(controls());
  const file = new File(["img"], "sketch.png", { type: "image/png" });
  await act(async () => { fireEvent.paste(document.body, { clipboardData: imageItem(file) }); });
  await flush();
  assert.deepEqual(toasts.at(-1), ["error", "Couldn't paste that image."]);
  assert.equal(drawSent().length, 0);
});

test("CALL-033: the board replays received strokes and shapes onto the canvas", async () => {
  await mountPanel(controls({ drawOps: [stroke("s1"), { kind: "shape", id: "r1", tool: "rect", color: COLORS[2], width: 0.004, x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.5 }] }));
  await flush(2);
  assert.ok(ctxCalls.some((c) => c[0] === "stroke"), "the stroke is drawn");
  assert.ok(ctxCalls.some((c) => c[0] === "strokeRect"), "the rectangle is drawn");
});

// ── CALL-033: sync, no persistence, no history for late joiners (real room) ─
let hook;
const caught = [];
class Boundary extends Component {
  constructor(p) { super(p); this.state = { err: null }; }
  static getDerivedStateFromError(err) { return { err }; }
  componentDidCatch(err) { caught.push(err); }
  render() { return this.state.err ? null : this.props.children; }
}
function Probe() { hook = useListCall("l1", "aaa:s1", "Me"); return null; }
async function joinedHook() {
  caught.length = 0;
  await act(async () => { render(h(InteractionBlockerProvider, null, h(Boundary, null, h(Probe)))); });
  await act(async () => { await hook.join(); });
  await flush(3);
  assert.equal(hook.joined, true);
}
const callChannel = () => channels.find((c) => c.name.startsWith("call:"));
const broadcastIn = async (event, payload) => {
  await act(async () => { callChannel().handlers.find((x) => x.type === "broadcast" && x.filter.event === event).cb({ payload }); });
};

test("CALL-033: strokes sync: sendDraw broadcasts on the call channel and received ops, undo and clear update everyone's board", async () => {
  await joinedHook();
  await act(async () => { hook.sendDraw(stroke("mine")); });
  assert.deepEqual(callChannel().sent.filter((m) => m.event === "draw").map((m) => m.payload.id), ["mine"]);
  assert.deepEqual(hook.drawOps.map((o) => o.id), ["mine"], "own op echoes locally");
  await broadcastIn("draw", stroke("theirs"));
  assert.deepEqual(hook.drawOps.map((o) => o.id), ["mine", "theirs"]);
  await broadcastIn("draw", { kind: "undo", id: "mine" });
  assert.deepEqual(hook.drawOps.map((o) => o.id), ["theirs"]);
  await broadcastIn("draw", { kind: "clear" });
  assert.deepEqual(hook.drawOps, []);
  await act(async () => { hook.leave(); });
});

test("CALL-033: nothing persists: drawing writes no table rows or storage objects, and leaving empties the board", async () => {
  await joinedHook();
  await act(async () => { hook.sendDraw(stroke("s1")); hook.sendDraw({ kind: "shape", id: "r1", tool: "rect", color: COLORS[0], width: 0.004, x1: 0, y1: 0, x2: 1, y2: 1 }); });
  await broadcastIn("draw", stroke("s2"));
  assert.equal(tableWrites.filter((w) => w.table !== "call_signals").length, 0, "no table writes besides WebRTC signalling");
  assert.equal(tableWrites.filter((w) => JSON.stringify(w.row).includes("stroke")).length, 0, "no draw op is written anywhere");
  assert.equal(storageCalls.length, 0);
  assert.equal(hook.drawOps.length, 3);
  await act(async () => { hook.leave(); });
  assert.deepEqual(hook.drawOps, [], "leaving clears the board");
});

test("CALL-033: a late joiner gets no earlier strokes: nothing is replayed when a new peer appears", async () => {
  await joinedHook();
  await act(async () => { hook.sendDraw(stroke("early-1")); hook.sendDraw(stroke("early-2")); });
  const drawBefore = callChannel().sent.filter((m) => m.event === "draw").length;
  presence = { bbb: [{ id: "bbb:s2", name: "Ravi", sessionId: "sess-peer" }] };
  await act(async () => { callChannel().handlers.find((x) => x.type === "presence").cb(); });
  await flush(4);
  assert.equal(hook.participants.length, 1, "the late joiner is in the call");
  assert.equal(callChannel().sent.filter((m) => m.event === "draw").length, drawBefore, "no draw history is sent to the new peer");
  assert.equal(JSON.stringify(callChannel().sent.filter((m) => m.event !== "draw")).includes("early-1"), false, "state broadcasts carry no strokes");
  await act(async () => { hook.leave(); });
});

// ── CALL-034 ────────────────────────────────────────────────────────────────
test("CALL-034: with the whiteboard open, pasting an image into the call chat input stages it in the message, not on the board (B-W-A15)", async () => {
  await mountPanel(controls());
  await act(async () => { fireEvent.click(btn("List chat")); });
  const input = screen.getByRole("textbox", { name: "Message the list" });
  input.focus();
  const file = new File(["img"], "receipt.png", { type: "image/png" });
  await act(async () => { fireEvent.paste(input, { clipboardData: imageItem(file) }); });
  await flush();
  assert.equal(drawSent().filter((op) => op.kind === "image").length, 0, "the pasted image must not go onto the whiteboard");
  assert.equal(storageCalls.filter((s) => s[0] === "sign").length, 0, "no board signed URL is made for a chat paste");
  assert.match(document.body.textContent, /receipt\.png ready to send/, "the image is staged in the chat message");
});

test("CALL-034: malformed remote draw ops do not throw and the board keeps working (B-W-A14)", async () => {
  await joinedHook();
  for (const bad of [null, {}, { kind: "stroke" }, { kind: "stroke", points: null }, { kind: "shape" }, { kind: "image" }, { kind: "undo" }, "junk"]) {
    await broadcastIn("draw", bad);
  }
  await flush(2);
  assert.deepEqual(caught.map((e) => String(e?.message ?? e)), [], "no render error from a malformed op");
  await broadcastIn("draw", stroke("good"));
  assert.ok(hook.drawOps.some((o) => o && o.id === "good"), "a later valid stroke still lands");
  await act(async () => { hook.leave(); });
});

test("CALL-034: the board renders without throwing when it holds malformed ops (B-W-A14)", async () => {
  const errors = [];
  class B extends Component {
    constructor(p) { super(p); this.state = { err: null }; }
    static getDerivedStateFromError(err) { return { err }; }
    componentDidCatch(err) { errors.push(err); }
    render() { return this.state.err ? null : this.props.children; }
  }
  const bad = [{ kind: "stroke", id: "x1" }, { kind: "stroke", id: "x2", points: null }, { kind: "shape", id: "x3" }, { kind: "image", id: "x4" }, stroke("ok")];
  await act(async () => {
    render(h(B, null, h(AnnotateCanvas, { drawOps: bad, onSend: () => {}, onUploadImage: async () => null })));
  });
  await flush(2);
  assert.deepEqual(errors.map((e) => String(e?.message ?? e)), []);
  assert.ok(screen.getByRole("button", { name: "Clear board" }), "the board is still on screen");
});

// ── CALL-036 ────────────────────────────────────────────────────────────────
test("CALL-036: 'Save whiteboard to chat' sends the board as a PNG chat attachment and says 'Saved to chat.'", async () => {
  await mountPanel(controls({ drawOps: [stroke("s1")] }));
  await act(async () => { fireEvent.click(btn("Save whiteboard to chat")); });
  await flush();
  const uploads = calls.filter((c) => c[0] === "upload").map((c) => c[1]);
  assert.equal(uploads.length, 1);
  assert.match(uploads[0].name, /^whiteboard-\d+\.png$/);
  assert.equal(uploads[0].type, "image/png");
  const sent = calls.filter((c) => c[0] === "chatSend").map((c) => c[1]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body, "");
  assert.equal(sent[0].attachment.name, uploads[0].name);
  assert.deepEqual(toasts.at(-1), ["ok", "Saved to chat."]);
});

test("CALL-036: a failed save says 'Couldn't save the screenshot.'", async () => {
  chat.uploadError = new Error("network");
  await mountPanel(controls({ drawOps: [stroke("s1")] }));
  await act(async () => { fireEvent.click(btn("Save whiteboard to chat")); });
  await flush();
  assert.deepEqual(toasts.at(-1), ["error", "Couldn't save the screenshot."]);
  assert.equal(calls.filter((c) => c[0] === "chatSend").length, 0);
  assert.equal(btn("Save whiteboard to chat").disabled, false, "the button is usable again");
});

test("CALL-036: saving an empty whiteboard says 'Nothing to capture yet.' and posts nothing", async () => {
  await mountPanel(controls({ drawOps: [] }));
  await act(async () => { fireEvent.click(btn("Save whiteboard to chat")); });
  await flush();
  assert.deepEqual(toasts.at(-1), ["error", "Nothing to capture yet."]);
  assert.equal(calls.filter((c) => c[0] === "upload").length, 0);
  assert.equal(calls.filter((c) => c[0] === "chatSend").length, 0);
});

test("CALL-036: during a screen share whose video has no frame yet and an empty board, saving says 'Nothing to capture yet.'", async () => {
  await mountPanel(controls({ whiteboardOpenerId: null, screenSharerId: "bbb:s2", participants: [{ ...remote, sharing: true }], drawOps: [] }));
  await act(async () => { fireEvent.click(btn("Save whiteboard to chat")); });
  await flush();
  assert.deepEqual(toasts.at(-1), ["error", "Nothing to capture yet."]);
  assert.equal(calls.filter((c) => c[0] === "chatSend").length, 0);
});
