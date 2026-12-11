// Coey web search: a self-hosted SearXNG reached over HTTP. Only the person's own words
// leave the app, results are bounded http(s) links, and failures never break an answer.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createWebSearcher, parseSearxng, queryHash, resetWebSearchMemory, safeLink, searchSearxng, webSearchConfig } from "../../server/lib/coey/web-search.ts";
import { buildSourcesBlock, validPresentation, validSources } from "../../src/domain/coey/presentation.ts";
import { unsupportedCapabilityAnswer } from "../../server/lib/coey/intent.ts";
import { coeyCapabilities } from "../../server/lib/coey/capabilities.ts";
import { resetRateLimits } from "../../server/lib/assistant-limits.ts";
import { Workspace } from "../../server/lib/coey/agent/workspace.ts";
import { AgentTools } from "../../server/lib/coey/agent/tools.ts";
import { runAgent, systemPrompt } from "../../server/lib/coey/agent/agent.ts";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const SEARX = {
  results: [
    { url: "https://www.example.org/news/isro?x=1", title: "ISRO <b>launch</b> today", content: "The launch is at 10 am &amp; on time.", engine: "duckduckgo" },
    { url: "https://example.org/news/isro/", title: "Duplicate", content: "same page", engine: "brave" },
    { url: "javascript:alert(1)", title: "bad", content: "", engine: "x" },
    { url: "http://192.168.1.4/admin", title: "private address", content: "", engine: "x" },
    { url: "https://user:pw@evil.example.com/", title: "credentials", content: "", engine: "x" },
    { url: "https://news.example.net/a", title: "Second source", content: "A".repeat(900), engine: "bing" },
  ],
};

test("config: off without COEY_SEARCH_URL, with the kill switch, or plain http to another host", () => {
  assert.equal(webSearchConfig({}), null);
  assert.equal(webSearchConfig({ COEY_SEARCH_URL: "https://search.example.com", KATALIST_WEB_SEARCH: "off" }), null);
  assert.equal(webSearchConfig({ COEY_SEARCH_URL: "http://search.example.com" }), null, "the key must not travel over plain http");
  assert.deepEqual(webSearchConfig({ COEY_SEARCH_URL: "http://127.0.0.1:8888/" }), { url: "http://127.0.0.1:8888", key: null });
  assert.deepEqual(webSearchConfig({ COEY_SEARCH_URL: "https://search.example.com/", COEY_SEARCH_KEY: " k " }), { url: "https://search.example.com", key: "k" });
});

test("parse: http(s) public links only, de-duplicated, plain bounded text", () => {
  const r = parseSearxng(SEARX);
  assert.deepEqual(r.map((x) => x.site), ["example.org", "news.example.net"]);
  assert.equal(r[0].title, "ISRO launch today");
  assert.equal(r[0].snippet, "The launch is at 10 am & on time.");
  assert.equal(r[1].snippet.length, 400);
  assert.equal(parseSearxng({}).length, 0);
  assert.equal(safeLink("https://localhost/x"), null);
  assert.equal(safeLink("ftp://example.com/x"), null);
});

test("request: JSON format, safe search, the key header, and failures become `unavailable`", async () => {
  let seen;
  const ok = async (url, init) => { seen = { url, init }; return json(SEARX); };
  const out = await searchSearxng("isro launch", { url: "https://s.example.com", key: "secret" }, new AbortController().signal, ok);
  assert.equal(out.results.length, 2);
  assert.match(seen.url, /^https:\/\/s\.example\.com\/search\?q=isro\+launch&format=json&safesearch=1/);
  assert.equal(seen.init.headers["x-coey-key"], "secret");
  assert.equal(seen.init.redirect, "error");
  assert.deepEqual(await searchSearxng("q", { url: "https://s.example.com", key: null }, new AbortController().signal, async () => json({}, 502)), { results: [], unavailable: "unreachable" });
  assert.deepEqual(await searchSearxng("q", { url: "https://s.example.com", key: null }, new AbortController().signal, async () => { throw new TypeError("fetch failed"); }), { results: [], unavailable: "unreachable" });
});

