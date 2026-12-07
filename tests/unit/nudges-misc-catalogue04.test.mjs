// Catalogue 04 · web nudge rows: the /nudges page (NUDGE-014), the real
// useNudges hook (NUDGE-019), rpcNudgeThing (NUDGE-025, NUDGE-037), the Ask
// nudge planner in MagicBoxAssistant (NUDGE-035, NUDGE-036), legacy
// auto_nudge rows (ESC-026) and the web time zone fallback (QUIET-011).
// Supabase, authedFetch and toasts are fakes; nothing leaves the process.
import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test, mock, after } from "node:test";
import { createElement as h, useEffect, act } from "react";
import { render, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ME = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const RAVI = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const T1 = "11111111-1111-4111-8111-111111111111";
const T2 = "22222222-2222-4222-8222-222222222222";

// ------------------------------------------------------------ fakes -------
let previewMode = false;
let courtState;
let nudgeable = { data: [], error: null };
let history = { data: [], error: null };
// The nudge_thing_v2 answer for a tap that was sent now (decision T-8).
const SENT_ANSWER = { status: "sent", nudge_id: "nudge-1", holder_first_name: "Ravi" };
let nudgeRpc = () => Promise.resolve({ data: SENT_ANSWER, error: null });
const rpcCalls = [];
const toasts = [];
let fetches = [];
let respond = null;

function chain(result) {
  const q = new Proxy(function () {}, {
    get: (_, key) => (key === "then" ? (ok, bad) => Promise.resolve(result()).then(ok, bad) : () => q),
    apply: () => q,
  });
  return q;
}
const supabase = {
  rpc: (name, args) => {
    rpcCalls.push([name, args]);
    const p = name === "list_nudgeable_things" ? Promise.resolve(nudgeable) : name === "nudge_thing_v2" ? nudgeRpc(args) : Promise.resolve({ data: null, error: null });
    return Object.assign(p, { abortSignal: () => p });
  },
  from: (table) => chain(() => (table === "nudges" ? history : { data: [], error: null })),
  channel: () => { const c = { on: () => c, subscribe: () => c, unsubscribe: () => {} }; return c; },
  removeChannel: () => {},
  auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
};

const realRouter = await import("@tanstack/react-router");
mock.module("@tanstack/react-router", { namedExports: { ...realRouter, createFileRoute: () => (config) => config, useNavigate: () => () => {} } });
mock.module("@/integrations/supabase/client", { namedExports: { supabase } });
mock.module("@/integrations/supabase/rpcs", { namedExports: { callUngeneratedRpc: supabase.rpc } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewMode: () => previewMode, isPreviewSession: () => previewMode, demoEnabled: false } });
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ session: { user: { id: "viewer" } }, user: { id: "viewer" } }), getStoredDemoSession: () => null, DEMO_PERSONAS: [] } });
mock.module("@/features/court/use-court", { namedExports: { useCourt: () => courtState } });
mock.module("@/features/lists/use-lists", { namedExports: { useLists: () => ({ lists: [] }) } });
mock.module("@/features/context/use-app-context", { namedExports: { useAppContext: () => ({ context: "work" }) } });
mock.module("@/features/things/use-local-version", { namedExports: { useLocalVersion: () => 0 } });
mock.module("@/features/things/use-thing", { namedExports: { useThing: () => ({ thing: null }) } });
mock.module("@/features/court/CourtDetailModal", { namedExports: { CourtDetailModal: () => null } });
mock.module("@/components/layout/AppShell", { namedExports: { AppShell: ({ children }) => children } });
mock.module("@/features/people/directory", { namedExports: { useAvatarUrl: () => null, matchAvatarByName: () => null } });
mock.module("@/integrations/supabase/proxy", { namedExports: { toProxiedUrl: (url) => url, withSupabaseProxy: (f) => f, patchStorageUrls: () => {}, supabaseProxyBase: () => null } });
mock.module("sonner", {
  namedExports: {
    toast: Object.assign((...a) => toasts.push(["plain", ...a]), {
      success: (...a) => toasts.push(["success", ...a]),
      error: (...a) => toasts.push(["error", ...a]),
      warning: (...a) => toasts.push(["warning", ...a]),
      info: (...a) => toasts.push(["info", ...a]),
      message: (...a) => toasts.push(["message", ...a]),
    }),
    Toaster: () => null,
  },
});
mock.module("@/lib/authed-fetch", {
  namedExports: {
    authedFetch: (url, init = {}) => {
      const entry = { url, body: init.body ? JSON.parse(init.body) : undefined, signal: init.signal };
      fetches.push(entry);
      const out = respond ? respond(entry) : json(200, {});
      if (out && out.send) { entry.stream = out; return Promise.resolve(out.response); }
      return out instanceof Promise ? out : Promise.resolve(out);
    },
  },
});

