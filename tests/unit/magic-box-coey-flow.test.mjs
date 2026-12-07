import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock } from "node:test";
import { createElement as h, act, useEffect } from "react";

let assistantMounts = 0;
const interpretCalls = [];
import { render, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InteractionBlockerProvider } from "@/components/katalist/InteractionBlockerProvider";

// Live composer path end to end in the DOM: interpretation (mocked Sarvam
// endpoint) → plan → clarification → explicit Toss → atomic create RPC.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const calendar = { timezone: "Asia/Kolkata", workDays: [1, 2, 3, 4, 5, 6], workStart: 540, workEnd: 1110, offSaturdays: [], holidays: [], festivals: [], leave: [], homeStart: 420, homeEnd: 1320 };
const candidates = [
  { profileId: "ravi", actorId: "a-ravi", name: "Ravi Kumar", connected: true },
  { profileId: "ravi2", actorId: "a-ravi2", name: "Ravi Teja", connected: true },
  { profileId: "priya", actorId: "a-priya", name: "Priya Shah", connected: true },
];
// Magic Box and the conversation session read the signed-in user; the real hook subscribes to Supabase auth, which these tests do not exercise.
mock.module("@/hooks/useSession", {
  namedExports: {
    useSession: () => ({ session: null, user: { id: "viewer" }, loading: false }),
    getStoredDemoSession: () => null,
    signInAsDemo() {},
    signOutAll: async () => {},
    DEMO_PERSONAS: [],
  },
});
mock.module("@/features/context/use-app-context", { namedExports: { useAppContext: () => ({ context: "work", setContext: async () => {} }) } });
let testLists = [];
mock.module("@/features/lists/use-lists", { namedExports: { useLists: () => ({ lists: testLists }) } });
mock.module("@/features/buckets/use-buckets", { namedExports: { useBuckets: () => ({ buckets: [] }) } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewMode: () => false, isPreviewSession: () => false } });
mock.module("@/features/court/coey/use-coey-context", {
  namedExports: {
    useCoeyContext: () => ({ ready: true, error: null, viewer: { profileId: "me", actorId: "a-me", name: "Deva Rao" }, candidates, calendar, holderCals: {}, dismissedCounts: {} }),
    recordDismissal: async () => {},
    calendarFromRow: () => null, // schedules.ts (read by the Court the composer now mounts) imports it; decision T-16
  },
});
const rpcCalls = [];
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      rpc: async (fn, args) => {
        rpcCalls.push({ fn, args });
        if (fn === "coey_create_things") return { data: { things: args.p_items.map((_, index) => ({ index, thing_id: `t-${rpcCalls.length}-${index}`, group_id: null })) }, error: null };
        return { data: null, error: null };
      },
      auth: { getSession: async () => ({ data: { session: null } }) },
    },
  },
});
mock.module("@/features/things/rpc", { namedExports: { rpcCreateThing: async () => ({ id: "x" }), rpcAddToBucket: async () => {}, isUuid: () => true } });
mock.module("@/features/thing-references/rpc", { namedExports: { rpcAddThingReferences: async () => {} } });
mock.module("@/features/court/MagicBoxAssistant", {
  namedExports: {
    MagicBoxAssistant: function MockAssistant({ question, onClose, listId }) {
      useEffect(() => { assistantMounts++; }, []);
      return h("section", { "aria-label": "Magic Box assistant", "data-list": listId ?? "" }, question, h("button", { onClick: onClose }, "Close assistant answer"));
    },
  },
});