test("searcher: cached by query hash, 10 a minute per person in memory when the database is absent", async () => {
  resetWebSearchMemory(); resetRateLimits();
  let calls = 0;
  const fetchImpl = async () => { calls++; return json(SEARX); };
  const search = createWebSearcher({ userId: "u1", config: { url: "https://s.example.com", key: null }, fetchImpl, now: () => 1_000_000 });
  await search("isro launch", new AbortController().signal);
  await search("ISRO   launch", new AbortController().signal);
  assert.equal(calls, 1, "the same query is served from the cache");
  for (let i = 0; i < 9; i++) await search(`topic ${i}`, new AbortController().signal);
  assert.deepEqual(await search("one more", new AbortController().signal), { results: [], unavailable: "limit" });
  assert.match(queryHash("x"), /^[0-9a-f]{64}$/);
});

test("searcher: the database budget decides when present, and its errors fall back to memory", async () => {
  resetWebSearchMemory(); resetRateLimits();
  const put = [];
  const store = { consume: async () => false, get: async () => null, put: async (h, r) => put.push([h, r]) };
  const search = createWebSearcher({ userId: "u2", config: { url: "https://s.example.com", key: null }, store, fetchImpl: async () => json(SEARX) });
  assert.equal((await search("q", new AbortController().signal)).unavailable, "limit");
  const broken = { consume: async () => { throw new Error("no function"); }, get: async () => { throw new Error("no function"); }, put: async () => { throw new Error("no function"); } };
  const s2 = createWebSearcher({ userId: "u3", config: { url: "https://s.example.com", key: null }, store: broken, fetchImpl: async () => json(SEARX) });
  assert.equal((await s2("isro", new AbortController().signal)).results.length, 2);
});

test("sources block: cited results only, links checked, a fallback for older clients", () => {
  const rows = [{ n: 1, title: "A [x](y)", url: "https://a.example.com/p(1)", site: "a.example.com" }, { n: 2, title: "B", url: "https://b.example.com/", site: "b.example.com" }];
  const cited = buildSourcesBlock(rows, "It launched [2].");
  assert.deepEqual(cited.items.map((i) => i.n), [2]);
  const all = buildSourcesBlock(rows, "No citations.");
  assert.equal(all.items.length, 2);
  assert.equal(all.fallback_markdown, "Sources\n\n1. [A x (y)](https://a.example.com/p%281%29) — a.example.com\n2. [B](https://b.example.com/) — b.example.com");
  assert.ok(validSources(all));
  assert.equal(validSources({ ...all, items: [{ ...all.items[0], url: "javascript:alert(1)" }] }), false);
  assert.equal(buildSourcesBlock([{ n: 1, title: "x", url: "data:text/html,x", site: "x" }], ""), null);
  const p = { version: 1, scope: { mode: "work", label: "" }, summary: { heading: "h" }, blocks: [all], completeness: { status: "complete", matched_total: 0, displayed: 0 } };
  assert.ok(validPresentation(p));
  assert.equal(validPresentation({ ...p, blocks: [{ ...all, items: [] }] }), false);
});

test("capability boundary: the web refusal applies only while search is off", () => {
  assert.match(unsupportedCapabilityAnswer("latest news on ISRO"), /not connected/);
  assert.equal(unsupportedCapabilityAnswer("latest news on ISRO", { webSearch: true }), null);
  assert.match(unsupportedCapabilityAnswer("book me a flight to Delhi", { webSearch: true }), /booking-data provider/, "fares stay unsupported");
  assert.equal(coeyCapabilities({ COEY_SEARCH_URL: "https://s.example.com" }).webSearch.enabled, true);
});

