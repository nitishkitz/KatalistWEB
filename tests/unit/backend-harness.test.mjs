// Proves the shared backend harness works: migrations applied, hosted grants, JWT claims, storage probes.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../support/supabase-rls-harness.mjs";

let h;
let asha;
let bala;
before(async () => {
  h = await createHarness();
  asha = await h.createUser("Asha Harness", { phone: "+919000000201" });
  bala = await h.createUser("Bala Harness");
});
after(async () => {
  await h?.close();
});

test("harness: the signup trigger created a profile and a user actor", async () => {
  assert.ok(asha.actorId, "actor row exists");
  const name = await h.asUser(asha.id, (s) => s.value("SELECT display_name FROM public.profiles WHERE id = auth.uid()"));
  assert.equal(name, "Asha Harness");
});

test("harness: auth.uid() reads the request.jwt.claims JSON form as well as claim.sub", async () => {
  const viaJson = await h.asAdmin(async (s) => {
    await s.query("SELECT set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: bala.id, role: "authenticated" })]);
    return s.value("SELECT auth.uid()::text");
  });
  assert.equal(viaJson, bala.id);
  assert.equal(await h.asAnon((s) => s.value("SELECT auth.uid()")), null);
});

test("harness: an allowed write succeeds (owner updates own profile)", async () => {
  const res = await h.asUser(asha.id, (s) => s.run("UPDATE public.profiles SET occupation = 'Tester' WHERE id = $1", [asha.id]));
  assert.equal(res.affectedRows, 1);
});

test("harness: a denied write is refused (B cannot update A's profile; anon cannot read things)", async () => {
  const res = await h.asUser(bala.id, (s) => s.run("UPDATE public.profiles SET occupation = 'Hacked' WHERE id = $1", [asha.id]));
  assert.equal(res.affectedRows, 0, "RLS hides the row");
  const anon = await h.probe("anon", (s) => s.query("SELECT 1 FROM public.things LIMIT 1"));
  assert.ok(anon.ok ? anon.result.length === 0 : true, "anon sees nothing");
  const rpc = await h.probe("anon", (s) => s.query("SELECT public.create_bucket('x','work')"));
  assert.equal(rpc.ok, false, "anon cannot execute RPCs");
  assert.match(rpc.error.message, /permission denied/);
});

test("harness: probe always rolls back", async () => {
  await h.probe({ user: asha.id }, (s) => s.query("SELECT public.create_bucket('Probe bucket','work')"));
  const n = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.buckets WHERE name = 'Probe bucket'"));
  assert.equal(n, 0);
});

test("harness: storage.access reports per-operation results for a bucket + path", async () => {
  const own = await h.storage.access({ user: asha.id }, "avatars", `${asha.id}/avatar.png`);
  assert.deepEqual(own, { read: true, insert: true, update: true, delete: true });
  const other = await h.storage.access({ user: bala.id }, "avatars", `${asha.id}/avatar.png`, { owner: asha.id });
  assert.equal(other.read, true, "avatars are public");
  assert.equal(other.insert, false);
  assert.equal(other.update, false);
  assert.equal(other.delete, false);
});
