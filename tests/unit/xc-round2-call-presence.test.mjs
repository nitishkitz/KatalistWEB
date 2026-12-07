import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";

/**
 * Catalogue 07 XC-INJ-005 (web-unit): a remote participant's shared-document URL in call state is
 * accepted only when it is http(s) (normalizeState, src/features/calls/call-room.ts:1043), so the
 * "Open document" control can never carry javascript:, data: or any other scheme.
 * normalizeState is private, so this drives the exported CallRoom over a scripted realtime client
 * (same fakes as tests/unit/calls-room-catalogue.test.mjs): the peer's "state" broadcast, and state
 * that arrives before the peer shows up in presence (the pending path, call-room.ts:499).
 */

class FakePC {
  constructor() { this.signalingState = "stable"; this.connectionState = "new"; this.iceConnectionState = "new"; }
  addTrack() {}
  async setLocalDescription() {}
  async setRemoteDescription() {}
  async addIceCandidate() {}
  restartIce() {}
  close() {}
  getTransceivers() { return []; }
  getSenders() { return []; }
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
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  writable: true,
  value: { mediaDevices: { getUserMedia: async () => new FakeStream([{ kind: "audio", id: "a1", enabled: true, stop() {} }]) } },
});
globalThis.fetch = async (url) => { throw new Error(`no network in tests: ${url}`); };

let channels;
let presence;
function makeChannel(name, opts) {
  const ch = { name, opts, handlers: [] };
  ch.on = (type, filter, cb) => (ch.handlers.push({ type, filter, cb }), ch);
  ch.subscribe = () => ch;
  ch.track = async () => {};
  ch.untrack = async () => {};
  ch.send = async () => "ok";
  ch.presenceState = () => presence;
  return ch;
}
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      channel: (name, opts) => { const ch = makeChannel(name, opts); channels.push(ch); return ch; },
      removeChannel: async () => {},
      from: () => ({ insert: () => ({ then: (resolve) => resolve({ error: null }) }) }),
    },
  },
});

const { CallRoom } = await import("@/features/calls/call-room");

const flush = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const PEER = "aaa:s1";
const SELF = "bbb:s2";
const callChannel = () => channels.find((c) => c.name.startsWith("call:"));
const handler = (type, event) => callChannel().handlers.find((x) => x.type === type && (event === undefined || x.filter?.event === event)).cb;
const broadcastState = (state) => handler("broadcast", "state")({ payload: { from: PEER, sessionId: "sess-peer", state } });
const syncPresence = () => {
  presence = { aaa: [{ id: PEER, name: "Ravi", sessionId: "sess-peer" }] };
  handler("presence")();
};

let room;
let last;
beforeEach(async () => {
  channels = [];
  presence = {};
  last = { participants: [] };
  mock.timers.enable({ apis: ["setTimeout"] });
  room = new CallRoom({ listId: "l1", selfId: SELF, selfName: "Me", onState: (s) => { last = s; } });
  await room.join({ audio: true, video: false });
});
afterEach(() => { room.leave(); mock.timers.reset(); });

const peer = () => last.participants.find((p) => p.id === PEER);
const BAD = [
  "javascript:alert(1)",
  "JaVaScRiPt:alert(document.cookie)",
  " javascript:alert(1)",
  "data:text/html,<script>alert(1)</script>",
  "vbscript:msgbox(1)",
  "file:///etc/passwd",
  "//evil.example/doc.pdf",
  "ftp://example.com/doc.pdf",
];

test("XC-INJ-005: a peer's state broadcast with a non-http(s) docUrl is dropped, with its name and kind", async () => {
  syncPresence();
  await flush();
  assert.ok(peer(), "the peer joined");
  for (const docUrl of BAD) {
    broadcastState({ docUrl, docName: "Q3 plan.pdf", docKind: "pdf" });
    await flush();
    assert.equal(peer().docUrl, null, `${JSON.stringify(docUrl)} must not reach the participant`);
    assert.equal(peer().docName, null, `${JSON.stringify(docUrl)}: no document name without a safe URL`);
    assert.equal(peer().docKind, null, `${JSON.stringify(docUrl)}: no document kind without a safe URL`);
  }
});

test("XC-INJ-005: a non-string docUrl (object, number) is dropped", async () => {
  syncPresence();
  await flush();
  for (const docUrl of [{ toString: () => "https://x" }, 42, ["https://x"]]) {
    broadcastState({ docUrl, docName: "x", docKind: "pdf" });
    await flush();
    assert.equal(peer().docUrl, null);
  }
});

test("XC-INJ-005: http and https document URLs are accepted (control)", async () => {
  syncPresence();
  await flush();
  broadcastState({ docUrl: "https://files.katalist.test/q3.pdf", docName: "Q3 plan.pdf", docKind: "pdf" });
  await flush();
  assert.equal(peer().docUrl, "https://files.katalist.test/q3.pdf");
  assert.equal(peer().docName, "Q3 plan.pdf");
  assert.equal(peer().docKind, "pdf");
  broadcastState({ docUrl: "HTTP://files.katalist.test/a.png", docName: "a.png", docKind: "image" });
  await flush();
  assert.equal(peer().docUrl, "HTTP://files.katalist.test/a.png");
});

test("XC-INJ-005: state that arrives before the peer is in presence is normalised too (pending path)", async () => {
  broadcastState({ docUrl: "javascript:alert(1)", docName: "x.pdf", docKind: "pdf", muted: true });
  syncPresence();
  await flush();
  assert.ok(peer(), "the peer joined");
  assert.equal(peer().docUrl, null);
  assert.equal(peer().docName, null);
  assert.equal(peer().muted, true, "the rest of the pending state still applies");
});