// --- the agent -------------------------------------------------------------------------
const ws = () => {
  const w = new Workspace(null, "me", Date.parse("2026-12-11T06:00:00Z"));
  w.load = async () => {};
  Object.assign(w, {
    timezone: "Asia/Kolkata", viewerName: "Deva Rao", myActorId: "a-me",
    people: [{ actor_id: "a-me", profile_id: "me", name: "Deva Rao", connected: false, me: true }, { actor_id: "a-ravi", profile_id: "r", name: "Ravi Kumar", connected: true, me: false }],
    lists: [{ id: "l1", name: "Diwali Launch" }], buckets: [],
    things: [{ id: "t1", title: "Vendor contract renewal", notes: null, mode: "work", list_id: null, list: null, status: "not_started", acknowledgement: "caught", due_at: null, created_at: "2026-12-10T00:00:00Z", updated_at: "2026-12-10T00:00:00Z", sorted_at: null, caught_at: null, owner_actor_id: "a-me", owner: "You", holder_actor_id: "a-me", holder: "You", sent_by_me: false, in_my_court: true, open: true, lane: "now", concern: null, promise_at: null, snoozed_until: null, bucket_ids: [], can_nudge_now: false, files: [] }],
  });
  return w;
};
const fakeSearch = () => {
  const queries = [];
  const fn = async (q) => { queries.push(q); return { results: parseSearxng(SEARX) }; };
  return { fn, queries };
};
const tools = (question, search, history = []) => {
  const t = new AgentTools(ws(), "work");
  t.webSearch = search;
  t.webContext = { question, earlierQuestions: history, hasAttachments: false };
  return t;
};

test("privacy: only the person's own words, never after their data was read, never their names", async () => {
  const s = fakeSearch();
  assert.equal((await tools("latest ISRO launch news", s.fn).run("web_search", { query: "ISRO launch" })).result.results.length, 2);
  assert.match((await tools("latest ISRO launch news", s.fn).run("web_search", { query: "ISRO launch Chandrayaan" })).result.error, /own words/, "a word the person did not type");
  const afterData = tools("what is pending and any ISRO news", s.fn);
  await afterData.run("find_things", {});
  assert.match((await afterData.run("web_search", { query: "ISRO news" })).result.error, /own words/, "nothing after reading Things");
  assert.match((await tools("search Ravi Kumar online", s.fn).run("web_search", { query: "Ravi Kumar" })).result.error, /own words/, "people in the workspace");
  assert.match((await tools("vendor contract renewal tips", s.fn).run("web_search", { query: "vendor contract renewal" })).result.error, /own words/, "a Thing title");
  assert.match((await tools("diwali launch ideas", s.fn).run("web_search", { query: "diwali launch" })).result.error, /own words/, "a List name");
  assert.match((await tools("search my tasks online", s.fn).run("web_search", { query: "my tasks" })).result.error, /own words/);
  const attached = tools("isro news", s.fn); attached.webContext.hasAttachments = true;
  assert.match((await attached.run("web_search", { query: "isro news" })).result.error, /own words/);
  assert.equal((await tools("and in Chennai?", s.fn, ["weather in Hyderabad today"]).run("web_search", { query: "weather Chennai" })).result.results.length, 2, "earlier questions count as the person's words");
  const limited = tools("isro launch news", s.fn);
  await limited.run("web_search", { query: "isro launch" }); await limited.run("web_search", { query: "isro news" });
  assert.match((await limited.run("web_search", { query: "isro" })).result.error, /At most 2/);
  assert.deepEqual(s.queries, ["ISRO launch", "weather Chennai", "isro launch", "isro news"]);
});

test("results are numbered across the turn and the same page keeps its number", async () => {
  const s = fakeSearch();
  const t = tools("isro launch news", s.fn);
  const a = await t.run("web_search", { query: "isro launch" });
  const b = await t.run("web_search", { query: "isro news" });
  assert.deepEqual(a.result.results.map((r) => r.n), [1, 2]);
  assert.deepEqual(b.result.results.map((r) => r.n), [1, 2]);
  assert.equal(t.webSources.length, 2);
  assert.equal(a.status, "Searching the web");
  assert.equal("url" in a.result.results[0], false, "the model never sees URLs to copy");
});

