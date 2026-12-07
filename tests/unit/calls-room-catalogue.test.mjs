import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h } from "react";
import { act } from "react";
import { render, cleanup } from "@testing-library/react";
import { InteractionBlockerProvider } from "@/components/katalist/InteractionBlockerProvider";

/**
 * Catalogue 03 CALL-004 / 021 / 025 / 026 / 028 / 030 / 047: the web call
 * room (src/features/calls/call-room.ts) over a scripted Supabase realtime
 * client, a fake RTCPeerConnection and fake media. Timers are mocked so the
 * 1.5 s polite hold and the 6 s watchdog can be stepped through.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// ── Fakes ───────────────────────────────────────────────────────────────────
const pcs = [];
const desc = (type, tag = "") => ({ type, sdp: `${type}-sdp${tag}`, toJSON() { return { type, sdp: this.sdp }; } });
class FakePC {
  constructor(cfg) {
    this.cfg = cfg;
    this.signalingState = "stable";
    this.connectionState = "new";
    this.iceConnectionState = "new";
    this.localDescription = null;
    this.remoteDescription = null;
    this.candidates = [];
    this.closed = false;
    this.rolledBack = false;
    pcs.push(this);
  }
  // Like a browser, several addTrack() calls in one task raise one negotiationneeded.
  addTrack() {
    if (this.negotiationQueued) return;
    this.negotiationQueued = true;
    queueMicrotask(() => { this.negotiationQueued = false; if (this.signalingState === "stable") this.onnegotiationneeded?.(); });
  }
  async setLocalDescription() {
    await null;
    if (this.signalingState === "have-remote-offer") {
      this.localDescription = desc("answer");
      this.signalingState = "stable";
    } else {
      this.localDescription = desc("offer");
      this.signalingState = "have-local-offer";
    }
  }
  async setRemoteDescription(d) {
    await null;
    if (d.type === "offer") {
      if (this.signalingState === "have-local-offer") { this.rolledBack = true; this.localDescription = null; }
      this.signalingState = "have-remote-offer";
    } else {
      if (this.signalingState !== "have-local-offer") throw new Error("InvalidStateError");
      this.signalingState = "stable";
    }
    this.remoteDescription = d;
  }
  async addIceCandidate(c) { this.candidates.push(c); }
  restartIce() {}
  close() { this.closed = true; }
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
const mediaRequests = [];
globalThis.navigator.mediaDevices = {
  getUserMedia: async (c) => {
    mediaRequests.push(c);
    const tracks = [{ kind: "audio", id: "a1", enabled: true, stop() {} }];
    if (c.video) tracks.push({ kind: "video", id: "v1", enabled: true, stop() {} });
    return new FakeStream(tracks);
  },
};
const fetchCalls = [];
globalThis.fetch = async (url) => { fetchCalls.push(String(url)); return { ok: false, json: async () => ({}) }; };

let channels;
let signals;
let insertError;
let presence;
let callStatus; // status the call channel reports on subscribe
function makeChannel(name, opts) {
  const ch = { name, opts, handlers: [], sent: [], subscribeCb: null };
  ch.on = (type, filter, cb) => (ch.handlers.push({ type, filter, cb }), ch);
  ch.subscribe = (cb) => { ch.subscribeCb = cb ?? null; if (cb && name.startsWith("call:") && callStatus) cb(callStatus); return ch; };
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
        insert: (row) => {
          signals.push({ table, ...row });
          return { then: (resolve) => resolve({ error: insertError }) };
        },
      }),
    },
  },
});
mock.module("sonner", { namedExports: { toast: Object.assign(() => {}, { error: (m) => toastErrors.push(m), success: () => {} }) } });
const toastErrors = [];

const { CallRoom } = await import("@/features/calls/call-room");
const { useListCall } = await import("@/features/calls/use-list-call");

const flush = async (n = 8) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

beforeEach(() => {
  pcs.length = 0;
  mediaRequests.length = 0;
  fetchCalls.length = 0;
  toastErrors.length = 0;
  channels = [];
  signals = [];
  insertError = null;
  presence = {};
  callStatus = null;
  mock.timers.enable({ apis: ["setTimeout"] });
});
afterEach(() => { mock.timers.reset(); cleanup(); });

const POLITE = "aaa:s1"; // smaller id
const IMPOLITE = "bbb:s2";
const callChannel = () => channels.find((c) => c.name.startsWith("call:"));
const signalChannel = () => channels.find((c) => c.name.startsWith("call-signals:"));
const broadcast = (event, payload) => callChannel().handlers.find((x) => x.type === "broadcast" && x.filter.event === event).cb({ payload });

async function joinedRoom(selfId, peerId, extra = {}) {
  const errors = [];
  let state = { participants: [] };
  const room = new CallRoom({
    listId: "l1", selfId, selfName: "Me",
    onState: (s) => { state = s; },
    onSignalingError: (s) => errors.push(s),
    ...extra,
  });
  await room.join();
  presence = { [peerId.split(":")[0]]: [{ id: peerId, name: "Ravi", sessionId: "sess-peer" }] };
  callChannel().handlers.find((x) => x.type === "presence").cb();
  await flush();
  return { room, errors, state: () => state };
}
function deliver(selfId, peerId, kind, payload) {
  const [fromProfile, fromSession] = peerId.split(":");
  const [toProfile, toSession] = selfId.split(":");
  signalChannel().handlers.find((x) => x.type === "postgres_changes").cb({
    new: { list_id: "l1", from_profile: fromProfile, from_session: fromSession, to_profile: toProfile, to_session: toSession, kind, payload },
  });
}
const sdpSent = (type) => signals.filter((s) => s.kind === "sdp" && s.payload.description.type === type);

// ── CALL-021 ────────────────────────────────────────────────────────────────
test("CALL-021: with no TURN or Metered settings the room uses Google STUN and fetches no credentials", async () => {
  const { room } = await joinedRoom(IMPOLITE, POLITE);
  assert.equal(pcs.length, 1);
  assert.deepEqual(pcs[0].cfg.iceServers, [{ urls: ["stun:stun.l.google.com:19302"] }]);
  assert.deepEqual(fetchCalls, []);
  room.leave();
});

test("CALL-021: the call channel is private with presence keyed by the caller", async () => {
  const { room } = await joinedRoom(IMPOLITE, POLITE);
  assert.equal(callChannel().name, "call:l1");
  assert.equal(callChannel().opts.config.private, true);
  assert.equal(callChannel().opts.config.presence.key, IMPOLITE);
  room.leave();
});

// ── CALL-025 ────────────────────────────────────────────────────────────────
test("CALL-025: the impolite side (larger id) offers at once, as a call_signals row addressed to the peer", async () => {
  const { room } = await joinedRoom(IMPOLITE, POLITE);
  const offers = sdpSent("offer");
  assert.equal(offers.length, 1);
  assert.equal(offers[0].table, "call_signals");
  assert.equal(offers[0].to_profile, "aaa");
  assert.equal(offers[0].to_session, "s1");
  assert.equal(offers[0].from_session, "s2");
  room.leave();
});

test("CALL-025: the polite side holds its offer for 1.5 s and answers the other side's offer instead", async () => {
  const { room } = await joinedRoom(POLITE, IMPOLITE);
  mock.timers.tick(1_400);
  await flush();
  assert.equal(sdpSent("offer").length, 0, "no offer during the hold");
  deliver(POLITE, IMPOLITE, "sdp", { description: { type: "offer", sdp: "o" }, conn: "remote-1" });
  await flush();
  assert.equal(sdpSent("answer").length, 1);
  mock.timers.tick(500);
  await flush();
  assert.equal(sdpSent("offer").length, 0, "the polite side never sends its own opening offer once answered");
  room.leave();
});

test("CALL-025: if nothing arrives during the hold, the polite side offers itself", async () => {
  const { room } = await joinedRoom(POLITE, IMPOLITE);
  mock.timers.tick(1_600);
  await flush();
  assert.equal(sdpSent("offer").length, 1);
  room.leave();
});

test("CALL-025: on glare the polite side rolls back its offer and answers", async () => {
  const { room } = await joinedRoom(POLITE, IMPOLITE);
  mock.timers.tick(1_600);
  await flush();
  assert.equal(pcs[0].signalingState, "have-local-offer");
  deliver(POLITE, IMPOLITE, "sdp", { description: { type: "offer", sdp: "o" }, conn: "remote-1" });
  await flush();
  assert.equal(pcs[0].rolledBack, true);
  assert.equal(sdpSent("answer").length, 1);
  room.leave();
});

test("CALL-025: on glare the impolite side ignores the colliding offer", async () => {
  const { room } = await joinedRoom(IMPOLITE, POLITE);
  deliver(IMPOLITE, POLITE, "sdp", { description: { type: "offer", sdp: "o" }, conn: "remote-1" });
  await flush();
  assert.equal(sdpSent("answer").length, 0);
  assert.equal(pcs[0].signalingState, "have-local-offer");
  room.leave();
});

test("CALL-025: ICE that beats its offer is queued and applied once the offer lands", async () => {
  const { room } = await joinedRoom(POLITE, IMPOLITE);
  deliver(POLITE, IMPOLITE, "ice", { candidate: { candidate: "c1" }, conn: "remote-1" });
  await flush();
  assert.deepEqual(pcs[0].candidates, []);
  deliver(POLITE, IMPOLITE, "sdp", { description: { type: "offer", sdp: "o" }, conn: "remote-1" });
  await flush();
  assert.deepEqual(pcs[0].candidates, [{ candidate: "c1" }]);
  room.leave();
});

test("CALL-025: an answer addressed to an older connection is ignored; the current one is applied", async () => {
  const { room } = await joinedRoom(IMPOLITE, POLITE);
  const myConn = sdpSent("offer")[0].payload.conn;
  deliver(IMPOLITE, POLITE, "sdp", { description: { type: "answer", sdp: "a" }, conn: "remote-1", toConn: "an-old-connection" });
  await flush();
  assert.equal(pcs[0].signalingState, "have-local-offer", "a stale answer is not applied");
  deliver(IMPOLITE, POLITE, "sdp", { description: { type: "answer", sdp: "a" }, conn: "remote-1", toConn: myConn });
  await flush();
  assert.equal(pcs[0].signalingState, "stable");
  room.leave();
});

// ── CALL-026 ────────────────────────────────────────────────────────────────
test("CALL-026: the call still connects when the impolite side's first offer is lost", async () => {
  const { room } = await joinedRoom(IMPOLITE, POLITE);
  assert.equal(sdpSent("offer").length, 1, "this first offer never reaches the polite side");
  // After its own 1.5 s hold, the polite side offers.
  mock.timers.tick(1_600);
  deliver(IMPOLITE, POLITE, "sdp", { description: { type: "offer", sdp: "polite-offer" }, conn: "remote-1" });
  await flush();
  for (let i = 0; i < 6; i++) { mock.timers.tick(6_000); await flush(); }
  const answered = sdpSent("answer").length > 0;
  const reoffered = sdpSent("offer").length > 1;
  assert.ok(answered || reoffered, "after 36 s nothing was answered or re-offered: the pair waits forever");
  room.leave();
});

// ── CALL-028 / CALL-047 ─────────────────────────────────────────────────────
test("CALL-028: a call channel error or time-out is reported to the caller", async () => {
  const { room, errors } = await joinedRoom(IMPOLITE, POLITE);
  callChannel().subscribeCb("CHANNEL_ERROR");
  callChannel().subscribeCb("TIMED_OUT");
  assert.deepEqual(errors, ["CHANNEL_ERROR", "TIMED_OUT"]);
  room.leave();
});

test("CALL-028: a call channel that closes while still in the call is reported too", async () => {
  const { room, errors } = await joinedRoom(IMPOLITE, POLITE);
  callChannel().subscribeCb("CLOSED");
  assert.equal(errors.length, 1, "CLOSED is not reported");
  room.leave();
});

test("CALL-028: the call-signals:<id> subscription reports its failures", async () => {
  const { room, errors } = await joinedRoom(IMPOLITE, POLITE);
  const cb = signalChannel().subscribeCb;
  assert.equal(typeof cb, "function", "call-signals is subscribed without a status callback");
  cb("CHANNEL_ERROR");
  assert.equal(errors.length, 1);
  room.leave();
});

test("CALL-028: a refused private call channel is not shown as a connected call", async () => {
  callStatus = "CHANNEL_ERROR";
  let controls;
  function Probe() { controls = useListCall("l1", IMPOLITE, "Me"); return null; }
  await act(async () => { render(h(InteractionBlockerProvider, null, h(Probe))); });
  await act(async () => { await controls.join(); });
  assert.ok(toastErrors.includes("Lost connection to the call service. Trying to reconnect…"));
  assert.notEqual(controls.lifecycle, "connected", "the call reads as connected although the channel was refused");
  await act(async () => { controls.leave(); });
});

test("CALL-047: refused signal inserts (for example an expired session) are reported, not only logged", async () => {
  insertError = { code: "42501", message: "new row violates row-level security policy" };
  const { room, errors } = await joinedRoom(IMPOLITE, POLITE);
  assert.ok(signals.length > 0, "an insert was attempted");
  assert.ok(errors.length > 0, "the refused signal is only console.warn'd");
  room.leave();
});

// ── CALL-030 ────────────────────────────────────────────────────────────────
test("CALL-030: a bye broadcast that names a participant who is still present is ignored", async () => {
  const { room, state } = await joinedRoom(IMPOLITE, POLITE);
  assert.equal(state().participants.length, 1);
  broadcast("bye", { from: POLITE });
  assert.equal(state().participants.length, 1, "anyone in the room can drop another participant by naming them");
  room.leave();
});

test("CALL-030: a state broadcast that names another participant is not trusted", async () => {
  const { room, state } = await joinedRoom(IMPOLITE, POLITE);
  broadcast("state", { from: POLITE, sessionId: "sess-peer", state: { muted: true, raisedHand: true, raisedSince: 1 } });
  const peer = state().participants.find((p) => p.id === POLITE);
  assert.equal(peer.muted, false, "a spoofed mute is applied");
});

test("CALL-030: a bye signal row stamped by the database drops that person", async () => {
  const { room, state } = await joinedRoom(IMPOLITE, POLITE);
  deliver(IMPOLITE, POLITE, "bye", {});
  assert.equal(state().participants.length, 0);
  room.leave();
});

// ── CALL-004 (hook level) ───────────────────────────────────────────────────
test("CALL-004: an audio-only join asks for the microphone only", async () => {
  let controls;
  function Probe() { controls = useListCall("l1", IMPOLITE, "Me"); return null; }
  await act(async () => { render(h(InteractionBlockerProvider, null, h(Probe))); });
  await act(async () => { await controls.join({ audioOnly: true }); });
  assert.equal(mediaRequests.length, 1);
  assert.equal(mediaRequests[0].video, false);
  assert.ok(mediaRequests[0].audio);
  await act(async () => { controls.leave(); });
});
