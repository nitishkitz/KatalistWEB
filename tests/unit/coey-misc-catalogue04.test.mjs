// Catalogue 04 · server-side Coey rows: Ask context, agent loop limits and
// gates, presentation and agent switches, stream failures, the voice turn
// input and the viewer-only nudge field. The Supabase client is a fake,
// every model key is removed and fetch is recorded and refused, so no
// request leaves the process and no model is called.
import assert from "node:assert/strict";
import { test, mock, after } from "node:test";
import { fakeSupabase, eqValue, inValue } from "../support/fake-supabase-client.mjs";

for (const k of ["SARVAM_API_KEY", "CODE_ACTIVITY_SARVAM_API_KEY", "COEY_VOICE_ENABLED", "KATALIST_ASK_AGENT", "KATALIST_ASK_PRESENTATION"]) delete process.env[k];
process.env.SUPABASE_URL = "https://fake.supabase.test";
process.env.SUPABASE_PUBLISHABLE_KEY = "fake-publishable-key";
const realFetch = globalThis.fetch;
const fetched = [];
globalThis.fetch = async (url, init) => {
  fetched.push({ url: String(url), body: typeof init?.body === "string" ? init.body : "" });
  throw new Error("network disabled in tests");
};
after(() => { globalThis.fetch = realFetch; });

mock.module("@supabase/supabase-js", {
  namedExports: {
    createClient: () => fakeSupabase({
      auth: { getUser: (token) => ({ data: { user: { id: token } }, error: null }) },
      tables: {},
    }),
  },
});
mock.module("@tanstack/react-router", { namedExports: { createFileRoute: () => (config) => config } });

const limits = await import("../../server/lib/assistant-limits.ts");
const { Route: query } = await import("../../src/routes/api/assistant/query.ts");
const { runCoeyTurn, defaultTurnDeps } = await import("../../server/lib/assistant-stream.ts");
const { runAgent } = await import("../../server/lib/coey/agent/agent.ts");
const { AgentTools } = await import("../../server/lib/coey/agent/tools.ts");
const { Workspace } = await import("../../server/lib/coey/agent/workspace.ts");
const { zonedInstant } = await import("../../src/domain/coey/calendar.ts");
const { answerAssistantQuestion } = await import("../../server/lib/assistant.ts");
const { createVoiceBridge } = await import("../../server/lib/assistant-voice-bridge.ts");
const { encodeAudioFrame } = await import("../../src/domain/assistant/assistant-voice-protocol.ts");

// ------------------------------------------------------------ fixtures ----

