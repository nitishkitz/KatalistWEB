import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { QueryClient } from "@tanstack/react-query";

/**
 * Catalogue 07, round 2 (web-unit):
 *  - XC-TEXT-011: search is case-insensitive and a term containing %, _ or \ matches those characters
 *    literally. Web people search (resolveAssigneeActorId -> src/features/things/rpc.ts:76) and, as a
 *    control, web List chat search (src/features/lists/fetch-list-message-pages.ts:158).
 *  - XC-INJ-013: PostgREST .or(...) filters built from QA search text (src/features/qa/api.ts:172, 227, 316)
 *    quote or strip , ( ) and " so a search such as `a,b)` cannot add or change a filter.
 * Supabase is a recorder: every builder call is logged, nothing leaves the process.
 */

const calls = [];
let respond = () => ({ data: [], error: null });

function builder(table) {
  const call = { table, ops: [] };
  calls.push(call);
  const b = {};
  for (const op of ["select", "eq", "neq", "is", "not", "in", "gt", "lt", "contains", "order", "limit", "ilike", "like", "or", "range"]) {
    b[op] = (...args) => { call.ops.push([op, ...args]); return b; };
  }
  b.abortSignal = () => b;
  b.maybeSingle = async () => ({ data: null, error: null });
  b.single = async () => ({ data: null, error: null });
  b.then = (resolve, reject) => Promise.resolve(respond(call)).then(resolve, reject);
  return b;
}

mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      from: (table) => builder(table),
      rpc: async (name) => { calls.push({ table: `rpc:${name}`, ops: [] }); return { data: [], error: null }; },
      auth: { getUser: async () => ({ data: { user: null } }), getSession: async () => ({ data: { session: null } }) },
      storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: "u" } }) }) },
    },
  },
});
mock.module("@/lib/session-mode", {
  namedExports: { isPreviewMode: () => false, isPreviewSession: () => false, demoEnabled: () => false },
});
mock.module("@/features/people/directory", { namedExports: { getProfileIdentities: async () => [] } });

const { resolveAssigneeActorId } = await import("@/features/things/rpc");
const { searchListMessagesPage } = await import("@/features/lists/fetch-list-message-pages");
const { supabaseQaApi } = await import("@/features/qa/api");

beforeEach(() => {
  calls.length = 0;
  respond = () => ({ data: [], error: null });
});

const opsOf = (table, op) => calls.filter((c) => c.table === table).flatMap((c) => c.ops.filter((o) => o[0] === op));

/** What Postgres LIKE/ILIKE matches literally: the pattern with every unescaped % and _ as wildcards. */
function wildcardsIn(pattern) {
  const out = [];
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i] === "\\") { i++; continue; }
    if (pattern[i] === "%" || pattern[i] === "_") out.push(i);
  }
  return out;
}

// ── XC-TEXT-011: web people search ──────────────────────────────────────────
test("XC-TEXT-011: web people search (rpc.ts:76) matches a name case-insensitively: PRIYA uses ilike, not like", async () => {
  await resolveAssigneeActorId("PRIYA");
  const [ilike] = opsOf("profiles", "ilike");
  assert.ok(ilike, "the people search runs an ilike on profiles.display_name");
  assert.equal(ilike[1], "display_name");
  assert.match(ilike[2], /priya/i);
  assert.equal(opsOf("profiles", "like").length, 0, "a case-sensitive like is never used");
});

test("XC-TEXT-011: web people search keeps a Telugu name exactly as typed in the pattern", async () => {
  await resolveAssigneeActorId("ప్రియ");
  const [ilike] = opsOf("profiles", "ilike");
  assert.equal(ilike[2], "%ప్రియ%");
});

test("XC-TEXT-011: web people search escapes %, _ and \\ so they match literally (rpc.ts:76)", async () => {
  // The only wildcards allowed in the pattern are the surrounding %…% the search adds itself.
  for (const term of ["50%off", "first_last", "back\\slash"]) {
    calls.length = 0;
    await resolveAssigneeActorId(term);
    const [ilike] = opsOf("profiles", "ilike");
    assert.ok(ilike, `${term}: people search ran`);
    const pattern = ilike[2];
    assert.deepEqual(wildcardsIn(pattern), [0, pattern.length - 1], `${term}: pattern ${JSON.stringify(pattern)} has extra LIKE wildcards`);
    if (term.includes("\\")) assert.ok(pattern.includes("\\\\"), `${term}: a backslash must be escaped, got ${JSON.stringify(pattern)}`);
  }
});

