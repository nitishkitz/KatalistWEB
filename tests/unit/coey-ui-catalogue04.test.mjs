// Catalogue 04 · web UI rows for the Coey panel: scope chips, the legacy
// answer view, notices, Shape a thought errors, attachment changes, the
// action card and the Ask row Snooze. Every request goes to a fake
// authedFetch, global fetch is refused and the things RPC module is a stub,
// so nothing leaves the process.
import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, mock, after } from "node:test";
import { createElement as h, act } from "react";
import { render, renderHook, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const realFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("network disabled in tests"); };
after(() => { globalThis.fetch = realFetch; });

const enc = new TextEncoder();
let requests = [];
let respond = null;
function sse(signal) {
  let controller;
  const body = new ReadableStream({ start: (c) => (controller = c) });
  const entry = { seq: 0, turnId: `turn-${requests.length + 1}` };
  entry.send = (event) => controller.enqueue(enc.encode(`event: ${event.type}\ndata: ${JSON.stringify({ turnId: entry.turnId, seq: ++entry.seq, ...event })}\n\n`));
  entry.close = () => controller.close();
  signal?.addEventListener("abort", () => { try { controller.error(signal.reason); } catch { /* closed */ } });
  entry.response = new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
  return entry;
}
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const answerOf = (text, extra = {}) => ({ intent: "scope_summary", answer_markdown: text, citations: [], actions: [], freshness: { timezone: "UTC", is_partial: false }, ...extra });
const EMPTY_FACTS = { scope: null, things: [], nudge_recommendations: [] };