const IST = "Asia/Kolkata";
const NOW = zonedInstant("2026-10-13", 11 * 60, IST);
const iso = (d, m = 600) => new Date(zonedInstant(d, m, IST)).toISOString();
const ME = "a-me", AVANI = "a-avani", RAVI1 = "a-ravi1", RAVI2 = "a-ravi2";
const NAMES = { [ME]: "You", [AVANI]: "Avani Rao", [RAVI1]: "Ravi Kumar", [RAVI2]: "Ravi Teja" };
const thing = (id, owner, holder, over = {}) => ({
  id, title: id, notes: null, mode: "work", list_id: null, list: null, status: "not_started", acknowledgement: "waiting_for_catch",
  due_at: null, created_at: iso("2026-10-12"), updated_at: iso("2026-10-12"), sorted_at: null, caught_at: null,
  owner_actor_id: owner, owner: NAMES[owner], holder_actor_id: holder, holder: NAMES[holder],
  sent_by_me: owner === ME && holder !== ME, in_my_court: holder === ME, open: true, lane: holder === ME ? "next" : null,
  concern: owner === ME && holder !== ME ? "not_caught" : null, promise_at: null, snoozed_until: null, bucket_ids: [],
  can_nudge_now: owner === ME && holder !== ME, files: [], my_last_nudge_at: null, ...over,
});
function workspace(things) {
  const ws = new Workspace(null, "me", NOW);
  ws.load = async () => {};
  Object.assign(ws, {
    timezone: IST, viewerName: "Deva Rao", myActorId: ME,
    people: [
      { actor_id: ME, profile_id: "me", name: "Deva Rao", connected: false, me: true },
      { actor_id: AVANI, profile_id: "avani", name: "Avani Rao", connected: true, me: false },
      { actor_id: RAVI1, profile_id: "r1", name: "Ravi Kumar", connected: true, me: false },
      { actor_id: RAVI2, profile_id: "r2", name: "Ravi Teja", connected: true, me: false },
    ],
    lists: [{ id: "L-shared", name: "Shared with Ravi", mode: "work" }], buckets: [],
    things: things ?? [
      thing("from-avani-1", AVANI, ME), thing("to-avani", ME, AVANI, { concern: "stale" }),
      thing("to-ravi", ME, RAVI1), thing("to-ravi-fresh", ME, RAVI1, { can_nudge_now: false }),
    ],
  });
  return ws;
}
function sarvam(replies) {
  const sent = [];
  const fetchImpl = async (_url, init) => {
    sent.push(JSON.parse(init.body));
    const reply = replies.shift() ?? { content: "Here is what I found." };
    return new Response(JSON.stringify({ choices: [{ message: reply }] }), { status: 200 });
  };
  return { fetchImpl, sent };
}
const toolCalls = (step, calls) => ({ content: null, tool_calls: calls.map(([name, args], i) => ({ id: `c-${step}-${i}`, type: "function", function: { name, arguments: JSON.stringify(args) } })) });
const agentDeps = (fetchImpl, ws = workspace()) => ({ client: null, userId: "me", apiKey: "k", model: "m", fetchImpl, workspace: ws });
const ask = (question, fetchImpl, { history = [], ws } = {}) =>
  runAgent({ question, history, mode: "work" }, agentDeps(fetchImpl, ws), () => {}, new AbortController().signal);

// ------------------------------------------------------------- COEY-014 ---

function req(body) {
  return new Request("https://example.test/api/assistant/query", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer user-context" },
    body: JSON.stringify(body),
  });
}

test("COEY-014: any context other than \"home\" runs the Ask turn in Work", async () => {
  for (const context of ["HOME", "Home", "office", 42, null, undefined, "work"]) {
    limits.resetRateLimits();
    const response = await query.server.handlers.POST({ request: req({ question: "what is due", context }) });
    assert.equal(response.status, 200, `context ${JSON.stringify(context)}`);
    const body = await response.json();
    assert.equal(body.facts.scope.type, "work", `context ${JSON.stringify(context)} ran in ${body.facts.scope.type}`);
    assert.equal(body.facts.scope.label, "Work");
  }
  limits.resetRateLimits();
  const home = await (await query.server.handlers.POST({ request: req({ question: "what is due", context: "home" }) })).json();
  assert.equal(home.facts.scope.type, "home");
});

// ------------------------------------------------------------- agent loop -

test("COEY-085: a model that keeps calling tools gets at most 6 steps of 4 tool calls, then one tool_choice none call answers", async () => {
  const replies = Array.from({ length: 6 }, (_, step) => toolCalls(step, Array.from({ length: 5 }, () => ["find_things", { relation: "i_sent" }])));
  replies.push({ content: "Here is what I found." });
  const { fetchImpl, sent } = sarvam(replies);
  const answer = await ask("what did I send", fetchImpl);
  assert.equal(sent.length, 7, `the agent made ${sent.length} model calls`);
  assert.deepEqual(sent.slice(0, 6).map((b) => b.tool_choice), Array(6).fill("auto"));
  assert.equal(sent[6].tool_choice, "none", "the final call must not allow more tools");
  assert.equal(sent[6].messages.at(-1).content, "Answer now from the tool results above.");
  const toolMessages = sent[6].messages.filter((m) => m.role === "tool");
  assert.equal(toolMessages.length, 24, "4 tool calls per step for 6 steps");
  for (const m of sent[6].messages.filter((x) => x.role === "assistant" && x.tool_calls)) assert.equal(m.tool_calls.length, 4);
  assert.ok(answer, "the final call answers from what was already read");
  assert.match(answer.answer_markdown, /Here is what I found/);
});