const enc = new TextEncoder();
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
function sse(signal) {
  let controller;
  const body = new ReadableStream({ start: (c) => (controller = c) });
  const entry = { seq: 0, turnId: "turn-1" };
  entry.send = (event) => controller.enqueue(enc.encode(`event: ${event.type}\ndata: ${JSON.stringify({ turnId: entry.turnId, seq: ++entry.seq, ...event })}\n\n`));
  entry.close = () => controller.close();
  signal?.addEventListener("abort", () => { try { controller.error(signal.reason); } catch { /* closed */ } });
  entry.response = new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
  return entry;
}

const { Route: nudgesRoute } = await import("../../src/routes/nudges.tsx");
const { useNudges } = await import("@/features/nudges/use-nudges");
const { rpcNudgeThing } = await import("@/features/things/rpc");
const { MagicBoxAssistant } = await import("@/features/court/MagicBoxAssistant");
const { advanceIdentityEpoch } = await import("@/features/realtime/identity-cache-policy");
const { domainErrorMessage } = await import("@/lib/domain-error");
const { notificationActions } = await import("@/features/notifications/notification-model");
const { resolveEffectiveTimezone } = await import("@/features/catchup/morning-brief-schedule");
const { safeTimezone } = await import("@/domain/coey/calendar");
const { getMergedThings, canNudge: localCanNudge, isRecentlyNudged } = await import("@/features/things/local-state");
const { currentDemoActorId } = await import("@/features/demo/identities");
const { getThingCapabilities } = await import("@/domain/capabilities");

function person(id, name) { return { id, name, initials: name[0], avatarUrl: null }; }
function thing(id, title, overrides = {}) {
  return {
    id, title, workStatus: "not_started", acknowledgement: "caught",
    assignee: person(RAVI, "Ravi"), owner: person(ME, "Me"), creator: person(ME, "Me"),
    listId: null, listName: null, dueAt: null, updatedAt: new Date().toISOString(), cancelledAt: null, ...overrides,
  };
}
function resetWorld(things = []) {
  previewMode = false;
  courtState = { isLoading: false, hasFetchedOnce: true, error: null, preview: false, theirs: things, all: things, myActorId: ME, refetch: () => {} };
  nudgeable = { data: things.map((t) => ({ thing_id: t.id, reason: "waiting_on_catch" })), error: null };
  history = { data: [], error: null };
  nudgeRpc = () => Promise.resolve({ data: SENT_ANSWER, error: null });
  rpcCalls.length = 0;
  toasts.length = 0;
  fetches = [];
  respond = null;
}
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

// ------------------------------------------------------- NUDGE-014 --------

async function mountNudgesPage() {
  const qc = newClient();
  const invalidated = [];
  const original = qc.invalidateQueries.bind(qc);
  qc.invalidateQueries = (filters, ...rest) => { invalidated.push(filters?.queryKey?.[0]); return original(filters, ...rest); };
  const ui = render(h(QueryClientProvider, { client: qc }, h(nudgesRoute.component)));
  await settle();
  return { ui, qc, invalidated, done: () => { cleanup(); qc.clear(); } };
}

