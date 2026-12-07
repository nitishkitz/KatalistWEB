// Catalogue 07 "decision needed" rows (EDIT-001, EDIT-019, ACCT-001..004 / SET-011, THEME-001, TIME-001,
// TIME-004, PERF-001): each test records what the web code does TODAY, so the decision starts from a
// tested baseline. These are not the intended behaviour (none is decided yet); they pass unless today's
// behaviour is unsafe. Backend halves live in tests/unit/backend/xc-decisions-sql.test.mjs.
import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, mock, test } from "node:test";
import { fileURLToPath } from "node:url";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|mjs|js)$/.test(name)) out.push(full);
  }
  return out;
}
const rel = (f) => path.relative(root, f);
// Generated Supabase types describe every column; they are not code that writes anything.
const appSources = [...walk(path.join(root, "src")), ...walk(path.join(root, "server"))].filter(
  (f) => !f.endsWith(path.join("integrations", "supabase", "types.ts")),
);
const sourceText = new Map(appSources.map((f) => [f, readFileSync(f, "utf8")]));

/** Every `.from("<table>")` chain (up to the end of the statement) that updates, upserts or deletes. */
function writesTo(table, ops = ["update", "delete", "upsert"]) {
  const hits = [];
  const from = new RegExp(`\\.from\\(\\s*["'\`]${table}["'\`]\\s*\\)`, "g");
  for (const [file, text] of sourceText) {
    for (const m of text.matchAll(from)) {
      const rest = text.slice(m.index, m.index + 600);
      const end = rest.search(/;|\n\s*\n/);
      const chain = end === -1 ? rest : rest.slice(0, end);
      for (const op of ops) if (new RegExp(`\\.${op}\\(`).test(chain)) hits.push(`${rel(file)}: .from("${table}").${op}(`);
    }
  }
  return hits;
}

// ── Module boundaries for the useLists render (XC-EDIT-019). Nothing else in this file uses them. ──
const listRows = [
  { id: "l-active", name: "Clinic rollout", context: "work", kind: "list", owner_profile_id: "p-me", updated_at: "2026-12-01T00:00:00Z", archived_at: null },
  { id: "l-archived", name: "Old rollout", context: "work", kind: "list", owner_profile_id: "p-me", updated_at: "2026-11-01T00:00:00Z", archived_at: "2026-11-20T00:00:00Z" },
  { id: "l-home", name: "Groceries", context: "home", kind: "list", owner_profile_id: "p-me", updated_at: "2026-12-01T00:00:00Z", archived_at: null },
];
const listQueries = [];
function listsTable() {
  const filters = [];
  listQueries.push(filters);
  const run = () => {
    let rows = listRows;
    for (const [op, col, val] of filters) {
      if (op === "eq") rows = rows.filter((r) => r[col] === val);
      if (op === "is") rows = rows.filter((r) => (r[col] ?? null) === val);
    }
    return { data: rows.map(({ archived_at: _a, kind: _k, ...r }) => r), error: null };
  };
  const chain = {
    select: () => chain,
    eq: (c, v) => (filters.push(["eq", c, v]), chain),
    is: (c, v) => (filters.push(["is", c, v]), chain),
    abortSignal: async () => run(),
    then: (ok, bad) => Promise.resolve(run()).then(ok, bad),
  };
  return chain;
}
mock.module("@/integrations/supabase/client", {
  namedExports: { supabase: { from: (t) => (t === "lists" ? listsTable() : listsTable()), rpc: async () => ({ data: null, error: null }) } },
});
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ session: { user: { id: "p-me" } }, user: { id: "p-me" } }) } });
mock.module("@/features/context/use-app-context", { namedExports: { useAppContext: () => ({ context: "work", setContext: () => {} }) } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => false, isPreviewMode: () => false, demoEnabled: false } });
mock.module("@/features/things/local-state", { namedExports: { getLists: () => [] } });
mock.module("@/features/things/use-local-version", { namedExports: { useLocalVersion: () => 0 } });
mock.module("@/features/things/rpc", { namedExports: { rpcCreateList: async () => ({ id: "x" }) } });
mock.module("@/features/things/personal-shred", {
  namedExports: {
    usePersonalShred: () => ({}),
    excludePersonallyShreddedLists: (rows) => rows,
    excludePersonallyShreddedList: (row) => row,
    isPersonallyShreddedList: () => false,
  },
});
mock.module("@/features/lists/map-list-rows", {
  namedExports: { mapDbListRows: async (_qc, _pid, rows) => rows.map((r) => ({ id: r.id, name: r.name, context: r.context })) },
});
mock.module("@/features/lists/fetch-list-detail", { namedExports: { fetchListDetail: async () => null } });
mock.module("@/features/lists/list-detail-seed", { namedExports: { getListDetailSeed: () => undefined } });