const toasts = [];
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ user: { id: "viewer" } }), getStoredDemoSession: () => null } });
mock.module("@/features/lists/use-lists", { namedExports: { useLists: () => ({ lists: [] }) } });
mock.module("@/features/people/directory", { namedExports: { useAvatarUrl: () => null, matchAvatarByName: () => null } });
mock.module("@/integrations/supabase/proxy", { namedExports: { toProxiedUrl: (url) => url, withSupabaseProxy: (f) => f, patchStorageUrls: () => {}, supabaseProxyBase: () => null } });
mock.module("sonner", { namedExports: { toast: { success: (m) => toasts.push(["success", m]), warning: (m) => toasts.push(["warning", m]), error: (m) => toasts.push(["error", m]), info: (m) => toasts.push(["info", m]) } } });
mock.module("@/features/court/assistant/AssistantAnswerGroups", {
  defaultExport: ({ groups }) => h("div", { "data-testid": "legacy-groups" }, ...groups.map((g) => h("h3", { key: g.key }, `Group: ${g.title}`))),
});
mock.module("@/lib/authed-fetch", {
  namedExports: {
    authedFetch: async (url, init) => {
      const entry = { url, body: init?.body ? JSON.parse(init.body) : null, signal: init?.signal };
      requests.push(entry);
      const out = respond?.(entry) ?? sse(init?.signal);
      entry.stream = out.send ? out : undefined;
      return out.response ?? out;
    },
  },
});
// The things RPC module, stubbed by name so every importer links; only snooze is observed.
const rpcSource = readFileSync(new URL("../../src/features/things/rpc.ts", import.meta.url), "utf8");
const rpcNames = [...rpcSource.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map((m) => m[1]);
const snoozeCalls = [];
const rpcStubs = Object.fromEntries(rpcNames.map((name) => [name, async () => { throw new Error(`${name} is not available in this test`); }]));
rpcStubs.isUuid = () => true;
rpcStubs.rpcSnoozeThing = async (thingId, until) => { snoozeCalls.push({ thingId, until }); return {}; };
mock.module("@/features/things/rpc", { namedExports: rpcStubs });

const { MagicBoxAssistant } = await import("@/features/court/MagicBoxAssistant");
const { AssistantActionCard } = await import("@/features/court/AssistantActionCard");
const { useAssistantRowActions } = await import("@/features/court/assistant/use-assistant-row-actions");

function setup(props = {}, reply = null) {
  requests = [];
  respond = reply;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const base = { question: "whats up today", requestKey: 1, context: "work", onOpenThing() {}, onAsk() {}, onClose() {}, ...props };
  const ui = render(h(QueryClientProvider, { client: qc }, h(MagicBoxAssistant, base)));
  const rerender = (next) => ui.rerender(h(QueryClientProvider, { client: qc }, h(MagicBoxAssistant, { ...base, ...next })));
  return { ui, qc, rerender, done: () => { cleanup(); qc.clear(); } };
}
const streamOf = (i) => requests.filter((r) => r.url === "/api/assistant/stream")[i];
async function answer(i, ans, facts = EMPTY_FACTS) {
  await waitFor(() => assert.ok(streamOf(i)?.stream, `stream ${i} was not opened`));
  const s = streamOf(i).stream;
  await act(async () => { s.send({ type: "accepted" }); s.send({ type: "answer", answer: ans, facts }); s.send({ type: "completed" }); s.close(); });
}

// ------------------------------------------------------------ COEY-038 ---

test("COEY-038: tapping a scope chip re-asks with scopeChoice; the place stays pinned for follow-ups until the context changes", async () => {
  const { ui, rerender, done } = setup({ question: "what is due in payments" });
  try {
    await answer(0, answerOf("Which place did you mean?", {
      intent: "scope_selection_required",
      scope_candidates: [{ type: "list", id: "L-pay", label: "Payments", detail: "3 open" }, { type: "bucket", id: "B-pay", label: "Payments", detail: "Private" }],
    }));
    fireEvent.click(await ui.findByRole("button", { name: /Payments · List/ }));
    await waitFor(() => assert.equal(requests.filter((r) => r.url === "/api/assistant/stream").length, 2));
    assert.deepEqual(streamOf(1).body.scopeChoice, { type: "list", id: "L-pay" });
    await answer(1, answerOf("Payments has 3 open Things."), { scope: { type: "list", id: "L-pay", label: "Payments" }, things: [], nudge_recommendations: [] });
    await ui.findByText(/Payments has 3 open Things\./);

    rerender({ question: "only overdue", requestKey: 2 });
    await waitFor(() => assert.equal(requests.filter((r) => r.url === "/api/assistant/stream").length, 3));
    assert.equal(streamOf(2).body.listId, "L-pay", "the chosen List is not pinned for the follow-up");
    assert.equal(streamOf(2).body.scopeChoice, undefined, "a follow-up does not resend the chip choice");
    await answer(2, answerOf("Nothing is past its date in Payments."), { scope: { type: "list", id: "L-pay", label: "Payments" }, things: [], nudge_recommendations: [] });

    rerender({ question: "only overdue", requestKey: 2, context: "home" });
    await waitFor(() => assert.equal(requests.filter((r) => r.url === "/api/assistant/stream").length, 4));
    assert.equal(streamOf(3).body.listId, undefined, "the pinned List survived a Work to Home switch");
    assert.equal(streamOf(3).body.context, "home");
  } finally { done(); }
});

// ------------------------------------------------------------ COEY-088 ---

test("COEY-088: an answer without presentation renders the markdown and the legacy groups", async () => {
  const { ui, done } = setup();
  try {
    await answer(0, answerOf("Two Things need you today.", { intent: "attention_items", groups: [{ key: "waiting", title: "Waiting for Catch", thing_ids: ["t1", "t2"], total: 2 }] }));
    await ui.findByText(/Two Things need you today\./);
    await ui.findByText("Group: Waiting for Catch");
  } finally { done(); }
});

// ------------------------------------------------------------ RES-016 ----

test("RES-016: a degraded answer's notice is shown inside a collapsed Details element, not as an error", async () => {
  const { ui, done } = setup();
  try {
    await answer(0, answerOf("Here is what I could read.", { notice: "The language model was unavailable, so this answer was prepared from your data only." }));
    await ui.findByText(/Here is what I could read\./);
    const details = [...ui.container.querySelectorAll("details")].find((d) => d.querySelector("summary")?.textContent === "Details");
    assert.ok(details, "no Details disclosure");
    assert.equal(details.open, false, "the notice is open by default");
    assert.match(details.textContent, /language model was unavailable/);
    assert.equal(ui.queryByRole("alert")?.textContent ?? null, null, "the notice is shown as an error");
  } finally { done(); }
});

// ------------------------------------------------------------ THOUGHT-006 -

test("THOUGHT-006: a failed prepare-thought shows the error with 'Write the thought myself', which opens an empty review seeded with the question", async () => {
  const question = "plan the vendor review";
  const { ui, done } = setup({ question }, (req) => (req.url === "/api/coey/prepare-thought" ? json(502, { message: "The draft could not be prepared." }) : null));
  try {
    await answer(0, answerOf("Here is the context."));
    fireEvent.click(await ui.findByRole("button", { name: "Shape a thought →" }));
    const alert = await ui.findByText(/The draft could not be prepared\./);
    assert.ok(alert.closest("[role=alert]"), "the error is not announced");
    fireEvent.click(await ui.findByRole("button", { name: "Write the thought myself" }));
    await waitFor(() => assert.ok([...ui.container.querySelectorAll("input, textarea")].some((el) => el.value === question), "the review is not seeded with the question"));
    const fields = [...ui.container.querySelectorAll("input, textarea")].filter((el) => el.value && el.value !== question);
    assert.deepEqual(fields.map((el) => el.value), [], "the review is not empty apart from the question");
  } finally { done(); }
});

// ------------------------------------------------------------ THOUGHT-030 -

const SRC_A = { id: "f1", name: "notes.txt", kind: "text", text: "alpha", partial: false };
const SRC_B = { id: "f2", name: "plan.txt", kind: "text", text: "beta", partial: false };
const FILES = [{ id: "f1", name: "notes.txt" }, { id: "f2", name: "plan.txt" }];

test("THOUGHT-030: changing attached sources while a turn runs cancels it and shows the attachments notice", async () => {
  const { ui, rerender, done } = setup({ sources: [SRC_A], files: FILES });
  try {
    await waitFor(() => assert.ok(streamOf(0)?.stream));
    await act(async () => { streamOf(0).stream.send({ type: "accepted" }); });
    rerender({ sources: [SRC_A, SRC_B], files: FILES });
    await ui.findByText("Attachments changed. Send a follow-up or refresh to use the current sources.");
    assert.equal(streamOf(0).signal.aborted, true, "the running turn was not cancelled");
  } finally { done(); }
});

test("THOUGHT-030: changing attached sources while an answer is shown shows the attachments notice", async () => {
  const { ui, rerender, done } = setup({ sources: [SRC_A], files: FILES });
  try {
    await answer(0, answerOf("The notes say alpha."));
    await ui.findByText(/The notes say alpha\./);
    rerender({ sources: [], files: FILES });
    await ui.findByText("Attachments changed. Send a follow-up or refresh to use the current sources.");
    assert.equal(requests.filter((r) => r.url === "/api/assistant/stream").length, 1, "the changed sources started a new turn on their own");
  } finally { done(); }
});

// ------------------------------------------------------------ ACT-032 / 035

const ACTION = { id: "a1", type: "set_status", label: "Start 2 Things", requires_confirmation: true, target_ids: ["t1", "t2"], params: { status: "under_progress" } };
function card(reply, action = ACTION) {
  requests = [];
  respond = reply;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const invalidated = [];
  const real = qc.invalidateQueries.bind(qc);
  qc.invalidateQueries = (filters) => { invalidated.push(filters?.queryKey?.[0]); return real(filters); };
  const ui = render(h(QueryClientProvider, { client: qc }, h(AssistantActionCard, { action, onOpenThing() {} })));
  return { ui, invalidated, done: () => { cleanup(); qc.clear(); } };
}
const PREVIEW = { action: { label: "Start 2 Things", reason: "", targetIds: ["t1", "t2"] }, targets: [{ id: "t1", title: "Deck", state: "ready" }, { id: "t2", title: "Budget", state: "already_applied" }], token: "tok" };

test("ACT-032: Prepare then Confirm shows each target with its state label", async () => {
  const { ui, done } = card((req) => req.url.endsWith("/preview") ? json(200, PREVIEW) : json(200, { results: [{ id: "t1", title: "Deck", state: "applied" }, { id: "t2", title: "Budget", state: "already_applied" }, { id: "t3", title: "Old", state: "rejected", message: "Only the person holding it can change it." }] }));
  try {
    fireEvent.click(ui.getByRole("button", { name: "Start 2 Things" }));
    await ui.findByText("You are about to: Start 2 Things.");
    assert.ok(ui.getByText("Ready"));
    assert.ok(ui.getByText("Already up to date"));
    fireEvent.click(ui.getByRole("button", { name: /Confirm/ }));
    const status = await ui.findByRole("status");
    assert.match(status.textContent, /Deck\s*Done/);
    assert.match(status.textContent, /Budget\s*Already up to date/);
    assert.match(status.textContent, /Old\s*Skipped · Only the person holding it can change it\./);
  } finally { done(); }
});

test("ACT-032: a preview error shows its message, or 'That action could not be prepared.' when there is none", async () => {
  let s = card(() => json(409, { message: "That Thing changed. Ask again." }));
  try {
    fireEvent.click(s.ui.getByRole("button", { name: "Start 2 Things" }));
    assert.match((await s.ui.findByRole("alert")).textContent, /That Thing changed\. Ask again\./);
  } finally { s.done(); }
  s = card(() => json(502, {}));
  try {
    fireEvent.click(s.ui.getByRole("button", { name: "Start 2 Things" }));
    assert.equal((await s.ui.findByRole("alert")).textContent, "That action could not be prepared.");
  } finally { s.done(); }
});

test("ACT-032: a confirm error shows 'That action could not be completed.'", async () => {
  const { ui, done } = card((req) => req.url.endsWith("/preview") ? json(200, PREVIEW) : json(500, {}));
  try {
    fireEvent.click(ui.getByRole("button", { name: "Start 2 Things" }));
    fireEvent.click(await ui.findByRole("button", { name: /Confirm/ }));
    assert.equal((await ui.findByRole("alert")).textContent, "That action could not be completed.");
  } finally { done(); }
});

test("ACT-035: a confirm that applied something invalidates the court, thing and notifications queries", async () => {
  const { ui, invalidated, done } = card((req) => req.url.endsWith("/preview") ? json(200, PREVIEW) : json(200, { results: [{ id: "t1", title: "Deck", state: "applied" }] }));
  try {
    fireEvent.click(ui.getByRole("button", { name: "Start 2 Things" }));
    fireEvent.click(await ui.findByRole("button", { name: /Confirm/ }));
    await ui.findByRole("status");
    await waitFor(() => assert.ok(invalidated.includes("court")));
    for (const key of ["court", "thing", "notifications"]) assert.ok(invalidated.includes(key), `${key} was not invalidated (got ${invalidated.join(", ")})`);
  } finally { done(); }
});

// ------------------------------------------------------------ RES-011 ----

test("RES-011: Ask row Snooze 1h, 6h and next day toast the right text; next day wakes at 09:00 in the viewer's zone", async () => {
  // TZ=Asia/Kolkata (set by the run command) is the viewer's zone here; the clock is injected.
  assert.equal(new Date("2026-12-07T17:00:00Z").getTimezoneOffset(), -330, "run this file with TZ=Asia/Kolkata");
  mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-07T17:00:00Z") }); // 22:30 IST
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const wrapper = ({ children }) => h(QueryClientProvider, { client: qc }, children);
  const { result } = renderHook(() => useAssistantRowActions(), { wrapper });
  const thing = { id: "t-snooze", title: "Deck", assignee: { name: "Ravi Kumar" }, acknowledgement: "caught", status: "not_started" };
  try {
    toasts.length = 0;
    snoozeCalls.length = 0;
    for (const option of ["1h", "6h", "next_day"]) await act(async () => { await result.current.run(thing, "snooze", option); });
    assert.deepEqual(toasts.filter(([kind]) => kind === "success").map(([, m]) => m), ["Snoozed for 1 hour.", "Snoozed for 6 hours.", "Snoozed until tomorrow, 9 AM."]);
    assert.deepEqual(snoozeCalls.map((c) => c.until.toISOString()), ["2026-12-07T18:00:00.000Z", "2026-12-07T23:00:00.000Z", "2026-12-08T03:30:00.000Z"]);
    assert.deepEqual(result.current.errors, {});
  } finally {
    mock.timers.reset();
    cleanup();
    qc.clear();
  }
});
