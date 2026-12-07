// Catalogue 03 (calls, call rooms and realtime channel authorization) backend-sql rows, run against the migrated PGlite harness.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness, randomUuid } from "../../support/supabase-rls-harness.mjs";
import { addMember, connect, createList, errorOf } from "../../support/collab-seed.mjs";

let h, asha, bala, chitra, dev, outsider;
let L, dm, group;

before(async () => {
  h = await createHarness();
  asha = await h.createUser("Asha Calls");
  bala = await h.createUser("Bala Calls");
  chitra = await h.createUser("Chitra Calls");
  dev = await h.createUser("Dev Calls");
  outsider = await h.createUser("Otto Calls");
  await connect(h, asha, bala);
  await connect(h, asha, chitra);
  L = await createList(h, asha, "Call List");
  await addMember(h, L, bala, "collaborator", asha.id);
  await addMember(h, L, dev, "view_only", asha.id);
  dm = await h.asUser(asha.id, (s) => s.value("SELECT (get_or_create_dm($1, 'work')).id", [bala.id]));
  group = await h.asUser(asha.id, (s) => s.value("SELECT (create_group('Call group', ARRAY[$1, $2]::uuid[], 'work')).id", [bala.id, chitra.id]));
});
after(async () => {
  await h?.close();
});

const ring = (s, listId, recipients) => s.value("SELECT ring_call($1, $2::uuid[], 'video')", [listId, recipients]);

// ── ring_call ───────────────────────────────────────────────────────────────
test("CALL-009: an outsider cannot ring a conversation ('conversation not found')", async () => {
  const r = await h.probe({ user: outsider.id }, (s) => ring(s, L, [asha.id]));
  assert.match(errorOf(r), /conversation not found/);
});

test("CALL-009: more than 50 recipients are refused", async () => {
  const many = Array.from({ length: 51 }, () => randomUuid());
  const r = await h.probe({ user: asha.id }, (s) => ring(s, L, many));
  assert.match(errorOf(r), /too many people to ring at once/);
});

test("CALL-009: recipients are filtered (self, non-party, blocked) and the caller comes from the session", async () => {
  const r = await h.probe({ user: bala.id }, async (s) => {
    const rung = await ring(s, L, [bala.id, asha.id, dev.id, outsider.id]);
    await s.exec("RESET ROLE");
    const rows = await s.query("SELECT caller_profile_id, recipient_profile_id, extract(epoch FROM expires_at - created_at)::int AS ttl FROM public.call_rings WHERE list_id = $1", [L]);
    return { rung, rows };
  }, { seed: (s) => s.query("INSERT INTO katalist_priv.connection_blocks (blocker_profile_id, blocked_profile_id) VALUES ($1, $2)", [dev.id, bala.id]) });
  assert.equal(r.ok, true, errorOf(r));
  assert.deepEqual(r.result.rung, [asha.id], "only Asha may be rung: self, the outsider and the blocked member are dropped");
  assert.equal(r.result.rows.length, 1);
  assert.equal(r.result.rows[0].caller_profile_id, bala.id);
  assert.equal(r.result.rows[0].ttl, 60, "rings expire after 60 s");
});

test("CALL-009: in a DM, an unconnected pair is not rung", async () => {
  const r = await h.probe({ user: asha.id }, (s) => ring(s, dm, [bala.id]), {
    seed: (s) => s.query("DELETE FROM katalist_priv.team_connections WHERE profile_a_id = least($1::uuid, $2::uuid) AND profile_b_id = greatest($1::uuid, $2::uuid)", [asha.id, bala.id]),
  });
  assert.deepEqual(r.result, [], errorOf(r));
});

test("CALL-009: each recipient sees only their own rings", async () => {
  await h.asUser(asha.id, (s) => ring(s, group, [bala.id, chitra.id]));
  const forBala = await h.asUser(bala.id, (s) => s.query("SELECT recipient_profile_id FROM public.call_rings WHERE list_id = $1", [group]));
  assert.deepEqual(forBala.map((r) => r.recipient_profile_id), [bala.id]);
  const forOutsider = await h.asUser(outsider.id, (s) => s.query("SELECT 1 FROM public.call_rings WHERE list_id = $1", [group]));
  assert.equal(forOutsider.length, 0);
});

