import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, act } from "react";
import { render, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";

/**
 * Catalogue 01, Bridge links: the real /bridge/$token page (fetch replaced by a scripted Bridge server) and the
 * real /api/public/bridge/{redeem,act,comment} handlers (the service-role client replaced by an RPC recorder).
 * BRDG-001, 006, 007, 008, 009, 010, 011, 012.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.HTMLFormElement = window.HTMLFormElement;

const state = {};
function reset() {
  Object.assign(state, {
    token: "t".repeat(32),
    thing: { id: "th1", title: "Ship the clinic order", owner_name: "Riya Shah", owner_importance: "now", due_at: "2026-12-10T00:00:00Z", due_has_time: false, acknowledgement: "pending", work_status: "not_started" },
    calls: [],
    actResult: (body) => ({ status: 200, body: { work_status: body.action === "catch" ? state.thing.work_status : body.action } }),
    commentResult: () => ({ status: 200, body: { comment_id: "c1" } }),
    redeemStatus: 200,
    toasts: [],
    rpcs: [],
    rpcResult: () => ({ data: null, error: null }),
  });
}
reset();

mock.module("@tanstack/react-router", { namedExports: { createFileRoute: () => (opts) => ({ ...opts, useParams: () => ({ token: state.token }) }) } });
mock.module("@/components/katalist/Logo", { namedExports: { Logo: () => null } });
const toast = (m) => state.toasts.push(["info", m]);
toast.success = (m) => state.toasts.push(["ok", m]);
toast.error = (m) => state.toasts.push(["error", m]);
mock.module("sonner", { namedExports: { toast } });
mock.module("@/integrations/supabase/client.server", {
  namedExports: { supabaseAdmin: { rpc: async (name, args) => (state.rpcs.push([name, args]), state.rpcResult(name, args)) } },
});

globalThis.fetch = async (url, init = {}) => {
  const body = init.body ? JSON.parse(init.body) : undefined;
  state.calls.push([init.method ?? "GET", url, body]);
  const reply = (status, payload) => new Response(JSON.stringify(payload), { status });
  if (url === "/api/public/bridge/redeem") return reply(state.redeemStatus, state.redeemStatus === 200 ? { thing_id: "th1" } : { error: "This link is no longer active." });
  if (url === "/api/public/bridge/thing") return reply(200, { thing: state.thing });
  if (url === "/api/public/bridge/act") {
    const r = state.actResult(body);
    return reply(r.status, r.body);
  }
  if (url === "/api/public/bridge/comment") {
    const r = state.commentResult(body);
    return reply(r.status, r.body);
  }
  throw new Error(`unexpected ${url}`);
};

const { Route: BridgeRoute } = await import("@/routes/bridge.$token");
const { Route: Redeem } = await import("@/routes/api/public/bridge/redeem");
const { Route: Act } = await import("@/routes/api/public/bridge/act");
const { Route: Comment } = await import("@/routes/api/public/bridge/comment");
const Page = BridgeRoute.component;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function mount() {
  await act(async () => {
    render(h(Page));
  });
  await waitFor(() => assert.ok(!screen.queryByText("Opening this Thing…")));
}
async function click(name) {
  await act(async () => fireEvent.click(screen.getByRole("button", { name })));
  await act(async () => sleep(0));
}
async function comment(text) {
  await act(async () => fireEvent.change(screen.getByPlaceholderText("Comment"), { target: { value: text } }));
  await act(async () => fireEvent.submit(screen.getByPlaceholderText("Comment").closest("form")));
  await act(async () => sleep(0));
}
beforeEach(reset);
afterEach(() => cleanup());

// ── Page ────────────────────────────────────────────────────────────────────────────────────────

test("BRDG-001: a valid token redeems, loads the Thing and shows title, owner, Owner Importance, due date and status", async () => {
  let release;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (url === "/api/public/bridge/redeem") await new Promise((r) => (release = r));
    return realFetch(url, init);
  };
  try {
    await act(async () => {
      render(h(Page));
    });
    assert.ok(screen.getByText("Opening this Thing…"));
    await act(async () => release());
    await waitFor(() => screen.getByRole("heading", { name: "Ship the clinic order" }));
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(state.calls.slice(0, 2), [["POST", "/api/public/bridge/redeem", { token: state.token }], ["GET", "/api/public/bridge/thing", undefined]]);
  const text = document.body.textContent;
  assert.match(text, /From Riya Shah\./);
  assert.match(text, /Owner ImportanceNOW/);
  assert.match(text, /Statusnot started/);
  assert.match(text, /No List access\. No other Things\. No Personal Pace\. No reassignment\./);
});

test("BRDG-002 (unit): a redeem refusal shows 'This Bridge isn’t available'", async () => {
  state.redeemStatus = 401;
  await mount();
  assert.ok(screen.getByRole("heading", { name: "This Bridge isn’t available" }));
});

test("BRDG-006: 'Caught It' posts catch, toasts 'Caught.' and swaps to the status buttons", async () => {
  await mount();
  await click("Caught It");
  assert.deepEqual(state.calls.at(-1), ["POST", "/api/public/bridge/act", { action: "catch" }]);
  assert.deepEqual(state.toasts.at(-1), ["ok", "Caught."]);
  assert.ok(!screen.queryByRole("button", { name: "Caught It" }));
  for (const name of ["not started", "under progress", "sorted"]) assert.ok(screen.getByRole("button", { name }), name);
});

test("BRDG-007: once under progress 'not started' is hidden; Sorted toasts 'Sorted.' and removes the actions", async () => {
  state.thing = { ...state.thing, acknowledgement: "caught" };
  await mount();
  await click("under progress");
  assert.ok(!screen.queryByRole("button", { name: "not started" }));
  await click("sorted");
  assert.deepEqual(state.toasts.at(-1), ["ok", "Sorted."]);
  assert.ok(!screen.queryByRole("button", { name: "sorted" }));
  assert.ok(!screen.queryByRole("button", { name: "Caught It" }));
});

test("BRDG-008 (page): a refused action toasts 'Unable to update this Thing.' and keeps the buttons", async () => {
  state.actResult = () => ({ status: 400, body: { error: "Unable to update this Thing." } });
  await mount();
  await click("Caught It");
  assert.deepEqual(state.toasts.at(-1), ["error", "Unable to update this Thing."]);
  assert.ok(screen.getByRole("button", { name: "Caught It" }));
});

test("BRDG-009 (page): an empty comment is not sent; a sent comment appears in the log and clears the box", async () => {
  await mount();
  await comment("   ");
  assert.equal(state.calls.filter(([, u]) => u === "/api/public/bridge/comment").length, 0);
  await comment("  On it today  ");
  const sent = state.calls.find(([, u]) => u === "/api/public/bridge/comment");
  assert.equal(sent[2].body, "On it today");
  assert.match(sent[2].clientToken, /^[0-9a-f-]{36}$/);
  assert.ok(screen.getByText("On it today"));
  assert.equal(screen.getByPlaceholderText("Comment").value, "");
});

test("BRDG-010 (page): a retry of the same failed text reuses the client token; editing the text gets a new one", async () => {
  state.commentResult = () => ({ status: 500, body: { error: "Unable to update this Thing." } });
  await mount();
  await comment("Ready Friday");
  await act(async () => fireEvent.submit(screen.getByPlaceholderText("Comment").closest("form")));
  await act(async () => sleep(0));
  const tokens = state.calls.filter(([, u]) => u === "/api/public/bridge/comment").map(([, , b]) => b.clientToken);
  assert.equal(tokens.length, 2);
  assert.equal(tokens[0], tokens[1]);
  await comment("Ready Saturday");
  const third = state.calls.filter(([, u]) => u === "/api/public/bridge/comment").at(-1)[2].clientToken;
  assert.notEqual(third, tokens[0]);
});

test("BRDG-011: after Sort the comment box is hidden or explains that the link is finished", async () => {
  state.thing = { ...state.thing, acknowledgement: "caught", work_status: "under_progress" };
  await mount();
  await click("sorted");
  const box = screen.queryByPlaceholderText("Comment");
  const explains = /finished|no longer|closed/i.test(document.body.textContent);
  assert.ok(!box || explains, "a Sorted Bridge must not offer a comment box whose every send fails");
});

test("BRDG-012: sending the same text twice shows two log lines without a duplicate-key warning", async () => {
  const errors = [];
  const original = console.error;
  console.error = (...args) => errors.push(args.map(String).join(" "));
  try {
    await mount();
    await comment("Done");
    await comment("Done");
  } finally {
    console.error = original;
  }
  assert.equal(screen.getAllByText("Done").length, 2);
  assert.ok(!errors.some((e) => /same key/i.test(e)), errors.find((e) => /same key/i.test(e)));
});

// ── Routes ──────────────────────────────────────────────────────────────────────────────────────

const post = (Route, body, cookie) =>
  Route.server.handlers.POST({
    request: new Request("https://app.example.test/x", { method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: typeof body === "string" ? body : JSON.stringify(body) }),
  });

test("BRDG-001 (route): redeem sets an HttpOnly, Secure, SameSite=Lax katalist_bridge cookie whose Max-Age runs to the session expiry", async () => {
  const expires = new Date(Date.now() + 120 * 60_000).toISOString();
  state.rpcResult = () => ({ data: [{ thing_id: "th1", session_token: "sess-raw", expires_at: expires }], error: null });
  const res = await post(Redeem, { token: "x".repeat(40) });
  assert.equal(res.status, 200);
  const cookie = res.headers.get("set-cookie");
  for (const part of ["katalist_bridge=sess-raw", "Path=/", "HttpOnly", "Secure", "SameSite=Lax"]) assert.ok(cookie.includes(part), part);
  const maxAge = Number(/Max-Age=(\d+)/.exec(cookie)[1]);
  assert.ok(maxAge > 7100 && maxAge <= 7200, String(maxAge));
  assert.doesNotMatch(await res.text(), /sess-raw/, "the session token never appears in the body");
});

test("BRDG-001 (route): tokens shorter than 20 or longer than 512 characters never reach the RPC", async () => {
  for (const token of ["short", "y".repeat(513), 42]) {
    const res = await post(Redeem, { token });
    assert.equal(res.status, 401);
  }
  assert.equal(state.rpcs.length, 0);
});

test("BRDG-008: act with an unknown action or bad JSON is 400; without the cookie 401; an RPC error 400 'Unable to update this Thing.'", async () => {
  const original = console.error;
  console.error = () => {};
  try {
    let res = await post(Act, { action: "reassign" }, "katalist_bridge=s1");
    assert.deepEqual([res.status, (await res.json()).error], [400, "That action isn’t available."]);
    res = await post(Act, "{bad", "katalist_bridge=s1");
    assert.equal(res.status, 400);
    res = await post(Act, { action: "catch" });
    assert.deepEqual([res.status, (await res.json()).error], [401, "This link is no longer active."]);
    state.rpcResult = () => ({ data: null, error: { message: "status can only move forward" } });
    res = await post(Act, { action: "not_started" }, "katalist_bridge=s1");
    const body = await res.json();
    assert.deepEqual([res.status, body.error], [400, "Unable to update this Thing."]);
    assert.doesNotMatch(JSON.stringify(body), /forward/);
  } finally {
    console.error = original;
  }
  assert.deepEqual(state.rpcs.at(-1), ["bridge_act", { p_session_token: "s1", p_action: "not_started" }]);
});

test("BRDG-009: comment refuses an empty body ('A comment cannot be empty.') and one over 4,000 characters ('That comment is too long.')", async () => {
  let res = await post(Comment, { body: "   " }, "katalist_bridge=s1");
  assert.deepEqual([res.status, (await res.json()).error], [400, "A comment cannot be empty."]);
  res = await post(Comment, { body: "x".repeat(4001) }, "katalist_bridge=s1");
  assert.deepEqual([res.status, (await res.json()).error], [400, "That comment is too long."]);
  assert.equal(state.rpcs.length, 0);
});

test("BRDG-010 (route): a valid UUID client token is forwarded as p_client_token; an invalid one is dropped, not rejected", async () => {
  const uuid = "3f2b8c1e-9a4d-4b7e-8c21-0a1b2c3d4e5f";
  await post(Comment, { body: "On it", clientToken: uuid }, "katalist_bridge=s1");
  assert.deepEqual(state.rpcs.at(-1), ["bridge_comment", { p_session_token: "s1", p_body: "On it", p_client_token: uuid }]);
  const res = await post(Comment, { body: "On it", clientToken: "not-a-uuid" }, "katalist_bridge=s1");
  assert.equal(res.status, 200);
  assert.equal(state.rpcs.at(-1)[1].p_client_token, undefined);
});
