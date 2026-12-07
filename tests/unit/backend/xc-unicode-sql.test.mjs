// Catalogue 07 §5 (TEXT), §6 (INJ-012), §12 (DBL-007) and S4 (SQL-018): text round trips through the
// real RPCs. In-memory PGlite only (tests/support/supabase-rls-harness.mjs).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";

let h, asha, bina;
const errorOf = (r) => (r.ok ? "" : String(r.error?.message ?? r.error));

const SAMPLES = {
  emojiZwj: "Ship it 👩🏽‍💻🧑‍🤝‍🧑 🇮🇳",
  hindi: "किराया भरना है — कल सुबह",
  telugu: "అద్దె చెల్లించాలి రేపు ఉదయం",
  tamil: "வாடகை செலுத்த வேண்டும்",
  arabic: "دفع الإيجار غدا",
  hebrew: "לשלם שכר דירה",
  mixed: "Call Priya ప్రియ about دفع at 5pm 📞",
  longWord: "x".repeat(300),
  html: "<img src=x onerror=alert(1)><script>alert(1)</script>",
  sql: "'); DROP TABLE things; --",
  zwInside: "Pri​ya‍",
};
const INVISIBLE = ["​", "‌‍", "﻿", "⁠", " ​ "];

before(async () => {
  h = await createHarness();
  asha = await h.createUser("Asha Unicode", { phone: "+919000000801" });
  bina = await h.createUser("Bina Unicode", { phone: "+919000000802" });
});
after(async () => {
  await h?.close();
});

const createThing = (who, title) => h.asUser(who.id, (s) => s.one("SELECT id, title FROM public.create_thing($1)", [title]));

test("XC-TEXT-001: Thing titles in every script round-trip byte-for-byte through create_thing", async () => {
  for (const [name, title] of Object.entries(SAMPLES)) {
    const row = await createThing(asha, title);
    assert.equal(row.title, title, name);
    const read = await h.asUser(asha.id, (s) => s.value("SELECT title FROM public.things WHERE id = $1", [row.id]));
    assert.equal(read, title, `${name} read back`);
    assert.equal(Buffer.from(read).equals(Buffer.from(title)), true, `${name} bytes`);
  }
});

test("XC-INJ-012: a title that looks like SQL is stored verbatim and nothing else changes", async () => {
  const before = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.things"));
  const row = await createThing(asha, SAMPLES.sql);
  assert.equal(row.title, SAMPLES.sql);
  const afterCount = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.things"));
  assert.equal(afterCount, before + 1);
});

test("XC-TEXT-002: List names and descriptions, Bucket names and chat messages round-trip in every script", async () => {
  for (const [name, text] of Object.entries(SAMPLES)) {
    if (name === "longWord") continue;
    const list = await h.asUser(asha.id, (s) =>
      s.one("SELECT id, name, description FROM public.create_list($1, 'work'::context_kind, $2, NULL)", [text, text]),
    );
    assert.equal(list.name, text.trim(), `${name} list name`);
    assert.equal(list.description, text, `${name} list description`);
    const bucket = await h.asUser(asha.id, (s) => s.one("SELECT name FROM public.create_bucket($1, 'work'::context_kind)", [text]));
    assert.equal(bucket.name.trim(), text.trim(), `${name} bucket name`);
    const msg = await h.asUser(asha.id, (s) =>
      s.value("INSERT INTO public.list_messages (list_id, author_profile_id, body) VALUES ($1, auth.uid(), $2) RETURNING body", [list.id, text]),
    );
    assert.equal(msg, text, `${name} chat message`);
  }
});

test("XC-TEXT-003: description limits count characters, not bytes (500 Telugu characters fit, 501 do not)", async () => {
  const telugu500 = "తె".repeat(250); // 500 code points, 1,500 UTF-8 bytes
  assert.equal([...telugu500].length, 500);
  const ok = await h.probe({ user: asha.id }, (s) => s.one("SELECT id FROM public.create_list_v2($1, 'work'::context_kind, $2)", ["Telugu", telugu500]));
  assert.equal(ok.ok, true, errorOf(ok));
  const tooLong = await h.probe({ user: asha.id }, (s) => s.one("SELECT id FROM public.create_list_v2($1, 'work'::context_kind, $2)", ["Telugu", telugu500 + "ఆ"]));
  assert.equal(tooLong.ok, false);
  assert.match(errorOf(tooLong), /description is too long/);
});

for (const invisible of INVISIBLE) {
  const label = [...invisible].map((c) => "U+" + c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")).join(" ");
  test(`XC-TEXT-004: a List name made only of invisible characters ${label} is refused like an empty name`, async () => {
    const r = await h.probe({ user: asha.id }, (s) => s.one("SELECT id FROM public.create_list($1, 'work'::context_kind, NULL, NULL)", [invisible]));
    assert.equal(r.ok, false, `create_list accepted the invisible name ${label}`);
  });
}

test("XC-TEXT-004: a Thing title made only of zero-width characters is refused", async () => {
  const r = await h.probe({ user: asha.id }, (s) => s.one("SELECT id FROM public.create_thing($1)", ["​​"]));
  assert.equal(r.ok, false, "create_thing accepted an invisible title");
});

test("XC-TEXT-004: a Bucket name made only of zero-width characters is refused", async () => {
  const r = await h.probe({ user: asha.id }, (s) => s.one("SELECT id FROM public.create_bucket($1, 'work'::context_kind)", ["​"]));
  assert.equal(r.ok, false, "create_bucket accepted an invisible name");
});

test("XC-TEXT-004: plain empty and space-only names are refused (control)", async () => {
  for (const empty of ["", "   "]) {
    const r = await h.probe({ user: asha.id }, (s) => s.one("SELECT id FROM public.create_list($1, 'work'::context_kind, NULL, NULL)", [empty]));
    assert.equal(r.ok, false, JSON.stringify(empty));
  }
});

test("XC-TEXT-005: zero-width characters between visible letters are kept, not stripped", async () => {
  const row = await createThing(asha, SAMPLES.zwInside);
  assert.equal(row.title, SAMPLES.zwInside);
});

test("XC-SQL-018: create_list_v2 trims the name, refuses an empty one and uses the active context", async () => {
  const row = await h.asUser(bina.id, (s) => s.one("SELECT name, context FROM public.create_list_v2($1, NULL, NULL)", ["  Spaced name  "]));
  assert.equal(row.name, "Spaced name");
  assert.ok(["work", "home"].includes(row.context));
  const empty = await h.probe({ user: bina.id }, (s) => s.one("SELECT id FROM public.create_list_v2($1, NULL, NULL)", ["  "]));
  assert.match(errorOf(empty), /a List needs a name/);
  const anon = await h.probe("anon", (s) => s.one("SELECT id FROM public.create_list_v2($1, NULL, NULL)", ["x"]));
  assert.equal(anon.ok, false);
});

test("XC-DBL-007: two identical create_thing calls make two Things (no server idempotency key today)", async () => {
  const title = "Double tap " + Date.now();
  await createThing(bina, title);
  await createThing(bina, title);
  const n = await h.asUser(bina.id, (s) => s.value("SELECT count(*)::int FROM public.things WHERE title = $1", [title]));
  assert.equal(n, 2, "records current behaviour; the client guard is the only protection (decision needed)");
});