const originalTz = process.env.TZ;
afterEach(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

// ── XC-EDIT-001 ─────────────────────────────────────────────────────────────
// Mobile: the message actions sheet offers react, Reply and Copy text only (asserted in
// katalist_mobile/test/features/lists/lists_catalogue03_more_test.dart CHAT-022 and
// test/xc/xc_decisions_test.dart XC-EDIT-001). Database half: tests/unit/backend/xc-decisions-sql.test.mjs.
test("XC-EDIT-001 (decision needed, current behaviour): no web or server code edits or deletes a List message or Thing comment", () => {
  assert.ok(writesTo("profiles").length > 0, "control: the scanner finds the known profiles.update() writes");
  const writes = [...writesTo("list_messages"), ...writesTo("thing_comments")];
  // The only update allowed today is pinning, which goes through the pin_list_message RPC, not a table write.
  assert.deepEqual(writes, [], `the web app now edits or deletes chat or comments:\n${writes.join("\n")}`);
  const rpcs = [];
  for (const [file, text] of sourceText)
    for (const m of text.matchAll(/rpc\(\s*["'`]([a-z_]*(?:message|comment)[a-z_]*)["'`]/g))
      if (/(edit|update|delete|remove|retract|unsend)/.test(m[1])) rpcs.push(`${rel(file)}: ${m[1]}`);
  assert.deepEqual(rpcs, [], `an edit/delete RPC for messages or comments is called:\n${rpcs.join("\n")}`);
  // MagicBoxClarification's "Edit message" returns to the unsent Magic Box capture text; it is not chat.
  const notChat = new Set([path.join("src", "features", "court", "MagicBoxClarification.tsx")]);
  const ui = [];
  for (const [file, text] of sourceText)
    if (!notChat.has(rel(file)) && /["'`>](Edit|Delete|Remove) (message|comment)\b/i.test(text)) ui.push(rel(file));
  assert.deepEqual(ui, [], `a web control offers to edit or delete a message or comment: ${ui.join(", ")}`);
});

// ── XC-EDIT-019 ─────────────────────────────────────────────────────────────
test("XC-EDIT-019 (decision needed, current behaviour): useLists hides an archived List and asks the server for archived_at is null", async () => {
  const { renderHook, waitFor, cleanup } = await import("@testing-library/react");
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const { createElement } = await import("react");
  const { useLists } = await import("@/features/lists/use-lists");
  listQueries.length = 0;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }) => createElement(QueryClientProvider, { client: qc }, children);
  const { result } = renderHook(() => useLists(), { wrapper });
  await waitFor(() => assert.ok(result.current.lists.length > 0, "the lists loaded"));
  assert.deepEqual(result.current.lists.map((l) => l.id), ["l-active"], "only the active work List shows; the archived one is hidden");
  assert.ok(
    listQueries.some((f) => f.some(([op, col, val]) => op === "is" && col === "archived_at" && val === null)),
    "the read itself filters archived_at is null (use-lists.ts:45)",
  );
  cleanup();
  qc.clear();
});

test("XC-EDIT-019 (decision needed, current behaviour): no web or server code archives or deletes a List", () => {
  const deletes = writesTo("lists", ["delete"]);
  assert.deepEqual(deletes, [], deletes.join("\n"));
  const archives = [];
  for (const [file, text] of sourceText)
    for (const m of text.matchAll(/\.from\(\s*["'`]lists["'`]\s*\)[\s\S]{0,300}?\.update\(\s*\{[^}]*archived_at/g)) archives.push(`${rel(file)}@${m.index}`);
  assert.deepEqual(archives, [], `a List archive write exists: ${archives.join(", ")}`);
  const ui = [];
  for (const [file, text] of sourceText) if (/["'`>](Archive|Delete) (this )?list\b/i.test(text)) ui.push(rel(file));
  assert.deepEqual(ui, [], `a web control offers to archive or delete a List: ${ui.join(", ")}`);
});

// ── XC-ACCT-001..004 / XC-SET-011 ───────────────────────────────────────────
test("XC-ACCT-001 / XC-ACCT-002 / XC-SET-011 (decision needed, current behaviour): no account-deletion or data-export route or control exists on web", () => {
  const routeFiles = [...walk(path.join(root, "src", "routes", "api")), ...walk(path.join(root, "server", "handlers"))];
  assert.ok(routeFiles.length > 20, "control: the API route folders were read");
  const named = routeFiles.map(rel).filter((f) => /(export|account|erase|purge|gdpr|my-data|delete-me|deactivat)/i.test(f) && !/[\\/]qa[\\/]/.test(f));
  assert.deepEqual(named, [], `an export or account route exists: ${named.join(", ")}`);
  const body = routeFiles.filter((f) => /auth\.admin\.deleteUser|delete_account|export_my_data|data[_-]?export/i.test(readFileSync(f, "utf8"))).map(rel);
  assert.deepEqual(body, [], `a route deletes an auth user or exports data: ${body.join(", ")}`);
  const ui = [];
  for (const [file, text] of sourceText)
    if (/(delete|close|deactivate) (my |your )?account|(export|download) (my |your |all )?(data|things)/i.test(text)) ui.push(rel(file));
  assert.deepEqual(ui, [], `a web control mentions account deletion or export: ${ui.join(", ")}`);
});

// ── XC-THEME-001 ────────────────────────────────────────────────────────────
test("XC-THEME-001 (decision needed, current behaviour): web never puts the .dark class on the document, even with a dark OS preference", async () => {
  const previous = window.matchMedia;
  window.matchMedia = (q) => ({
    matches: /prefers-color-scheme:\s*dark/.test(q),
    media: q,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  });
  globalThis.matchMedia = window.matchMedia;
  try {
    const { render, cleanup, act } = await import("@testing-library/react");
    const { createElement, Fragment } = await import("react");
    const { MotionPreferenceApplier } = await import("@/components/layout/MotionPreferenceApplier");
    const { Toaster } = await import("@/components/ui/sonner");
    const { toast } = await import("sonner");
    // The root-level pieces that touch <html> or render a themed surface (see src/routes/__root.tsx).
    render(createElement(Fragment, null, createElement(MotionPreferenceApplier), createElement(Toaster)));
    await act(async () => {
      toast("Saved");
      await new Promise((r) => setTimeout(r, 20));
    });
    assert.equal(document.documentElement.classList.contains("dark"), false, `html class="${document.documentElement.className}"`);
    assert.equal(document.body.classList.contains("dark"), false);
    assert.equal(document.querySelectorAll(".dark").length, 0, "no element carries the .dark class");
    const toaster = document.querySelector("[data-sonner-toaster]");
    if (toaster) assert.notEqual(toaster.getAttribute("data-sonner-theme"), "dark", "the toast host is not dark");
    cleanup();
  } finally {
    window.matchMedia = previous;
    globalThis.matchMedia = previous;
  }
  // Source: nothing adds the class, no theme library, and the root <html> has no class.
  const adders = [];
  for (const [file, text] of sourceText) {
    if (/classList\.(add|toggle|replace)\([^)]*["'`]dark["'`]/.test(text)) adders.push(`${rel(file)}: classList dark`);
    if (/from\s+["']next-themes["']/.test(text)) adders.push(`${rel(file)}: next-themes`);
    if (/documentElement\.className\s*=/.test(text)) adders.push(`${rel(file)}: sets documentElement.className`);
    if (/<html[^>]*\bclass(Name)?=/.test(text)) adders.push(`${rel(file)}: <html> with a class`);
    if (/<Toaster[^>]*theme=\{?["'`]?(dark|system)/.test(text)) adders.push(`${rel(file)}: Toaster theme`);
  }
  assert.deepEqual(adders, [], adders.join("\n"));
  const css = readFileSync(path.join(root, "src", "styles.css"), "utf8");
  assert.match(css, /^\.dark \{/m, "control: the unused .dark tokens still exist in styles.css (the decision is whether to use them)");
});

// ── XC-TIME-001 ─────────────────────────────────────────────────────────────
test("XC-TIME-001 (decision needed, current behaviour): Court dates format as en-US even when the default locale and navigator are en-IN or hi-IN", () => {
  const script = `
    Object.defineProperty(globalThis, "navigator", { value: { language: process.env.KT_LOCALE, languages: [process.env.KT_LOCALE] }, configurable: true });
    const { formatCourtDue } = await import("@/features/court/court-view-model");
    const base = { id: "t", title: "Pay rent", dueHasTime: false };
    const now = new Date("2026-12-01T06:00:00.000Z");
    const later = formatCourtDue({ ...base, dueAt: "2026-12-10T06:00:00.000Z" }, now).label;
    const today = formatCourtDue({ ...base, dueAt: "2026-12-01T10:00:00.000Z", dueHasTime: true }, now).label;
    const plain = new Date("2026-12-10T06:00:00.000Z").toLocaleDateString(undefined, { month: "short", day: "numeric" });
    console.log(JSON.stringify({ locale: Intl.DateTimeFormat().resolvedOptions().locale, later, today, plain }));
  `;
  for (const [lc, locale] of [["en_IN.UTF-8", "en-IN"], ["hi_IN.UTF-8", "hi-IN"]]) {
    const out = execFileSync(
      process.execPath,
      ["--experimental-strip-types", "--no-warnings", "--experimental-loader", "./scripts/alias-loader.mjs", "--input-type=module", "-e", script],
      { cwd: root, env: { ...process.env, TZ: "UTC", LC_ALL: lc, LANG: lc, KT_LOCALE: locale }, encoding: "utf8" },
    );
    const r = JSON.parse(out.trim().split("\n").pop());
    assert.equal(r.locale, locale, `control: the child's default locale is ${locale}`);
    assert.notEqual(r.plain, "Dec 10", `control: an unpinned format would follow ${locale} (${r.plain})`);
    assert.equal(r.later, "Dec 10", `${locale}: a later date-only due`);
    assert.equal(r.today, "Today, 10:00 AM", `${locale}: a timed due today (court-view-model.ts:167)`);
  }
});

// ── XC-TIME-004 ─────────────────────────────────────────────────────────────
test("XC-TIME-004 (decision needed, current behaviour): web Thing detail stores a date-only due as the device's local midnight", async () => {
  const { calendarDate } = await import("@/components/ui/date-time-value");
  const detail = readFileSync(path.join(root, "src", "features", "things", "ThingDetailContent.tsx"), "utf8");
  const save = detail.slice(detail.indexOf("const handleSaveDue"), detail.indexOf("const handleRemoveDue"));
  // The writer (ThingDetailContent.tsx:795): a value without "T" goes through calendarDate, then toISOString.
  assert.match(save, /const hasTime = value\.includes\("T"\)/);
  assert.match(save, /hasTime \? new Date\(value\) : calendarDate\(value\)/);
  assert.match(save, /const iso = parsed\.toISOString\(\)/);
  assert.match(save, /rpcSetDue\(thing\.id, iso, hasTime\)/);
  const stored = {};
  for (const tz of ["Asia/Kolkata", "America/New_York", "UTC"]) {
    process.env.TZ = tz;
    stored[tz] = calendarDate("2026-12-10").toISOString();
  }
  assert.deepEqual(stored, {
    "Asia/Kolkata": "2026-12-09T18:30:00.000Z",
    "America/New_York": "2026-12-10T05:00:00.000Z",
    UTC: "2026-12-10T00:00:00.000Z",
  }, "the same picked date is stored as a different instant per device zone (local midnight)");
});

test("XC-TIME-004 (decision needed, current behaviour): the Coey review thought commit stores a date-only due as noon in the draft's zone, whatever the device zone", async () => {
  const { createThought, patchThought } = await import("@/domain/coey/conversation");
  const { submitThought } = await import("@/domain/coey/thought-commit");
  const commitFor = async (timezone) => {
    const draft = patchThought(
      createThought({ id: "d", userId: "me", context: "work", title: "Book travel", description: "", timezone }),
      { baseRevision: 0, source: "user", changes: { dueDate: "2026-12-10" } },
    ).draft;
    let item;
    await submitThought(draft, { commit: async (_k, i) => ((item = i), "thing-1"), saveDescription: async () => {}, attach: async () => [], isCurrent: () => true });
    return item;
  };
  for (const deviceTz of ["Asia/Kolkata", "America/New_York"]) {
    process.env.TZ = deviceTz;
    const ist = await commitFor("Asia/Kolkata");
    assert.equal(ist.due_at, "2026-12-10T06:30:00.000Z", `device ${deviceTz}, draft zone Asia/Kolkata: 12:00 IST`);
    assert.equal(ist.due_has_time, false);
    assert.equal((await commitFor("America/New_York")).due_at, "2026-12-10T17:00:00.000Z", `device ${deviceTz}, draft zone New York: 12:00 EST`);
  }
});

// ── XC-PERF-001 ─────────────────────────────────────────────────────────────
test("XC-PERF-001 (decision needed, current behaviour): no budget is enforced; record today's Court view-model timings for 500 Things", async (t) => {
  const { DEFAULT_COURT_FILTERS, applyCourtView, filterCourtThings, sortCourtThings } = await import("@/features/court/court-view-model");
  const lanes = ["now", "next", "later"];
  const people = ["Priya Sharma", "Arjun Rao", "Neha Gupta"].map((name, i) => ({ id: `p${i}`, name, initials: name.slice(0, 2) }));
  const things = Array.from({ length: 500 }, (_, i) => ({
    id: `t${i}`, referenceNumber: 1000 + i, title: `Thing ${i} follow up on the launch checklist`,
    creator: people[i % 3], owner: people[(i + 1) % 3], assignee: people[(i + 2) % 3],
    acknowledgement: "caught", workStatus: "not_started", ownerImportance: lanes[i % 3], personalPace: lanes[(i + 1) % 3],
    dueAt: i % 5 === 0 ? null : new Date(Date.UTC(2026, 11, 1) + i * 3_600_000).toISOString(), dueHasTime: i % 2 === 0,
    context: "work", listId: null, listName: null, starred: false, cancelledAt: null, sortedAt: null, caughtAt: null,
    updatedAt: "2026-12-01T00:00:00.000Z",
  }));
  const split = { now: things.slice(0, 150), next: things.slice(150, 300), later: things.slice(300, 420), theirs: things.slice(420) };
  const now = new Date(Date.UTC(2026, 11, 7, 6));
  const median = (fn) => {
    fn();
    const xs = Array.from({ length: 20 }, () => { const s = performance.now(); fn(); return performance.now() - s; }).sort((a, b) => a - b);
    return Number(xs[10].toFixed(2));
  };
  const measured = {
    applyCourtViewMs: median(() => applyCourtView(split, { ...DEFAULT_COURT_FILTERS, due: "this_week" }, "launch", "due", now)),
    filterSearchMs: median(() => filterCourtThings(things, DEFAULT_COURT_FILTERS, "Priya", now)),
    sortByDueMs: median(() => sortCourtThings(things, "due")),
  };
  // Recorded only. Bundle size, route change, mobile cold start and jank need a production build or a
  // device (XC-PERF-002 and XC-PERF-007, manual checklist 07).
  t.diagnostic(`XC-PERF-001 measured (median of 20, 500 Things): ${JSON.stringify(measured)}`);
  console.log(`XC-PERF-001 measured (median of 20, 500 Things): ${JSON.stringify(measured)}`);
  for (const v of Object.values(measured)) assert.ok(Number.isFinite(v) && v >= 0);
});