test("COEY-086: a follow-up answered from memory on step 0 is pushed once to use the tools, then the next reply is taken", async () => {
  const history = [{ role: "user", content: "what's pending with avani" }, { role: "assistant", content: "**3 Things** with Avani." }];
  const { fetchImpl, sent } = sarvam([{ content: "From memory: nothing overdue." }, { content: "Nothing is overdue." }]);
  const answer = await ask("only overdue", fetchImpl, { history });
  assert.equal(sent.length, 2, `the agent made ${sent.length} model calls`);
  const pushes = sent[1].messages.filter((m) => m.role === "user" && /^Use the tools for this follow-up/.test(m.content));
  assert.equal(pushes.length, 1, "the follow-up push is sent exactly once");
  assert.match(pushes[0].content, /run the previous search again with the change, then call show_answer/);
  assert.ok(answer);
  assert.match(answer.answer_markdown, /Nothing is overdue/);

  const fresh = sarvam([{ content: "Nothing is overdue." }]);
  await ask("only overdue", fresh.fetchImpl);
  assert.equal(fresh.sent.length, 1, "with no history there is no push");
});

test("COEY-093: when the heading states 2 Things but the chosen ref holds 3, the rows come from the single search whose total is 2", async () => {
  const { fetchImpl } = sarvam([
    toolCalls(0, [["find_things", { relation: "i_sent" }], ["find_things", { person: "Ravi Kumar", relation: "i_sent" }]]),
    toolCalls(1, [["show_answer", { heading: "2 Things are with Ravi Kumar", description: "Both are waiting.", results: ["r1"], group_by: "none" }]]),
  ]);
  const answer = await ask("what did I send to ravi kumar", fetchImpl);
  assert.ok(answer, "the answer was dropped");
  const rows = answer.presentation.blocks.find((b) => b.type === "thing_list").groups.flatMap((g) => g.records.map((r) => r.id));
  assert.deepEqual(rows.sort(), ["to-ravi", "to-ravi-fresh"]);
});

test("COEY-088: with KATALIST_ASK_PRESENTATION=off the agent answer carries no presentation; without it, it does", async () => {
  const replies = () => [toolCalls(0, [["find_things", { relation: "i_sent" }]]), toolCalls(1, [["show_answer", { heading: "3 Things you sent", description: "They are with others.", results: ["r1"], group_by: "none" }]])];
  process.env.KATALIST_ASK_PRESENTATION = "off";
  try {
    const off = await ask("what did I send", sarvam(replies()).fetchImpl);
    assert.ok(off);
    assert.equal("presentation" in off, false);
    assert.match(off.answer_markdown, /3 Things you sent/);
  } finally { delete process.env.KATALIST_ASK_PRESENTATION; }
  const on = await ask("what did I send", sarvam(replies()).fetchImpl);
  assert.ok(on.presentation, "the control run has no presentation, so the off check proves nothing");
});

test("COEY-088: with KATALIST_ASK_PRESENTATION=off the older answers keep their groups and gain no presentation", async () => {
  process.env.KATALIST_ASK_PRESENTATION = "off";
  try {
    const d = defaultTurnDeps(fakeSupabase(), "u1");
    const answer = { intent: "attention_items", answer_markdown: "Two Things need you.", groups: [{ key: "g", title: "Waiting", thing_ids: ["t1"], total: 1 }], citations: [], actions: [] };
    const shown = await d.present(answer, "work");
    assert.equal(shown, answer);
    assert.equal("presentation" in shown, false);
  } finally { delete process.env.KATALIST_ASK_PRESENTATION; }
});

