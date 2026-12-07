// Catalogue 03 · TEAM-009: who may see whose online state on the Team
// presence channel. Realtime Authorization for a private channel checks
// SELECT (join / receive presence) and INSERT (track) on realtime.messages with
// extension = 'presence' for realtime.topic(). The web client opens
// presence:team without `private: true` (see presence-catalogue03.test.mjs), so
// today no policy is consulted at all. Run against the migrated PGlite harness.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";
import { connect, errorOf } from "../../support/collab-seed.mjs";

let h, asha, bala, outsider;

before(async () => {
  h = await createHarness();
  asha = await h.createUser("Asha Presence");
  bala = await h.createUser("Bala Presence");
  outsider = await h.createUser("Otto Presence");
  await connect(h, asha, bala);
});
after(async () => {
  await h?.close();
});

const TOPIC = "presence:team";
const asTopic = (topic, sql, params) => async (s) => {
  await s.query("SELECT set_config('realtime.topic', $1, true)", [topic]);
  return s.run(sql, params);
};
const track = (topic, key) => asTopic(topic, "INSERT INTO realtime.messages (topic, extension, event, payload) VALUES ($1, 'presence', 'track', $2::jsonb)", [topic, JSON.stringify({ key })]);
const readPresence = (topic) => asTopic(topic, "SELECT payload FROM realtime.messages WHERE extension = 'presence'");
const seedBalaOnline = (s) => s.query("INSERT INTO realtime.messages (topic, extension, event, payload) VALUES ($1, 'presence', 'track', $2::jsonb)", [TOPIC, JSON.stringify({ key: bala.id })]);

test("TEAM-009: Realtime authorization has a presence policy on realtime.messages, so presence is gated rather than app-wide (B-S15)", async () => {
  const policies = await h.asAdmin((s) => s.query(
    "SELECT policyname, cmd, coalesce(qual, '') AS qual, coalesce(with_check, '') AS with_check FROM pg_policies WHERE schemaname = 'realtime' AND tablename = 'messages'",
  ));
  const presence = policies.filter((p) => /presence/i.test(`${p.policyname} ${p.qual} ${p.with_check}`));
  assert.ok(presence.length > 0, `no realtime.messages policy covers presence; existing policies: ${policies.map((p) => p.policyname).join(", ") || "none"}`);
});

test("TEAM-009: a signed-in user with no connections cannot track presence on presence:team", async () => {
  const r = await h.probe({ user: outsider.id }, track(TOPIC, outsider.id));
  assert.equal(r.ok, false, "an unconnected user could track presence");
  assert.match(errorOf(r), /row-level security/);
});

test("TEAM-009: a user who is not connected to Bala cannot read Bala's online state", async () => {
  const r = await h.probe({ user: outsider.id }, readPresence(TOPIC), { seed: seedBalaOnline });
  assert.equal(r.ok, true, errorOf(r));
  assert.equal(r.result.rows.length, 0, "an unconnected user can read Bala's presence");
});

test("TEAM-009: nobody can track presence under someone else's key (no spoofing)", async () => {
  const r = await h.probe({ user: asha.id }, track(TOPIC, bala.id));
  assert.equal(r.ok, false, "Asha could publish presence keyed as Bala");
});

test("TEAM-009: anon cannot join or track the presence channel", async () => {
  const sent = await h.probe("anon", track(TOPIC, bala.id));
  assert.equal(sent.ok, false);
  const read = await h.probe("anon", readPresence(TOPIC), { seed: seedBalaOnline });
  assert.equal(read.result?.rows.length ?? 0, 0);
});
