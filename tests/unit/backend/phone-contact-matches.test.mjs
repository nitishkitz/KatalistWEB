// Phone-contact discovery (20261208200000_phone_contact_matches.sql).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { connect, createHarness, errorOf } from "./_fixtures.mjs";

let h;
before(async () => {
  h = await createHarness();
});
after(async () => h?.close());

const sync = (u, phones) => h.asUser(u.id, (s) => s.value("SELECT public.sync_phone_contacts($1::text[])", [phones]));
const matches = (u) => h.asUser(u.id, (s) => s.query("SELECT * FROM public.list_contact_matches()"));

test("CSYNC-001: numbers in any format match verified phones; only matches are kept, never the numbers", async () => {
  const me = await h.createUser("CS1 Me", { phone: "+919800000101" });
  const ravi = await h.createUser("CS1 Ravi", { phone: "+919800000102" });
  const priya = await h.createUser("CS1 Priya", { phone: "+919800000103" });
  await h.createUser("CS1 Stranger", { phone: "+919800000104" });
  const n = await sync(me, ["98000 00102", "+91 98000-00103", "+919800000101", "12345", "+919899999999"]);
  assert.equal(n, 2, "Ravi and Priya; self and unknown numbers are not matched");
  const rows = await matches(me);
  assert.deepEqual(rows.map((r) => r.profile_id).sort(), [ravi.id, priya.id].sort());
  assert.ok(rows.every((r) => r.state === "none"));
  const stored = await h.asAdmin((s) => s.query("SELECT column_name FROM information_schema.columns WHERE table_name IN ('contact_matches','contact_syncs')"));
  assert.ok(!stored.some((c) => /phone/.test(c.column_name)), "no phone column is stored");
});

test("CSYNC-002: a new sync replaces the old matches; the state follows requests and connections", async () => {
  const me = await h.createUser("CS2 Me", { phone: "+919800000201" });
  const a = await h.createUser("CS2 A", { phone: "+919800000202" });
  const b = await h.createUser("CS2 B", { phone: "+919800000203" });
  await sync(me, ["+919800000202", "+919800000203"]);
  await connect(h, me, a);
  await h.asUser(me.id, (s) => s.query("SELECT send_contact_request($1)", [b.id]));
  const states = Object.fromEntries((await matches(me)).map((r) => [r.profile_id, r.state]));
  assert.equal(states[a.id], "connected");
  assert.equal(states[b.id], "pending_out");
  const theirs = await h.asUser(b.id, (s) => s.one("SELECT * FROM public.find_person_for_connect($1)", ["+919800000201"]));
  assert.equal(theirs.state, "pending_in", "the other person must still approve");
  await sync(me, ["+919800000202"]);
  assert.deepEqual((await matches(me)).map((r) => r.profile_id), [a.id]);
});

test("CSYNC-003: each person sees only their own matches; blocked people are never matched or listed", async () => {
  const me = await h.createUser("CS3 Me", { phone: "+919800000301" });
  const other = await h.createUser("CS3 Other", { phone: "+919800000302" });
  const blocked = await h.createUser("CS3 Blocked", { phone: "+919800000303" });
  await sync(me, ["+919800000302"]);
  assert.equal((await matches(other)).length, 0);
  assert.equal((await h.asUser(other.id, (s) => s.query("SELECT * FROM public.contact_matches"))).length, 0);
  await h.asUser(me.id, (s) => s.query("SELECT block_contact($1)", [blocked.id]));
  assert.equal(await sync(me, ["+919800000302", "+919800000303"]), 1);
});

test("CSYNC-004: more than 5,000 numbers or more than 10 syncs a day are refused; anon cannot call it", async () => {
  const me = await h.createUser("CS4 Me", { phone: "+919800000401" });
  const big = Array.from({ length: 5001 }, (_, i) => `+9198${String(i).padStart(8, "0")}`);
  const tooMany = await h.probe({ user: me.id }, (s) => s.value("SELECT public.sync_phone_contacts($1::text[])", [big]));
  assert.match(errorOf(tooMany), /Too many contacts/);
  for (let i = 0; i < 10; i += 1) await sync(me, []);
  const limited = await h.probe({ user: me.id }, (s) => s.value("SELECT public.sync_phone_contacts($1::text[])", [[]]));
  assert.match(errorOf(limited), /many times today/);
  const anon = await h.probe("anon", (s) => s.value("SELECT public.sync_phone_contacts($1::text[])", [[]]));
  assert.equal(anon.ok, false);
});