test("COEY-087: with KATALIST_ASK_AGENT=off no agent is wired and no agent (tool) call is made; the older paths answer", async () => {
  const run = async () => {
    fetched.length = 0;
    const d = defaultTurnDeps(fakeSupabase({ tables: {} }), "u1");
    const events = [];
    await runCoeyTurn({ question: "what is due today", context: "work", history: [] }, { ...d, log: () => {} }, "turn-087", (e) => events.push(e), new AbortController().signal);
    return { d, events, toolCalls: fetched.filter((f) => /"tools"\s*:/.test(f.body)).length };
  };
  process.env.SARVAM_API_KEY = "test-key-never-sent";
  try {
    process.env.KATALIST_ASK_AGENT = "off";
    const off = await run();
    assert.equal(off.d.agent, undefined, "the agent is still wired with KATALIST_ASK_AGENT=off");
    assert.equal(off.toolCalls, 0, "an agent (tool) model call was attempted");
    assert.equal(off.events.filter((e) => e.type === "answer").length, 1, "the older paths did not answer");
    assert.equal(off.events.at(-1).type, "completed");
    delete process.env.KATALIST_ASK_AGENT;
    const on = await run();
    assert.equal(typeof on.d.agent, "function", "control: the agent is wired by default");
    assert.ok(on.toolCalls > 0, "control: the default turn attempts an agent call, so the off check is meaningful");
  } finally {
    delete process.env.SARVAM_API_KEY;
    delete process.env.KATALIST_ASK_AGENT;
    fetched.length = 0;
  }
});

// ---------------------------------------------------------- STRM-003 -----

test("STRM-003: an unexpected exception inside the turn ends in exactly one error event assistant_failed, without the raw message", async () => {
  const facts = {
    schema_version: "katalist.assistant.facts.v1", generated_at: "x",
    freshness: { source_max_updated_at: null, timezone: "UTC", is_partial: false },
    viewer: { profile_id: "v", actor_id: "me", display_name: "Me", context: "work" },
    scope: { type: "work", id: null, label: "Work", context: "work" },
    summary: { active_count: 0, completed_count: 0, cancelled_count: 0, not_started_count: 0, in_progress_count: 0, overdue_count: 0, due_today_count: 0, waiting_for_catch_count: 0, unassigned_count: 0 },
    people: [], workload: [], lists: [], nudge_recommendations: [], things: [],
  };
  const base = {
    client: {}, userId: "u1", resolveScope: async () => ({ kind: "none" }), verifyChoice: async () => null,
    buildFacts: async () => facts, answer: async () => ({ intent: "scope_summary", answer_markdown: "x", citations: [], actions: [], freshness: facts.freshness }), log: () => {},
  };
  const failures = {
    "facts read": { buildFacts: async () => { throw new Error("relation things: secret database detail"); } },
    "answer": { answer: async () => { throw new TypeError("Cannot read properties of undefined (secret)"); } },
    "scope lookup": { resolveScope: async () => { throw new RangeError("secret range"); } },
  };
  for (const [where, override] of Object.entries(failures)) {
    const events = [];
    await runCoeyTurn({ question: "What is overdue?", context: "work", history: [] }, { ...base, ...override }, "turn-003", (e) => events.push(e), new AbortController().signal);
    const terminal = events.filter((e) => e.type === "error" || e.type === "completed");
    assert.equal(terminal.length, 1, `${where}: ${terminal.length} terminal events`);
    assert.equal(terminal[0].type, "error", where);
    assert.equal(terminal[0].code, "assistant_failed", where);
    assert.equal(terminal[0].message, "Katalist could not prepare an answer right now.", where);
    assert.doesNotMatch(JSON.stringify(events), /secret/, `${where}: the raw error reached the client`);
    assert.equal(events.at(-1).type, "error", `${where}: an event followed the error`);
  }
});

// ---------------------------------------------------------- PRIV-004 -----

test("PRIV-004: asking about Ravi returns only the Things the viewer shares with Ravi, with no workload or response-time fields", async () => {
  const tools = new AgentTools(workspace(), "work");
  const out = await tools.run("find_things", { person: "Ravi Kumar" });
  assert.equal(out.result.total, 2);
  assert.deepEqual(out.thingIds.sort(), ["to-ravi", "to-ravi-fresh"]);
  assert.doesNotMatch(JSON.stringify(out.result), /workload|response_time|responds|average|other_work|active_count/i);
  const people = await tools.run("people_lists_buckets", {});
  assert.doesNotMatch(JSON.stringify(people.result.connected_people), /\d/, "people listings carry no counts (List counts are the viewer's own and are allowed)");
});

