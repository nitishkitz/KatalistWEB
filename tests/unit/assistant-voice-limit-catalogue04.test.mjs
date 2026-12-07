// Catalogue 04 · VOICE-016. Spoken turns should share the typed Ask limit
// (ASSISTANT_QUERY_LIMIT, key query:<userId>). The bridge runs with fake STT,
// TTS and turn runners; nothing reaches Sarvam or Supabase.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createVoiceBridge } from "../../server/lib/assistant-voice-bridge.ts";
import { encodeAudioFrame } from "../../src/domain/assistant/assistant-voice-protocol.ts";
import { ASSISTANT_QUERY_LIMIT, checkRateLimit, resetRateLimits } from "../../server/lib/assistant-limits.ts";

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const START = { type: "start", v: 1, codec: "pcm_s16le", sampleRate: 16000, context: "work", token: "t".repeat(40) };

function harness(userId) {
  const out = { text: [], turns: [] };
  let handlers;
  const deps = {
    authenticate: async (token) => (token === START.token ? { userId, client: {} } : null),
    openStt: async (_language, h) => {
      handlers = h;
      return { open: true, isOpen() { return this.open; }, startUtterance() {}, send() {}, endUtterance() {}, cancelUtterance() {}, close() { this.open = false; } };
    },
    synthesize: async () => {},
    ttsCodec: "pcm_s16le;rate=24000",
    runTurn: async (input, _userId, _client, turnId, send) => {
      out.turns.push(input.question);
      send({ turnId, seq: 1, type: "accepted" });
      send({ turnId, seq: 2, type: "answer", answer: { intent: "attention_items", answer_markdown: "Done.", citations: [], actions: [], freshness: { timezone: "UTC", is_partial: false } }, facts: { scope: null, things: [], nudge_recommendations: [] } });
      send({ turnId, seq: 3, type: "completed" });
    },
    now: () => Date.now(),
    makeId: (() => { let i = 0; return () => `id-${++i}`; })(),
    log: () => {},
  };
  const bridge = createVoiceBridge({ sendText: (m) => out.text.push(JSON.parse(m)), sendBinary: () => {}, close: () => {} }, deps);
  return { bridge, out, handlers: () => handlers };
}
let frameSeq = 0;
async function speak(h, text) {
  h.bridge.onBinary(encodeAudioFrame(frameSeq++, new Uint8Array(3200).fill(7)));
  await tick();
  const { sessionId, turn } = h.bridge.state;
  if (turn?.id) await h.bridge.onText(JSON.stringify({ type: "speech_end", sessionId, turnId: turn.id }));
  h.handlers().onFinal(text);
  await tick(25);
}

test("VOICE-016: a user who already made 20 typed asks this minute is refused a spoken turn", async () => {
  resetRateLimits();
  const user = "voice-limit-user-1";
  for (let i = 0; i < ASSISTANT_QUERY_LIMIT.limit; i += 1) checkRateLimit(`query:${user}`, ASSISTANT_QUERY_LIMIT);
  const h = harness(user);
  await h.bridge.onText(JSON.stringify(START));
  await tick();
  await speak(h, "what is due today");
  assert.equal(h.out.turns.length, 0, "a spoken turn ran past the Ask rate limit");
  assert.ok(h.out.text.some((m) => m.type === "error" && /rate|quickly|wait/i.test(`${m.code} ${m.message}`)), "no rate-limit message was sent");
});

test("VOICE-016: more than 20 spoken turns in a minute are limited like typed Ask", async () => {
  resetRateLimits();
  const h = harness("voice-limit-user-2");
  await h.bridge.onText(JSON.stringify(START));
  await tick();
  for (let i = 0; i < 22; i += 1) await speak(h, `question number ${i}`);
  assert.ok(h.out.turns.length >= 2, `the harness ran only ${h.out.turns.length} spoken turns`);
  assert.ok(h.out.turns.length <= ASSISTANT_QUERY_LIMIT.limit, `${h.out.turns.length} spoken turns ran in one minute`);
});