test("CALL-011: a caller ringing the same conversation many times in a minute is rate-limited", async () => {
  const r = await h.probe({ user: asha.id }, async (s) => {
    let refused = 0;
    let delivered = 0;
    for (let i = 0; i < 12; i++) {
      await s.exec("SAVEPOINT r");
      try {
        const rung = await ring(s, L, [bala.id]);
        if (rung.length > 0) delivered++;
        else refused++;
        await s.exec("RELEASE SAVEPOINT r");
      } catch {
        refused++;
        await s.exec("ROLLBACK TO SAVEPOINT r");
      }
    }
    return { refused, delivered };
  });
  assert.equal(r.ok, true, errorOf(r));
  assert.ok(r.result.refused > 0, `12 rings in a row were all delivered (${JSON.stringify(r.result)})`);
});

// ── Call room realtime authorization ────────────────────────────────────────
const asTopic = (topic, sql) => async (s) => {
  await s.query("SELECT set_config('realtime.topic', $1, true)", [topic]);
  return s.run(sql);
};
const join = (topic) => asTopic(topic, "SELECT 1 FROM realtime.messages LIMIT 1");
const send = (topic) => asTopic(topic, `INSERT INTO realtime.messages (topic, extension, event, payload) VALUES ('${topic}', 'broadcast', 'signal', '{}'::jsonb)`);

test("CALL-023: a non-party cannot send on or read the private call:<listId> channel", async () => {
  const sent = await h.probe({ user: outsider.id }, send(`call:${L}`));
  assert.match(errorOf(sent), /row-level security/);
  const read = await h.probe({ user: outsider.id }, join(`call:${L}`), {
    seed: (s) => s.query(`INSERT INTO realtime.messages (topic, payload) VALUES ('call:${L}', '{}')`),
  });
  assert.equal(read.result?.rows.length ?? 0, 0);
});

test("CALL-023: a party can send on and read the call channel", async () => {
  const sent = await h.probe({ user: bala.id }, send(`call:${L}`));
  assert.equal(sent.ok, true, errorOf(sent));
  const read = await h.probe({ user: bala.id }, join(`call:${L}`), {
    seed: (s) => s.query(`INSERT INTO realtime.messages (topic, payload) VALUES ('call:${L}', '{}')`),
  });
  assert.equal(read.result.rows.length, 1);
});

test("CALL-023: a malformed call topic is refused even for a party", async () => {
  const r = await h.probe({ user: bala.id }, send(`call:${L}:extra`));
  assert.equal(r.ok, false);
});

test("CALL-024: a group member on the other side of a block cannot join the group's call room", async () => {
  const r = await h.probe({ user: chitra.id }, send(`call:${group}`), {
    seed: (s) => s.query("INSERT INTO katalist_priv.connection_blocks (blocker_profile_id, blocked_profile_id) VALUES ($1, $2)", [asha.id, chitra.id]),
  });
  assert.equal(r.ok, false, "in_call_room should check blocks");
});

test("CALL-024: an archived conversation's call room is closed", async () => {
  const r = await h.probe({ user: bala.id }, send(`call:${group}`), {
    seed: (s) => s.query("UPDATE public.lists SET archived_at = now() WHERE id = $1", [group]),
  });
  assert.equal(r.ok, false, "in_call_room should check archive state");
});

test("RT-012: a private list-chat:<listId> channel admits List viewers only", async () => {
  const outsiderSend = await h.probe({ user: outsider.id }, send(`list-chat:${L}`));
  assert.equal(outsiderSend.ok, false, "a non-viewer can broadcast 'changed'");
  const memberSend = await h.probe({ user: bala.id }, send(`list-chat:${L}`));
  assert.equal(memberSend.ok, true, `a List viewer should be able to broadcast on list-chat: ${errorOf(memberSend)}`);
});