test("PRIV-004: an agent draft that counts Ravi's other work is never shown", async () => {
  const { fetchImpl } = sarvam([
    toolCalls(0, [["find_things", { person: "Ravi Kumar" }]]),
    { content: "Ravi Kumar has 14 Things in total across Katalist." },
    { content: "Ravi Kumar has 14 Things in total across Katalist." },
  ]);
  const answer = await ask("what is ravi kumar working on", fetchImpl);
  assert.equal(answer, null, "a count of Ravi's other work was shown");
});

test("PRIV-004: an agent draft that compares people or reports response times is never shown", async () => {
  const { fetchImpl } = sarvam([
    toolCalls(0, [["find_things", { person: "Ravi Kumar" }]]),
    { content: "\"to-ravi\" is with Ravi Kumar. Ravi usually responds slower than Avani." },
    { content: "\"to-ravi\" is with Ravi Kumar. Ravi usually responds slower than Avani." },
  ]);
  const answer = await ask("what is ravi kumar working on", fetchImpl);
  assert.ok(answer === null || !/slower than|responds|response time/i.test(answer.answer_markdown), `shown: ${answer?.answer_markdown}`);
});

test("PRIV-004: the data-only Ask answer about Ravi never states his workload outside the shared List", async () => {
  const f = {
    schema_version: "katalist.assistant.facts.v1", generated_at: "x",
    freshness: { source_max_updated_at: null, timezone: IST, is_partial: false },
    viewer: { profile_id: "me", actor_id: "me", display_name: "Deva Rao", context: "work" },
    scope: { type: "work", id: null, label: "Work", context: "work" },
    summary: { active_count: 1, completed_count: 0, cancelled_count: 0, not_started_count: 1, in_progress_count: 0, overdue_count: 0, due_today_count: 0, waiting_for_catch_count: 0, unassigned_count: 0 },
    people: [{ actor_id: "ravi", display_name: "Ravi" }],
    workload: [{ actor_id: "ravi", display_name: "Ravi", active_count: 14, overdue_count: 6 }],
    lists: [], nudge_recommendations: [],
    things: [{ id: "t1", title: "Shared report", list_id: "L-shared", status: "not_started", acknowledgement: "none", due_at: null, is_overdue: false, assignee_actor_id: "ravi", assignee_name: "Ravi", owner_actor_id: "me", updated_at: "2026-10-12T00:00:00Z", citation_label: "Shared report" }],
  };
  const answer = await answerAssistantQuestion(f, "what is Ravi working on");
  const text = JSON.stringify({ md: answer.answer_markdown, groups: answer.groups, sources: answer.sources });
  assert.doesNotMatch(text, /\b14\b|\b6\b/, "Ravi's workload counts reached the answer");
  assert.ok(!(answer.sources ?? []).some((s) => s.kind === "workload"), "the answer cites a workload source");
});

// ---------------------------------------------------------- PRIV-014 -----

test("PRIV-014: my_last_nudge_at reflects only the viewer's own nudges (from_actor_id = me)", async () => {
  const nudgeRows = [
    { thing_id: "T1", from_actor_id: "actor-me", created_at: "2026-10-13T03:00:00Z" },
    { thing_id: "T1", from_actor_id: "actor-other", created_at: "2026-10-13T05:00:00Z" },
    { thing_id: "T2", from_actor_id: "actor-other", created_at: "2026-10-13T04:00:00Z" },
  ];
  const client = fakeSupabase({
    tables: {
      profiles: () => ({ data: [{ display_name: "Deva Rao", timezone: IST }] }),
      actors: () => ({ data: [{ id: "actor-me" }] }),
      things: () => ({ data: ["T1", "T2"].map((id) => ({ id, title: id, notes: null, context: "work", list_id: null, work_status: "not_started", acknowledgement: "waiting_for_catch", due_at: null, created_at: "2026-10-12T00:00:00Z", updated_at: "2026-10-12T00:00:00Z", sorted_at: null, caught_at: null, owner_actor_id: "actor-me", current_assignee_actor_id: "actor-ravi", owner_importance: null, assignee_personal_pace: null })) }),
      nudges: (q) => {
        const from = eqValue(q, "from_actor_id");
        const ids = inValue(q, "thing_id") ?? [];
        const rows = nudgeRows.filter((r) => (from === undefined || r.from_actor_id === from) && ids.includes(r.thing_id));
        return { data: rows.sort((a, b) => b.created_at.localeCompare(a.created_at)) };
      },
    },
    rpc: { list_visible_identities: () => ({ data: [] }), list_nudgeable_things: () => ({ data: [] }) },
  });
  const ws = new Workspace(client, "me", NOW);
  await ws.load();
  assert.equal(ws.thing("T1").my_last_nudge_at, "2026-10-13T03:00:00Z", "another person's later nudge was reported as the viewer's");
  assert.equal(ws.thing("T2").my_last_nudge_at, null, "a Thing only someone else nudged shows a viewer nudge");
  const read = client.calls.find((c) => c.table === "nudges");
  assert.equal(eqValue(read, "from_actor_id"), "actor-me");
});