test("NUDGE-014: while one nudge is in flight, other Nudge buttons do nothing; success toasts and invalidates nudges, nudge-history, thing, thing-activity and notifications", async () => {
  resetWorld([thing(T1, "Price list"), thing(T2, "GST file")]);
  let release;
  nudgeRpc = () => new Promise((r) => { release = () => r({ data: SENT_ANSWER, error: null }); });
  const { ui, invalidated, done } = await mountNudgesPage();
  try {
    const buttons = await ui.findAllByRole("button", { name: "Nudge" });
    assert.equal(buttons.length, 2, "both eligible rows offer Nudge");
    fireEvent.click(buttons[0]);
    await settle();
    assert.ok(ui.getByText("Nudging…"), "the first row shows its in-flight state");
    fireEvent.click(ui.getByRole("button", { name: "Nudge" }));
    await settle();
    assert.equal(rpcCalls.filter(([n]) => n === "nudge_thing_v2").length, 1, "a second nudge started while the first was in flight");
    await act(async () => { release(); });
    await settle();
    assert.deepEqual(toasts.filter(([k]) => k === "success").map(([, m]) => m), ["Nudged Ravi about “Price list”."]);
    for (const key of ["nudges", "nudge-history", "thing", "thing-activity", "notifications"]) assert.ok(invalidated.includes(key), `${key} was not invalidated`);
  } finally { done(); }
});

test("NUDGE-014: a refused nudge toasts the domainErrorMessage text (the cooldown reason) and frees the buttons", async () => {
  resetWorld([thing(T1, "Price list")]);
  const refusal = { message: "nudged recently; try again later", code: "P0001" };
  nudgeRpc = () => Promise.resolve({ data: null, error: refusal });
  const { ui, done } = await mountNudgesPage();
  try {
    fireEvent.click(await ui.findByRole("button", { name: "Nudge" }));
    await settle();
    assert.deepEqual(toasts.filter(([k]) => k === "error").map(([, m]) => m), [domainErrorMessage(refusal)]);
    assert.ok(ui.getByRole("button", { name: "Nudge" }), "the button is usable again after the failure");
  } finally { done(); }
});

// ------------------------------------------------------- NUDGE-019 --------

test("NUDGE-019 (web): a row leaves Recently Nudged once 120 minutes pass, on the visibilitychange tick, with no refetch", async () => {
  resetWorld([thing(T1, "Price list")]);
  const realNow = Date.now;
  const start = realNow();
  history = { data: [{ id: "n1", thing_id: T1, created_at: new Date(start - 119 * 60_000).toISOString(), reason: "waiting_on_catch", to_actor_id: RAVI }], error: null };
  const qc = newClient();
  let latest = null;
  function Probe() { const v = useNudges(); useEffect(() => { latest = v; }); return null; }
  // jsdom reports document.hidden = true unless it pretends to be visual; a real open tab is visible.
  Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
  render(h(QueryClientProvider, { client: qc }, h(Probe)));
  try {
    await waitFor(() => assert.equal(latest?.rows[0]?.group, "recently_nudged"));
    assert.equal(latest.recent.length, 1);
    const reads = rpcCalls.length;
    Date.now = () => start + 2 * 60_000;
    await act(async () => { document.dispatchEvent(new window.Event("visibilitychange")); });
    await settle();
    assert.equal(latest.rows[0].group, "needs_a_tap", "the row stayed in cooldown after 120 minutes");
    assert.equal(latest.recent.length, 0);
    assert.equal(rpcCalls.length, reads, "the change needed a refetch");
  } finally { Date.now = realNow; delete document.hidden; cleanup(); qc.clear(); }
});

// ----------------------------------------------- NUDGE-025 / NUDGE-037 ----

test("NUDGE-025: in a preview session, or for a demo (non-uuid) Thing, a nudge uses local demo state: no nudge_thing RPC and no /api/nudges/notify call", async () => {
  resetWorld();
  const me = currentDemoActorId();
  const candidates = getMergedThings().filter((t) => getThingCapabilities(t, me).canNudge && localCanNudge(t.id));
  assert.ok(candidates.length >= 2, "fixture: the demo store has two Things the demo viewer can nudge");
  previewMode = true;
  await rpcNudgeThing(candidates[0].id);
  assert.equal(isRecentlyNudged(candidates[0].id), true, "the preview nudge did not reach the local demo state");
  previewMode = false;
  const demoId = candidates.slice(1).find((t) => !/^[0-9a-f-]{36}$/i.test(t.id))?.id;
  if (demoId) {
    await rpcNudgeThing(demoId);
    assert.equal(isRecentlyNudged(demoId), true);
  }
  assert.deepEqual(rpcCalls.filter(([n]) => n === "nudge_thing_v2"), []);
  assert.deepEqual(fetches.map((f) => f.url), []);
});