const thing = (over) => ({ kind: "task", action: "", participants: [], assign_shape: "none", action_time: null, event_time: null, recurrence: null, pace: null, pace_phrase: null, activity_type: null, mode: "work", waits_on: null, tone_harsh: false, addresses_group: false, question: null, confidence: 0.9, ...over });
const READINGS = {
  "Call Ravi about GST": [thing({ action: "Call Ravi about GST", participants: [{ mention: "Ravi", role: "mentioned" }] })],
  "Ravi send the price list": [thing({ action: "send the price list", participants: [{ mention: "Ravi", role: "doer" }], assign_shape: "single" })],
  "Whos on stale other than me": [thing({ kind: "question", question: { about_person: null, exclude_self: true, state: "stale", window: "any" } })],
  "Rohit get documnts": [thing({ action: "get documnts", participants: [] })],
  "and Priya?": [thing({ kind: "question", question: { about_person: "Priya", exclude_self: false, state: "any", window: "any" } })],
  "Renew the trade licence": [thing({ action: "Renew the trade licence" })],
  "tomorrow": [thing({ action: "", action_time: { phrase: "tomorrow", day: "tomorrow", time: null, boundary: null, offset_days: null, said_weekday: null } })],
  "visit doicter": [thing({ action: "visit doctor" })],
};
let failNext = false;
let failuresRemaining = 0;
mock.module("@/lib/authed-fetch", {
  namedExports: {
    authedFetch: async (url, init) => {
      const body = JSON.parse(init.body);
      if (String(url).includes("/api/coey/interpret")) interpretCalls.push(body.text);
      if (failuresRemaining > 0) { failuresRemaining--; throw new TypeError("Temporary network failure"); }
      if (failNext) return new Response(JSON.stringify({ ok: false, schema_version: body.schema_version, request_id: body.request_id, draft_revision: body.draft_revision, reason: "timeout", latency_ms: 1200 }), { status: 200 });
      const things = READINGS[body.text];
      return new Response(JSON.stringify({ ok: true, schema_version: body.schema_version, request_id: body.request_id, draft_revision: body.draft_revision, latency_ms: 300, interpretation: { forwarded: false, gibberish: false, things } }), { status: 200 });
    },
  },
});

const { MagicBox } = await import("@/features/court/MagicBox");
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 520)); });
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
function mount() {
  const qc = newClient();
  const ui = render(h(QueryClientProvider, { client: qc }, h(InteractionBlockerProvider, null, h(MagicBox, {}))));
  return { ui, qc };
}
const type = (ui, value) => act(async () => fireEvent.change(ui.getByLabelText("Magic Box"), { target: { value } }));
const created = () => rpcCalls.filter((c) => c.fn === "coey_create_things");

test("a mentioned name stays with me: Call Ravi about GST is my own Thing in Next, and Ravi receives nothing", async () => {
  const { ui, qc } = mount();
  rpcCalls.length = 0;
  try {
    await type(ui, "Call Ravi about GST");
    await settle();
    assert.ok(ui.getByLabelText("What Coey understood").textContent.includes("You"));
    assert.ok(ui.getByRole("button", { name: /Lane next/i }));
    assert.equal(ui.queryByLabelText("Magic Box clarification"), null, "no blocking question");
    await act(async () => fireEvent.click(ui.getByRole("button", { name: "Toss Thing" })));
    await settle();
    const [call] = created();
    assert.equal(call.args.p_items.length, 1);
    assert.equal(call.args.p_items[0].holder_profile_id, undefined);
    assert.equal(call.args.p_items[0].title, "Call Ravi about GST");
    assert.equal(call.args.p_items[0].text_raw, "Call Ravi about GST");
    assert.match(call.args.p_items[0].rule_id, /^C5\+L8$/);
  } finally { cleanup(); qc.clear(); }
});

test("two Ravis: Coey asks with both names, Toss creates nothing until one is chosen, then it goes to that Ravi", async () => {
  const { ui, qc } = mount();
  rpcCalls.length = 0;
  try {
    await type(ui, "Ravi send the price list");
    await settle();
    const question = ui.getByLabelText("Magic Box clarification");
    assert.ok(question.textContent.includes("Which Ravi do you mean?"));
    assert.ok(question.textContent.includes("Ravi Kumar") && question.textContent.includes("Ravi Teja"));
    await act(async () => fireEvent.click(ui.getByRole("button", { name: "Toss Thing" })));
    await settle();
    assert.equal(created().length, 0, "send never guesses a recipient");
    await act(async () => fireEvent.click(ui.getByLabelText(/Ravi Teja/)));
    await act(async () => fireEvent.click(ui.getByRole("button", { name: "Continue" })));
    assert.equal(ui.queryByLabelText("Magic Box clarification"), null);
    await act(async () => fireEvent.click(ui.getByRole("button", { name: "Toss Thing" })));
    await settle();
    assert.equal(created().length, 1);
    assert.equal(created()[0].args.p_items[0].holder_profile_id, "ravi2");
  } finally { cleanup(); qc.clear(); }
});

