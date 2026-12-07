import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement as h, act, useEffect } from "react";
import { render, renderHook, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InteractionBlockerProvider } from "@/components/katalist/InteractionBlockerProvider";

/**
 * Catalogue 02, TOSS-016 (web): every interpretation failure -- timeout,
 * network, rate limited, a 409 conflict, a 400 (too long or unavailable)
 * and invalid output -- ends in a failed interpretation, transient ones are
 * retried exactly once, and the Magic Box tells the person
 * "Coey couldn’t read this right now." while keeping the text.
 *
 * The real useCoeyInterpretation and the real MagicBox run; only
 * /api/coey/interpret (authedFetch) and the data hooks are mocked. The
 * mock set below is the one tests/unit/magic-box-coey-flow.test.mjs uses.
 */

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let assistantMounts = 0;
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

// One scripted reply per attempt; the last entry repeats.
let script = [];
let attempts = 0;
function reply(body, kind) {
  const meta = { schema_version: body.schema_version, request_id: body.request_id, draft_revision: body.draft_revision, latency_ms: 10 };
  if (kind === "network") throw new TypeError("Failed to fetch");
  if (kind === "ok") return new Response(JSON.stringify({ ok: true, ...meta, interpretation: { forwarded: false, gibberish: false, things: [] } }), { status: 200 });
  if (typeof kind === "number") return new Response(JSON.stringify({ error: "nope" }), { status: kind });
  if (kind === "invalid_output") return new Response(JSON.stringify({ ok: true, ...meta, request_id: "someone-else", interpretation: { things: [] } }), { status: 200 });
  return new Response(JSON.stringify({ ok: false, ...meta, reason: kind }), { status: 200 });
}
mock.module("@/lib/authed-fetch", {
  namedExports: {
    authedFetch: async (url, init) => {
      const body = JSON.parse(init.body);
      if (!String(url).includes("/api/coey/interpret")) return new Response("{}", { status: 404 });
      const kind = script[Math.min(attempts, script.length - 1)];
      attempts += 1;
      return reply(body, kind);
    },
  },
});

const { useCoeyInterpretation } = await import("@/features/court/coey/use-coey-interpretation");
const { MagicBox } = await import("@/features/court/MagicBox");

const wait = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

beforeEach(() => {
  script = [];
  attempts = 0;
});
afterEach(() => cleanup());

async function interpret(kinds) {
  script = kinds;
  const { result, unmount } = renderHook(() => useCoeyInterpretation("Call the bank tomorrow", "work", true));
  await wait(1_200);
  const state = result.current.state;
  unmount();
  return state;
}

const CASES = [
  // [label, scripted replies, expected reason, expected attempts]
  ["a provider timeout", ["timeout"], "timeout", 2],
  ["a network failure", ["network"], "network", 2],
  ["an unavailable provider", ["unavailable"], "unavailable", 2],
  ["a 503 from the route", [503], "unavailable", 2],
  ["rate limiting (429)", [429], "rate_limited", 1],
  ["an outdated request (409)", [409], "unavailable", 1],
  ["a refused request (400, too long or unavailable)", [400], "unavailable", 1],
  ["a provider too-long answer", ["too_long"], "too_long", 1],
  ["invalid output", ["invalid_output"], "invalid_output", 1],
];

for (const [label, kinds, reason, expectedAttempts] of CASES) {
  test(`TOSS-016: ${label} ends as a failed interpretation (${reason}) after ${expectedAttempts} attempt(s)`, async () => {
    const state = await interpret(kinds);
    assert.equal(state.status, "failed");
    assert.equal(state.reason, reason);
    assert.equal(attempts, expectedAttempts, expectedAttempts === 2 ? "transient failures retry exactly once" : "no retry");
  });
}

test("TOSS-016: a transient failure followed by success recovers on the single retry", async () => {
  const state = await interpret(["network", "ok"]);
  assert.equal(state.status, "ready");
  assert.equal(attempts, 2);
});

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });

for (const kind of [429, 409, 400, "invalid_output", "timeout"]) {
  test(`TOSS-016: after ${kind} the Magic Box says "Coey couldn’t read this right now." and keeps the text`, async () => {
    script = [kind];
    const qc = newClient();
    const ui = render(h(QueryClientProvider, { client: qc }, h(InteractionBlockerProvider, null, h(MagicBox, {}))));
    try {
      await act(async () => fireEvent.change(ui.getByLabelText("Magic Box"), { target: { value: "Call the bank tomorrow" } }));
      await wait(1_200);
      const status = ui.getByRole("status");
      assert.match(status.textContent, /Coey couldn’t read this right now\. Your text is safe\./);
      assert.equal(ui.getByLabelText("Magic Box").value, "Call the bank tomorrow");
    } finally {
      cleanup();
      qc.clear();
    }
  });
}