test("XC-TEXT-011: web List chat search (control) escapes %, _ and \\ before ilike", async () => {
  for (const term of ["50%off", "first_last", "back\\slash"]) {
    calls.length = 0;
    await searchListMessagesPage(new QueryClient(), "L1", term, null, new AbortController().signal);
    const [ilike] = opsOf("list_messages", "ilike");
    assert.equal(ilike[1], "body");
    assert.deepEqual(wildcardsIn(ilike[2]), [0, ilike[2].length - 1], `${term}: ${JSON.stringify(ilike[2])}`);
  }
});

// ── XC-INJ-013: QA search filters ───────────────────────────────────────────
/** Splits a PostgREST logic-tree string at top-level commas, respecting "quoted" values and (groups). */
function topLevelConditions(filter) {
  const parts = [];
  let depth = 0, quoted = false, cur = "";
  for (let i = 0; i < filter.length; i++) {
    const ch = filter[i];
    if (ch === "\\" && quoted) { cur += ch + (filter[i + 1] ?? ""); i++; continue; }
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === "(") depth++;
    else if (!quoted && ch === ")") depth--;
    if (!quoted && depth === 0 && ch === ",") { parts.push(cur); cur = ""; continue; }
    cur += ch;
  }
  parts.push(cur);
  return { parts, balanced: depth === 0 && !quoted };
}

const HOSTILE = ['a,b)', 'x),archived_at.is.null,(title.ilike.%', 'say "hi"', "(a)", "50%_\\"];
const filterBase = { archived: false, priority: "all", module: "all", platform: "all" };

test("XC-INJ-013: QA case search (api.ts:172) builds exactly the three title/case_key/module conditions for any search text", async () => {
  for (const search of HOSTILE) {
    calls.length = 0;
    await supabaseQaApi.listCases("L1", { ...filterBase, search }, undefined, 50, new AbortController().signal);
    const ors = opsOf("qa_case_current", "or");
    assert.equal(ors.length, 1, `${search}: one .or filter`);
    const { parts, balanced } = topLevelConditions(ors[0][1]);
    assert.ok(balanced, `${search}: parentheses and quotes stay balanced in ${ors[0][1]}`);
    assert.deepEqual(parts.map((p) => p.split(".")[0]), ["title", "case_key", "module"], `${search}: ${ors[0][1]}`);
    for (const p of parts) assert.match(p, /^\w+\.ilike\./, `${search}: every condition stays an ilike: ${p}`);
    assert.ok(!/[,()"]/.test(parts[0].replace(/^title\.ilike\./, "")), `${search}: , ( ) " never reach the value: ${parts[0]}`);
  }
});

test("XC-INJ-013: QA run-case search (api.ts:227) strips , ( ) and \" the same way", async () => {
  for (const search of HOSTILE) {
    calls.length = 0;
    await supabaseQaApi.listRunCases("L1", "R1", { result: "all", assignee: "all", search }, undefined, 50, new AbortController().signal);
    const ors = opsOf("qa_run_case_status", "or");
    assert.equal(ors.length, 1);
    const { parts, balanced } = topLevelConditions(ors[0][1]);
    assert.ok(balanced, ors[0][1]);
    assert.deepEqual(parts.map((p) => p.split(".")[0]), ["title", "case_key", "module"], `${search}: ${ors[0][1]}`);
  }
});

test("XC-INJ-013: QA history build search (api.ts:316) stays one build_identifier condition", async () => {
  for (const buildIdentifier of HOSTILE) {
    calls.length = 0;
    await supabaseQaApi.listHistory("L1", { status: "all", applicationId: "all", environmentId: "all", caseKey: "", buildIdentifier }, undefined, 50, new AbortController().signal);
    const ors = opsOf("qa_history", "or");
    assert.equal(ors.length, 1);
    const { parts, balanced } = topLevelConditions(ors[0][1]);
    assert.ok(balanced, ors[0][1]);
    assert.equal(parts.length, 1, `${buildIdentifier}: ${ors[0][1]}`);
    assert.match(parts[0], /^build_identifier\.ilike\./);
  }
});

test("XC-INJ-013: LIKE wildcards in QA search text are escaped so they match literally", async () => {
  await supabaseQaApi.listCases("L1", { ...filterBase, search: "50%_x" }, undefined, 50, new AbortController().signal);
  const [or] = opsOf("qa_case_current", "or");
  const value = topLevelConditions(or[1]).parts[0].replace(/^title\.ilike\./, "");
  assert.deepEqual(wildcardsIn(value), [0, value.length - 1], value);
});