test("a question typed in Toss mode opens Ask and creates nothing", async () => {
  const { ui, qc } = mount();
  rpcCalls.length = 0;
  try {
    await type(ui, "Whos on stale other than me");
    await settle();
    assert.ok(ui.getByLabelText("What Coey understood").textContent.includes("nothing is created"));
    await act(async () => fireEvent.keyDown(ui.getByLabelText("Magic Box"), { key: "Enter" }));
    await settle();
    assert.ok(ui.getByRole("region", { name: "Magic Box assistant" }).textContent.includes("Whos on stale other than me"));
    assert.equal(created().length, 0);
  } finally { cleanup(); qc.clear(); }
});

test("the typed text is never rewritten in the box; the microphone is not shown", async () => {
  const { ui, qc } = mount();
  rpcCalls.length = 0;
  try {
    await type(ui, "Rohit get documnts");
    fireEvent.blur(ui.getByLabelText("Magic Box"));
    assert.equal(ui.getByLabelText("Magic Box").value, "Rohit get documnts");
    await settle();
    assert.equal(ui.queryByRole("button", { name: /voice|microphone|mic/i }), null);
    await act(async () => fireEvent.click(ui.getByRole("button", { name: "Toss Thing" })));
    await settle();
    assert.equal(created()[0].args.p_items[0].text_raw, "Rohit get documnts");
    // A mentioned name stays with me (see the Ravi test above), so the title keeps it; the typed text is never rewritten.
    assert.equal(created()[0].args.p_items[0].title, "Rohit get documnts");
  } finally { cleanup(); qc.clear(); }
});

test("when Coey can't read the line, the draft stays; Keep it to myself saves a private Inbox capture", async () => {
  const { ui, qc } = mount();
  rpcCalls.length = 0;
  failNext = true;
  try {
    await type(ui, "Call Ravi about GST");
    // The bounded recovery attempt finishes before the fallback is shown.
    await act(async () => { await new Promise((r) => setTimeout(r, 800)); });
    assert.ok(ui.getByRole("status").textContent.includes("Your text is safe"));
    await act(async () => fireEvent.click(ui.getByRole("button", { name: "Toss Thing" })));
    await settle();
    assert.equal(created().length, 0, "no silent fallback creates a Thing");
    assert.equal(ui.getByLabelText("Magic Box").value, "Call Ravi about GST");
    await act(async () => fireEvent.click(ui.getByRole("button", { name: "Keep it to myself" })));
    await settle();
    const item = created()[0].args.p_items[0];
    assert.equal(item.inbox_reason, "unresolved_capture");
    assert.equal(item.holder_profile_id, undefined);
  } finally { failNext = false; cleanup(); qc.clear(); }
});

test("no Toss/Ask switch: a question asks, a follow-up continues, a task tosses and closes the answer", async () => {
  const { ui, qc } = mount();
  rpcCalls.length = 0;
  try {
    assert.equal(ui.queryByRole("group", { name: "Magic Box mode" }), null, "the switch is gone");
    await type(ui, "Whos on stale other than me");
    await settle();
    assert.ok(ui.getByRole("button", { name: "Ask Coey" }), "the send button says Ask for a question");
    await act(async () => fireEvent.keyDown(ui.getByLabelText("Magic Box"), { key: "Enter" }));
    await settle();
    assert.ok(ui.getByRole("region", { name: "Magic Box assistant" }).textContent.includes("Whos on stale other than me"));
    assert.equal(ui.getByLabelText("Magic Box").value, "", "the box is ready for the next line");
    await type(ui, "and Priya?");
    await settle();
    await act(async () => fireEvent.keyDown(ui.getByLabelText("Magic Box"), { key: "Enter" }));
    await settle();
    assert.ok(ui.getByRole("region", { name: "Magic Box assistant" }).textContent.includes("and Priya?"), "follow-up continues in the same answer");
    // While an answer is open the conversation owns the box, so even a task reads as a follow-up.
    await type(ui, "Renew the trade licence");
    await settle();
    assert.ok(ui.getByRole("button", { name: "Send follow-up" }), "with an answer open the send button stays a follow-up");
    assert.equal(created().length, 0, "nothing is tossed while the conversation is open");
    // Closing the answer hands the box back to Toss.
    await act(async () => fireEvent.click(ui.getByRole("button", { name: "Close assistant answer" })));
    await settle();
    await type(ui, "Renew the trade licence");
    await settle();
    assert.ok(ui.getByRole("button", { name: "Toss Thing" }));
    await act(async () => fireEvent.click(ui.getByRole("button", { name: "Toss Thing" })));
    await settle();
    assert.equal(created().length, 1);
    assert.equal(ui.queryByRole("region", { name: "Magic Box assistant" }), null, "tossing a Thing closes the answer");
  } finally { cleanup(); qc.clear(); }
});