test("NUDGE-037 (web): a successful nudge_thing fires POST /api/nudges/notify {thingId} once", async () => {
  resetWorld();
  await rpcNudgeThing(T1);
  assert.deepEqual(rpcCalls.filter(([n]) => n === "nudge_thing_v2").map(([, a]) => a), [{ p_thing_id: T1 }]);
  assert.deepEqual(fetches.map((f) => [f.url, f.body]), [["/api/nudges/notify", { thingId: T1 }]]);
});

test("NUDGE-037 (web): a notify call that answers 500 never fails the nudge; a refused nudge sends no notify", async () => {
  resetWorld();
  respond = () => json(500, { message: "push failed" });
  assert.equal((await rpcNudgeThing(T1)).status, "sent");
  fetches = [];
  respond = null;
  nudgeRpc = () => Promise.resolve({ data: null, error: { message: "nudged recently" } });
  await assert.rejects(rpcNudgeThing(T1), (e) => /nudged recently/.test(e?.message ?? ""));
  assert.deepEqual(fetches, [], "a notify call was made for a refused nudge");
});

test("NUDGE-037 (web): a queued tap (second tap, or outside the holder's hours) returns the queued shape and sends no notify", async () => {
  resetWorld();
  nudgeRpc = () => Promise.resolve({ data: { status: "queued", reason: "second_tap", deliver_at: "2026-12-09T03:30:00Z", holder_first_name: "Ravi" }, error: null });
  assert.deepEqual(await rpcNudgeThing(T1), { status: "queued", reason: "second_tap", holderFirstName: "Ravi", deliverAt: "2026-12-09T03:30:00Z" });
  assert.deepEqual(fetches, [], "a notify call was made for a queued tap");
});

test("NUDGE-037 (web): a notify call that cannot reach the network is swallowed: the nudge resolves and no unhandled rejection escapes", async () => {
  resetWorld();
  respond = () => Promise.reject(new TypeError("Failed to fetch"));
  assert.equal((await rpcNudgeThing(T1)).status, "sent");
  // An escaped rejection from the best-effort push fails this test through the runner's unhandledRejection hook.
  await new Promise((r) => setTimeout(r, 20));
});

// ----------------------------------------------- NUDGE-035 / NUDGE-036 ----

const nudgeAnswer = (text) => ({ intent: "nudge_recommendation", answer_markdown: text, citations: [], actions: [], freshness: { timezone: "UTC", is_partial: false } });
const factsThing = (id, title) => ({ id, title, list_id: null, status: "not_started", acknowledgement: "caught", due_at: null, is_overdue: false, assignee_actor_id: RAVI, assignee_name: "Ravi", owner_actor_id: ME, updated_at: "2026-12-07T08:00:00Z", citation_label: title });

function mountAsk(reply) {
  const qc = newClient();
  respond = reply;
  const ui = render(h(QueryClientProvider, { client: qc }, h(MagicBoxAssistant, { question: "who should I nudge", requestKey: 1, context: "work", onOpenThing() {}, onAsk() {}, onClose() {} })));
  return { ui, qc, done: () => { cleanup(); qc.clear(); } };
}
async function answerWith(facts, text) {
  await waitFor(() => assert.ok(fetches.find((f) => f.url === "/api/assistant/stream")?.stream));
  const s = fetches.find((f) => f.url === "/api/assistant/stream").stream;
  await act(async () => { s.send({ type: "accepted" }); s.send({ type: "answer", answer: nudgeAnswer(text), facts }); s.send({ type: "completed" }); s.close(); });
}

test("NUDGE-035 (web): when nobody is eligible, the Ask panel shows the plain answer and no nudge planner", async () => {
  resetWorld();
  const { ui, done } = mountAsk((req) => (req.url === "/api/assistant/stream" ? sse(req.signal) : json(200, {})));
  try {
    await answerWith({ scope: null, things: [], nudge_recommendations: [] }, "Everyone is up to date. Nobody needs a nudge right now.");
    await ui.findByText(/Everyone is up to date\. Nobody needs a nudge right now\./);
    assert.equal(ui.queryByText("Choose Things")?.textContent ?? null, null, "a planner row was shown with nobody eligible");
  } finally { done(); }
});