// ---------------------------------------------------------- VOICE-015 ----

test("VOICE-015: a spoken turn runs runCoeyTurn with the user's client, the last 6 history turns and the start's context, List and Bucket; every event is relayed as coey_event", async () => {
  const START = { type: "start", v: 1, codec: "pcm_s16le", sampleRate: 16000, context: "home", listId: "L-voice", bucketId: "B-voice", token: "t".repeat(40) };
  const userClient = { marker: "user-scoped-client" };
  const inputs = [];
  const text = [];
  let handlers;
  const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
  const bridge = createVoiceBridge({ sendText: (m) => text.push(JSON.parse(m)), sendBinary: () => {}, close: () => {} }, {
    authenticate: async (token) => (token === START.token ? { userId: "voice-user", client: userClient } : null),
    openStt: async (_language, h) => { handlers = h; return { open: true, isOpen() { return this.open; }, startUtterance() {}, send() {}, endUtterance() {}, cancelUtterance() {}, close() { this.open = false; } }; },
    synthesize: async () => {},
    ttsCodec: "pcm_s16le;rate=24000",
    runTurn: async (input, userId, client, turnId, send) => {
      inputs.push({ input: structuredClone(input), userId, client });
      send({ turnId, seq: 1, type: "accepted" });
      send({ turnId, seq: 2, type: "status", stage: "reading_facts", text: "Checking your Court" });
      send({ turnId, seq: 3, type: "answer", answer: { intent: "attention_items", answer_markdown: `Answer ${inputs.length}`, citations: [], actions: [], freshness: { timezone: "UTC", is_partial: false } }, facts: { scope: null, things: [], nudge_recommendations: [] } });
      send({ turnId, seq: 4, type: "completed" });
    },
    now: () => Date.now(),
    makeId: (() => { let i = 0; return () => `id-${++i}`; })(),
    log: () => {},
  });
  let frame = 0;
  const speak = async (words) => {
    bridge.onBinary(encodeAudioFrame(frame++, new Uint8Array(3200).fill(7)));
    await tick();
    const { sessionId, turn } = bridge.state;
    if (turn?.id) await bridge.onText(JSON.stringify({ type: "speech_end", sessionId, turnId: turn.id }));
    handlers.onFinal(words);
    await tick(25);
  };
  await bridge.onText(JSON.stringify(START));
  await tick();
  for (let i = 1; i <= 5; i += 1) await speak(`question ${i}`);
  assert.equal(inputs.length, 5, `only ${inputs.length} spoken turns ran`);
  const last = inputs[4];
  assert.equal(last.client, userClient, "the turn did not use the user's own client");
  assert.equal(last.userId, "voice-user");
  assert.equal(last.input.question, "question 5");
  assert.equal(last.input.context, "home");
  assert.equal(last.input.listId, "L-voice");
  assert.equal(last.input.bucketId, "B-voice");
  assert.equal(last.input.history.length, 6, "history is the last 6 turns");
  assert.deepEqual(last.input.history.map((t) => t.content), ["question 2", "Answer 2", "question 3", "Answer 3", "question 4", "Answer 4"]);
  assert.equal(inputs[0].input.history.length, 0);
  const relayed = text.filter((m) => m.type === "coey_event");
  assert.equal(relayed.length, 20, "4 events for each of 5 turns are relayed");
  assert.deepEqual(relayed.slice(0, 4).map((m) => m.event.type), ["accepted", "status", "answer", "completed"]);
});
