// Catalogue 05, section J (build and migration checks BUILD-007 to BUILD-010).
// BUILD-007..009 read the SQL source only; BUILD-010 re-applies the UAT-lag migrations on the PGLite replay
// (inside a rolled-back transaction, never against a hosted database).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createHarness } from "./_fixtures.mjs";

const dir = new URL("../../../supabase/migrations/", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const source = (f) => readFileSync(new URL(f, dir), "utf8");
/** Files UAT may lag on: everything from 14 Oct 2026 (runbook "apply single file to UAT"). */
const UAT_LAG_FROM = "20261014";
const lagFiles = files.filter((f) => f.slice(0, 8) >= UAT_LAG_FROM);
/** Destructive statements a reviewer has signed off (file:line). Empty until someone reviews them. */
const REVIEWED_DESTRUCTIVE = new Set([]);

/** Splits SQL into top-level statements with their 1-based start line, blanking comments and skipping dollar-quoted bodies. */
function statements(sql) {
  const out = [];
  let i = 0;
  let buf = "";
  let first = -1; // offset of the statement's first non-blank character
  const lineAt = (pos) => sql.slice(0, pos).split("\n").length;
  const add = (text, pos) => {
    if (first === -1 && text.trim()) first = pos;
    buf += text;
  };
  const flush = () => {
    if (buf.trim()) out.push({ text: buf.trim().replace(/\s+/g, " "), line: lineAt(first) });
    buf = "";
    first = -1;
  };
  while (i < sql.length) {
    const rest = sql.slice(i, i + 64);
    if (rest.startsWith("--")) {
      const nl = sql.indexOf("\n", i);
      i = nl === -1 ? sql.length : nl;
      continue;
    }
    if (rest.startsWith("/*")) {
      const end = sql.indexOf("*/", i + 2);
      i = end === -1 ? sql.length : end + 2;
      continue;
    }
    const tag = rest.match(/^\$[A-Za-z_]*\$/);
    if (tag) {
      const end = sql.indexOf(tag[0], i + tag[0].length);
      add(" $body$ ", i);
      i = end === -1 ? sql.length : end + tag[0].length;
      continue;
    }
    if (sql[i] === "'") {
      let j = i + 1;
      while (j < sql.length && !(sql[j] === "'" && sql[j + 1] !== "'")) j += sql[j] === "'" ? 2 : 1;
      add(sql.slice(i, j + 1), i);
      i = j + 1;
      continue;
    }
    if (sql[i] === ";") {
      flush();
      i += 1;
      continue;
    }
    add(sql[i], i);
    i += 1;
  }
  flush();
  return out;
}

function toleranceProblems(file) {
  const problems = [];
  const stmts = statements(source(file));
  const droppedPolicies = new Set();
  const droppedTriggers = new Set();
  const droppedConstraints = new Set();
  const norm = (s) => s.replace(/"/g, "").toLowerCase();
  for (const { text, line } of stmts) {
    const at = `${file}:${line}`;
    let m;
    if (/^DO\b/i.test(text)) continue; // DO blocks carry their own catalogue checks
    if ((m = text.match(/^DROP POLICY IF EXISTS ("[^"]+"|\S+) ON (\S+)/i))) droppedPolicies.add(norm(`${m[1]}@${m[2]}`));
    if ((m = text.match(/^DROP TRIGGER IF EXISTS (\S+) ON (\S+)/i))) droppedTriggers.add(norm(`${m[1]}@${m[2]}`));
    if ((m = text.match(/^ALTER TABLE (?:ONLY )?(\S+) DROP CONSTRAINT IF EXISTS (\S+)/i))) droppedConstraints.add(norm(`${m[2]}@${m[1]}`));
    if (/^CREATE TABLE (?!IF NOT EXISTS)/i.test(text)) problems.push(`${at} CREATE TABLE without IF NOT EXISTS`);
    if (/^CREATE (UNIQUE )?INDEX (?!IF NOT EXISTS)/i.test(text)) problems.push(`${at} CREATE INDEX without IF NOT EXISTS`);
    if (/^CREATE TYPE /i.test(text)) problems.push(`${at} CREATE TYPE outside a guarded DO block`);
    if (/^CREATE FUNCTION /i.test(text)) problems.push(`${at} CREATE FUNCTION without OR REPLACE`);
    if (/^ALTER PUBLICATION \S+ ADD TABLE/i.test(text)) problems.push(`${at} ALTER PUBLICATION ADD TABLE without a membership check`);
    if (/^ALTER TABLE .* ADD COLUMN (?!IF NOT EXISTS)/i.test(text)) problems.push(`${at} ADD COLUMN without IF NOT EXISTS`);
    if ((m = text.match(/^CREATE POLICY ("[^"]+"|\S+) ON (\S+)/i)) && !droppedPolicies.has(norm(`${m[1]}@${m[2]}`))) problems.push(`${at} CREATE POLICY ${m[1]} without DROP POLICY IF EXISTS`);
    if ((m = text.match(/^CREATE TRIGGER (\S+) .*? ON (\S+)/i)) && !droppedTriggers.has(norm(`${m[1]}@${m[2]}`))) problems.push(`${at} CREATE TRIGGER ${m[1]} without DROP TRIGGER IF EXISTS`);
    if ((m = text.match(/^ALTER TABLE (?:ONLY )?(\S+) ADD CONSTRAINT (\S+)/i)) && !droppedConstraints.has(norm(`${m[2]}@${m[1]}`))) problems.push(`${at} ADD CONSTRAINT ${m[2]} without DROP CONSTRAINT IF EXISTS`);
  }
  return problems;
}

test("BUILD-007: every migration UAT may lag on is schema-tolerant (re-runnable guards on tables, indexes, policies, triggers, publication)", () => {
  assert.ok(lagFiles.length >= 10, "the UAT-lag window has files");
  const problems = lagFiles.flatMap(toleranceProblems);
  assert.deepEqual(problems, []);
});

test("BUILD-007: the lint itself flags an unguarded statement and accepts guarded ones", () => {
  const bad = statements("CREATE TABLE public.t (id int);\nCREATE POLICY \"p\" ON public.t FOR SELECT USING (true);");
  const good = statements("CREATE TABLE IF NOT EXISTS public.t (id int);\nDROP POLICY IF EXISTS \"p\" ON public.t;\nCREATE POLICY \"p\" ON public.t USING (true);\nDO $$ BEGIN ALTER PUBLICATION x ADD TABLE public.t; END $$;");
  assert.equal(bad.length, 2);
  assert.equal(bad[1].line, 2);
  assert.equal(good.length, 4);
  assert.match(good[3].text, /^DO \$body\$/);
});

test("BUILD-008: no migration truncates, deletes without WHERE or drops a table without review", () => {
  const problems = [];
  for (const file of files) {
    for (const { text, line } of statements(source(file))) {
      const at = `${file}:${line}`;
      if (REVIEWED_DESTRUCTIVE.has(at)) continue;
      if (/^TRUNCATE\b/i.test(text)) problems.push(`${at} TRUNCATE`);
      if (/^DELETE FROM\b/i.test(text) && !/\bWHERE\b/i.test(text)) problems.push(`${at} DELETE without WHERE`);
      if (/^DROP TABLE\b/i.test(text)) problems.push(`${at} ${text.slice(0, 60)}`);
    }
  }
  assert.deepEqual(problems, []);
});

test("BUILD-009: no migration opens or commits its own transaction", () => {
  const problems = [];
  for (const file of files) {
    for (const { text, line } of statements(source(file))) {
      if (/^(BEGIN|COMMIT|START TRANSACTION|ROLLBACK)( TRANSACTION| WORK)?$/i.test(text)) problems.push(`${file}:${line} ${text}`);
    }
  }
  assert.deepEqual(problems, []);
});

let h;
after(async () => h?.close());

test("BUILD-010: every migration UAT may lag on applies a second time on top of the full replay", async () => {
  h = await createHarness();
  const failures = [];
  for (const file of lagFiles) {
    // Strip a file's own BEGIN/COMMIT (BUILD-009 reports those) so the re-run stays inside the rolled-back probe.
    const sql = source(file)
      .replace(/^CREATE EXTENSION IF NOT EXISTS (pg_net|pg_cron)\b.*$/gm, "")
      .replace(/^\s*(BEGIN|COMMIT)\s*;\s*$/gim, "");
    const r = await h.probe("admin", (s) => s.exec(sql));
    if (!r.ok) failures.push(`${file}: ${r.error.message}`);
  }
  assert.deepEqual(failures, []);
});