function sarvam(replies) {
  const sent = [];
  const fetchImpl = async (_url, init) => { sent.push(JSON.parse(init.body)); return json({ choices: [{ message: replies.shift() }] }); };
  return { fetchImpl, sent };
}
const call = (name, args) => ({ content: null, tool_calls: [{ id: `c-${name}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
const deps = (fetchImpl, webSearch) => ({ client: null, userId: "me", apiKey: "k", model: "m", fetchImpl, workspace: ws(), webSearch });

test("agent: searches, answers with [n], and shows only the cited sources (web and mobile share the block)", async () => {
  const s = fakeSearch();
  const { fetchImpl, sent } = sarvam([call("web_search", { query: "ISRO launch" }), { content: "ISRO's launch is on time at 10 am [1]." }]);
  const statuses = [];
  const a = await runAgent({ question: "latest news on the ISRO launch", history: [], mode: "work" }, deps(fetchImpl, s.fn), (x) => statuses.push(x), new AbortController().signal);
  assert.ok(sent[0].tools.some((t) => t.function.name === "web_search"));
  assert.match(sent[0].messages[0].content, /You can search the public web/);
  assert.deepEqual(statuses, ["Searching the web"]);
  const block = a.presentation.blocks.find((b) => b.type === "sources");
  assert.deepEqual(block.items.map((i) => [i.n, i.site]), [[1, "example.org"]]);
  assert.match(a.answer_markdown, /\n\nSources:\n1\. \[ISRO launch today\]\(https:\/\/www\.example\.org\/news\/isro\?x=1\) — example\.org$/);
  assert.ok(validPresentation(a.presentation));
});

test("agent: search off keeps today's prompt, tools and refusal word for word", async () => {
  const { fetchImpl, sent } = sarvam([{ content: "Photosynthesis turns light into sugar." }]);
  await runAgent({ question: "what is photosynthesis", history: [], mode: "work" }, deps(fetchImpl, null), () => {}, new AbortController().signal);
  assert.equal(sent[0].tools.some((t) => t.function.name === "web_search"), false);
  assert.match(sent[0].messages[0].content, /You have no web search, live travel quotes or image generation\. You can only know/);
  assert.match(sent[0].messages[0].content, /say plainly that you cannot check live data/);
  assert.equal(systemPrompt(ws(), "work"), systemPrompt(ws(), "work", false));
  const off = await runAgent({ question: "latest news on ISRO", history: [], mode: "work" }, deps(sarvam([]).fetchImpl, null), () => {}, new AbortController().signal);
  assert.match(off.answer_markdown, /Live web research is not connected/);
});

test("agent: the web cannot be reached → the model is told to say so, and no sources are shown", async () => {
  const down = async () => ({ results: [], unavailable: "unreachable" });
  const { fetchImpl, sent } = sarvam([call("web_search", { query: "weather Hyderabad" }), { content: "I could not check the web right now." }]);
  const a = await runAgent({ question: "weather in Hyderabad today", history: [], mode: "work" }, deps(fetchImpl, down), () => {}, new AbortController().signal);
  assert.match(sent[1].messages.at(-1).content, /could not be reached/);
  assert.equal(a.presentation.blocks.some((b) => b.type === "sources"), false);
  assert.doesNotMatch(a.answer_markdown, /Sources:/);
});

test("agent: a figure that is not in the web results is rewritten away before it is shown", async () => {
  const s = fakeSearch();
  const { fetchImpl, sent } = sarvam([call("web_search", { query: "ISRO launch" }), { content: "The launch is at 10 am with 47 satellites [1]." }, { content: "The launch is at 10 am [1]." }]);
  const a = await runAgent({ question: "latest news on the ISRO launch", history: [], mode: "work" }, deps(fetchImpl, s.fn), () => {}, new AbortController().signal);
  assert.match(sent.at(-1).messages.at(-1).content, /not in the web results: 47/);
  assert.doesNotMatch(a.answer_markdown, /47/);
});