test("NUDGE-036: when the account changes while a planner send is in flight, the old account gets no toast and no selection change", async () => {
  resetWorld();
  let release;
  const { ui, qc, done } = mountAsk((req) => {
    if (req.url === "/api/assistant/stream") return sse(req.signal);
    if (req.url === "/api/assistant/nudge") return new Promise((r) => { release = () => r(json(200, { sent: [{ thingId: T1 }], failed: [] })); });
    return json(200, {});
  });
  try {
    await answerWith({
      scope: null,
      things: [factsThing(T1, "Price list")],
      nudge_recommendations: [{ actor_id: RAVI, display_name: "Ravi", avatar_url: null, can_nudge: true, eligible_thing_ids: [T1] }],
    }, "Ravi has one Thing to follow up.");
    fireEvent.click(await ui.findByText("Choose Things"));
    fireEvent.click(await ui.findByRole("button", { name: "Select all" }));
    fireEvent.click(await ui.findByRole("button", { name: /Review 1/ }));
    fireEvent.click(await ui.findByRole("button", { name: /Confirm 1 nudge/ }));
    await waitFor(() => assert.ok(release, "the nudge request was not sent"));
    assert.equal(fetches.find((f) => f.url === "/api/assistant/nudge").body.thingIds[0], T1);
    advanceIdentityEpoch(qc, { kind: "live", profileId: "someone-else" });
    await act(async () => { release(); });
    await settle();
    assert.deepEqual(toasts, [], "a toast was shown for the previous account");
    assert.equal(ui.queryByText(/nudge sent to Ravi/)?.textContent ?? null, null, "a success notice was shown for the previous account");
    assert.equal(ui.getByRole("checkbox").checked, true, "the old account's selection was changed");
  } finally { done(); }
});

// -------------------------------------------------------- ESC-026 ---------

test("ESC-026: a legacy auto_nudge_stale row on an active Thing the viewer holds or owns still needs attention", () => {
  const active = { id: T1, work_status: "not_started", cancelled_at: null, current_assignee_actor_id: ME, owner_actor_id: RAVI, acknowledgement: "caught" };
  for (const kind of ["auto_nudge_stale", "auto_nudge"]) {
    assert.equal(notificationActions({ id: "n", kind, read: false }, active, ME).needsAttention, true, kind);
    assert.equal(notificationActions({ id: "n", kind, read: false }, { ...active, work_status: "sorted" }, ME).needsAttention, false, `${kind} on a sorted Thing`);
  }
});

test("ESC-026: no web screen renders the retired auto_nudge_stale kind as a current nudge", () => {
  const files = [];
  const walk = (dir) => { for (const name of readdirSync(dir)) { const p = join(dir, name); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith(".tsx")) files.push(p); } };
  walk(new URL("../../src", import.meta.url).pathname);
  const offenders = files.filter((f) => /auto_nudge_stale/.test(readFileSync(f, "utf8")));
  assert.deepEqual(offenders, []);
});

// ------------------------------------------------------- QUIET-011 --------

test("QUIET-011 (web): with no profile time zone, the Morning Brief day uses the same fallback zone as Coey calendars, whatever the browser zone", () => {
  const realFormat = Intl.DateTimeFormat;
  // A browser elsewhere in the world (the test machine's own zone must not decide the result).
  Intl.DateTimeFormat = function (...args) {
    const f = new realFormat(...args);
    if (args.length === 0) return { ...f, resolvedOptions: () => ({ ...f.resolvedOptions(), timeZone: "America/New_York" }), format: f.format.bind(f), formatToParts: f.formatToParts.bind(f) };
    return f;
  };
  try {
    assert.equal(resolveEffectiveTimezone(null), safeTimezone(null), `brief fallback ${resolveEffectiveTimezone(null)} vs calendar fallback ${safeTimezone(null)}`);
  } finally { Intl.DateTimeFormat = realFormat; }
});

after(() => { cleanup(); });
