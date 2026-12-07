// Step 2d of the 7 Dec 2026 review: atomic Catch, device-token sign-out, date-only dues, List read state.
import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import { replayMigrations, actAs, createUser } from "../support/supabase-replay.mjs";

const OWNER = "93000000-0000-4000-8000-000000000001";
const HOLDER = "93000000-0000-4000-8000-000000000002";
const OUTSIDER = "93000000-0000-4000-8000-000000000003";
let db;
const one = async (sql, args) => (await db.query(sql, args)).rows[0];

async function connect(a, b) {
  await actAs(db, a);
  const id = (await one("SELECT (send_contact_request($1)).id", [b])).id;
  await actAs(db, b);
  await db.query("SELECT respond_contact_request($1, true)", [id]);
}
async function toss(key, title, pace = "normal") {
  await actAs(db, OWNER);
  const r = await one("SELECT coey_create_things($1, $2::jsonb) r", [key, JSON.stringify([{ title, text_raw: title, mode: "work", holder_profile_id: HOLDER, pace }])]);
  return r.r.things[0].thing_id;
}
const thing = async (id) => { await db.exec("RESET ROLE"); return one("SELECT acknowledgement::text ack, work_status::text ws FROM things WHERE id = $1", [id]); };

before(async () => {
  ({ db } = await replayMigrations());
  for (const [id, name] of [[OWNER, "Owner Rao"], [HOLDER, "Holder Das"], [OUTSIDER, "Out Sider"]]) await createUser(db, { id, name });
  await connect(OWNER, HOLDER);
});
after(async () => db?.close());

test("catch_and_start catches and starts in one call; the default pace is the owner's importance", async () => {
  const id = await toss("review-2d-catch-1", "Send the deck", "urgent");
  await actAs(db, HOLDER);
  await db.query("SELECT catch_and_start($1)", [id]);
  const t = await thing(id);
  assert.equal(t.ws, "under_progress");
  assert.notEqual(t.ack, "waiting_for_catch");
  // Same result as the two-call path's catch_thing(NULL): the personal lane follows the owner.
  const viaTwoCalls = await toss("review-2d-catch-2", "Send the deck again", "urgent");
  await actAs(db, HOLDER);
  await db.query("SELECT catch_thing($1, NULL)", [viaTwoCalls]);
  const lane = async (tid) => { await db.exec("RESET ROLE"); return (await db.query("SELECT to_jsonb(t) j FROM things t WHERE id = $1", [tid])).rows[0].j; };
  const [a, b] = [await lane(id), await lane(viaTwoCalls)];
  for (const k of Object.keys(a).filter((k) => /pace|lane|importance/.test(k))) assert.deepEqual(a[k], b[k], k);
});

test("catch_and_start refuses someone who cannot see the Thing and changes nothing", async () => {
  const id = await toss("review-2d-catch-3", "Private work");
  await actAs(db, OUTSIDER);
  await assert.rejects(db.query("SELECT catch_and_start($1)", [id]));
  assert.equal((await thing(id)).ws, "not_started");
});

test("a signed-in user can delete only their own device tokens", async () => {
  await actAs(db, OWNER);
  await db.query("INSERT INTO device_tokens (profile_id, token) VALUES ($1, 'owner-token')", [OWNER]);
  await actAs(db, HOLDER);
  await db.query("INSERT INTO device_tokens (profile_id, token) VALUES ($1, 'holder-token')", [HOLDER]);
  const removedOther = await db.query("DELETE FROM device_tokens WHERE token = 'owner-token' RETURNING id");
  assert.equal(removedOther.rows.length, 0, "another profile's token is untouched");
  const removedOwn = await db.query("DELETE FROM device_tokens WHERE token = 'holder-token' RETURNING id");
  assert.equal(removedOwn.rows.length, 1);
  await db.exec("RESET ROLE");
  assert.deepEqual((await db.query("SELECT token FROM device_tokens ORDER BY token")).rows, [{ token: "owner-token" }]);
});

test("a date-only due is 'due soon' during its day and 'overdue' only after it", async () => {
  const today = await toss("review-2d-due-1", "Date-only due today");
  const yesterday = await toss("review-2d-due-2", "Date-only due yesterday");
  const timed = await toss("review-2d-due-3", "Timed due an hour ago");
  await db.exec("RESET ROLE");
  await db.query("UPDATE things SET due_at = date_trunc('day', now()), due_has_time = false WHERE id = $1", [today]);
  await db.query("UPDATE things SET due_at = date_trunc('day', now()) - interval '1 day', due_has_time = false WHERE id = $1", [yesterday]);
  await db.query("UPDATE things SET due_at = now() - interval '1 hour', due_has_time = true WHERE id = $1", [timed]);
  await actAs(db, HOLDER);
  for (const id of [today, yesterday, timed]) await db.query("SELECT catch_and_start($1)", [id]);
  const rows = (await db.query("SELECT * FROM list_catchup_moments()")).rows;
  const reason = (id) => rows.find((r) => JSON.stringify(r).includes(id) && /due:me:/.test(JSON.stringify(r)));
  const why = (id) => { const r = reason(id); return r && Object.values(r).find((v) => v === "overdue" || v === "due_soon"); };
  assert.equal(why(today), "due_soon");
  assert.equal(why(yesterday), "overdue");
  assert.equal(why(timed), "overdue");
});

test("List read state: members mark read (never backwards); outsiders cannot; reads are private", async () => {
  await actAs(db, OWNER);
  const list = (await one("SELECT (create_group('Read state', $1, 'work')).id", [[HOLDER]])).id;
  const first = (await one("SELECT mark_list_read($1) at", [list])).at;
  const again = (await one("SELECT mark_list_read($1) at", [list])).at;
  assert.ok(new Date(again) >= new Date(first));
  assert.deepEqual((await db.query("SELECT list_id FROM my_list_read_state()")).rows, [{ list_id: list }]);
  await actAs(db, HOLDER);
  assert.deepEqual((await db.query("SELECT list_id FROM my_list_read_state()")).rows, [], "another member's read state is not visible");
  assert.equal((await db.query("SELECT * FROM list_read_state")).rows.length, 0);
  await assert.rejects(db.query("INSERT INTO list_read_state (profile_id, list_id) VALUES ($1, $2)", [HOLDER, list]), /permission denied/);
  await actAs(db, OUTSIDER);
  await assert.rejects(db.query("SELECT mark_list_read($1)", [list]), /List not found/);
});