test("production regression: “tomorrow” alone asks what should happen before tossing; Toss anyway still works", async () => {
  const { ui, qc } = mount();
  rpcCalls.length = 0;
  try {
    await type(ui, "tomorrow");
    await settle();
    assert.ok(ui.getByLabelText("Magic Box clarification").textContent.includes("What should happen tomorrow?"));
    await act(async () => fireEvent.click(ui.getByRole("button", { name: "Toss Thing" })));
    await settle();
    assert.equal(created().length, 0, "nothing is tossed without a decision");
    await act(async () => fireEvent.click(ui.getByLabelText(/Toss anyway/)));
    await act(async () => fireEvent.click(ui.getByRole("button", { name: "Continue" })));
    await act(async () => fireEvent.click(ui.getByRole("button", { name: "Toss Thing" })));
    await settle();
    assert.equal(created().length, 1, "Keep it is always available (§5.4)");
  } finally { cleanup(); qc.clear(); }
});

test("production regression: an obvious misspelling is fixed in the title; what was typed is kept as typed", async () => {
  const { ui, qc } = mount();
  rpcCalls.length = 0;
  try {
    await type(ui, "visit doicter");
    await settle();
    await act(async () => fireEvent.click(ui.getByRole("button", { name: "Toss Thing" })));
    await settle();
    assert.equal(created()[0].args.p_items[0].title, "Visit doctor");
    assert.equal(created()[0].args.p_items[0].text_raw, "visit doicter");
  } finally { cleanup(); qc.clear(); }
});


test("one Toss recovers from a transient interpretation failure and creates exactly one Thing", async () => {
  const { ui, qc } = mount();
  rpcCalls.length = 0;
  failuresRemaining = 1;
  try {
    await type(ui, "Call Ravi about GST");
    await act(async () => fireEvent.click(ui.getByRole("button", { name: "Toss Thing" })));
    await settle();
    assert.equal(failuresRemaining, 0);
    assert.equal(created().length, 1);
    assert.equal(created()[0].args.p_items[0].text_raw, "Call Ravi about GST");
    assert.equal(ui.getByLabelText("Magic Box").value, "");
    assert.equal(ui.queryByRole("button", { name: "Try again" }), null);
  } finally { failuresRemaining = 0; cleanup(); qc.clear(); }
});

test("during a Coey discussion the box is a follow-up: no interpretation, no Toss chips, and a #tag never remounts the answer (review 7 Dec, findings 7-8)", async () => {
  testLists = [{ id: "list-marketing", name: "Marketing" }];
  const { ui, qc } = mount();
  rpcCalls.length = 0;
  try {
    await type(ui, "Whos on stale other than me");
    await settle();
    await act(async () => fireEvent.keyDown(ui.getByLabelText("Magic Box"), { key: "Enter" }));
    await settle();
    assert.ok(ui.getByRole("region", { name: "Magic Box assistant" }));
    const mounts = assistantMounts;
    interpretCalls.length = 0;
    await type(ui, "and the #mar");
    await settle();
    assert.deepEqual(interpretCalls, [], "follow-up keystrokes do not call /api/coey/interpret");
    assert.equal(ui.queryByRole("button", { name: /Keep it to myself/i }), null, "no private-capture chip over the conversation");
    assert.equal(assistantMounts, mounts, "typing a #tag does not remount (cancel and re-ask) the discussion");
    assert.equal(ui.getByRole("region", { name: "Magic Box assistant" }).dataset.list, "", "the discussion keeps the scope it started in");
    assert.ok(ui.getByRole("button", { name: "Start a new discussion in #mar" }), "a scope change is offered, not applied");
    assert.equal(created().length, 0);
  } finally { testLists = []; cleanup(); qc.clear(); }
});
