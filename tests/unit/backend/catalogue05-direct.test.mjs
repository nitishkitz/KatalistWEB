// Catalogue 05: direct SQL coverage for rows that earlier had only client fakes, mocked RPCs or narrower tests
// (RLS-068, RLS-071, RLS-105, RLS-126, RPC-012, RPC-014, RPC-078, RPC-105, CODE-005).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { connect, createHarness, errorOf, makeList, makeThing } from "./_fixtures.mjs";
import { randomUuid } from "../../support/supabase-rls-harness.mjs";

let h;
before(async () => {
  h = await createHarness();
});
after(async () => h?.close());

const codeOf = (r) => (r.ok ? null : r.error.code);

test("RLS-068: a duplicate (thing_id, client_token) comment raises 23505, so clients can treat it as already applied", async () => {
  const o = await h.createUser("D068 Owner");
  const t = await makeThing(h, o);
  const insert = "INSERT INTO public.thing_comments (thing_id, author_actor_id, body, client_token) VALUES ($1, $2, 'hello', '5f0c2f5e-0000-4000-8000-000000000068')";
  await h.asUser(o.id, (s) => s.query(insert, [t, o.actorId]));
  const again = await h.probe({ user: o.id }, (s) => s.query(insert, [t, o.actorId]));
  assert.equal(codeOf(again), "23505");
  assert.equal(await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.thing_comments WHERE thing_id = $1", [t])), 1);
  const other = await makeThing(h, o, { title: "Other" });
  assert.equal(errorOf(await h.probe({ user: o.id }, (s) => s.query(insert, [other, o.actorId]))), null, "the same token on another Thing is fine");
});

test("RLS-071: a private wait in thing_schedules is visible to its sender only, not to the holder", async () => {
  const sender = await h.createUser("D071 Sender");
  const holder = await h.createUser("D071 Holder");
  await connect(h, sender, holder);
  const t = await makeThing(h, sender, { assignee: holder });
  await h.asAdmin((s) =>
    s.query(
      "INSERT INTO public.thing_schedules (thing_id, text_raw, mode, sender_profile_id, holder_profile_id, tracked_profile_id, private_wait) VALUES ($1, 'chase Ravi on Friday', 'work', $2, $3, $3, true) ON CONFLICT (thing_id) DO UPDATE SET private_wait = true, sender_profile_id = EXCLUDED.sender_profile_id, holder_profile_id = EXCLUDED.holder_profile_id, tracked_profile_id = EXCLUDED.tracked_profile_id",
      [t, sender.id, holder.id],
    ),
  );
  const sees = (u) => h.asUser(u.id, (s) => s.query("SELECT thing_id FROM public.thing_schedules WHERE thing_id = $1", [t]));
  assert.equal((await sees(sender)).length, 1, "sender");
  assert.equal((await sees(holder)).length, 0, "holder");
  await h.asAdmin((s) => s.query("UPDATE public.thing_schedules SET private_wait = false WHERE thing_id = $1", [t]));
  assert.equal((await sees(holder)).length, 1, "a non-private schedule follows Thing visibility");
});

test("RLS-105: a reply must quote a message from the same List (23514)", async () => {
  const o = await h.createUser("D105 Owner");
  const listA = await makeList(h, o, [], { name: "A" });
  const listB = await makeList(h, o, [], { name: "B" });
  const post = (list, reply = null) =>
    h.probe({ user: o.id }, (s) => s.value("INSERT INTO public.list_messages (list_id, author_profile_id, body, reply_to_message_id) VALUES ($1, $2, 'x', $3) RETURNING id", [list, o.id, reply]));
  const inA = await h.asUser(o.id, (s) => s.value("INSERT INTO public.list_messages (list_id, author_profile_id, body) VALUES ($1, $2, 'kept') RETURNING id", [listA, o.id]));
  const cross = await post(listB, inA);
  assert.equal(codeOf(cross), "23514");
  assert.match(errorOf(cross), /same List/);
  assert.equal(errorOf(await post(listA, inA)), null, "a reply in the same List is accepted");
  const moved = await h.asUser(o.id, (s) => s.value("INSERT INTO public.list_messages (list_id, author_profile_id, body) VALUES ($1, $2, 'b') RETURNING id", [listB, o.id]));
  assert.equal(codeOf(await h.probe({ user: o.id }, (s) => s.run("UPDATE public.list_messages SET reply_to_message_id = $1 WHERE id = $2", [inA, moved]))), "23514", "an update is checked too");
});

test("RLS-126: QA builds and runs cannot reference an application, environment or build from another List", async () => {
  const o = await h.createUser("D126 Owner");
  const list1 = await makeList(h, o, [], { name: "QA one" });
  const list2 = await makeList(h, o, [], { name: "QA two" });
  const seed = await h.asUser(o.id, async (s) => {
    const app1 = await s.one("SELECT * FROM qa_upsert_application($1, NULL, 'Web', 'web', NULL)", [list1]);
    const env1 = await s.one("SELECT * FROM qa_upsert_environment($1, NULL, 'QA')", [list1]);
    const app2 = await s.one("SELECT * FROM qa_upsert_application($1, NULL, 'Web', 'web', NULL)", [list2]);
    const env2 = await s.one("SELECT * FROM qa_upsert_environment($1, NULL, 'QA')", [list2]);
    const build1 = await s.one("SELECT * FROM qa_register_build($1, $2, $3, 'web.1')", [list1, app1.id, env1.id]);
    return { app1: app1.id, env1: env1.id, app2: app2.id, env2: env2.id, build1: build1.id };
  });
  const crossBuild = await h.probe("admin", (s) => s.query("INSERT INTO public.qa_builds (list_id, application_id, environment_id, identifier) VALUES ($1, $2, $3, 'x')", [list2, seed.app1, seed.env2]));
  assert.equal(codeOf(crossBuild), "23503", `build with another List's application: ${errorOf(crossBuild)}`);
  const crossRun = await h.probe("admin", (s) =>
    s.query("INSERT INTO public.qa_runs (list_id, name, application_id, environment_id, build_id, config) VALUES ($1, 'Release run', $2, $3, $4, '{}'::jsonb)", [list2, seed.app2, seed.env2, seed.build1]),
  );
  // Either the composite foreign key (23503) or the build/application trigger (23514) must reject it.
  assert.ok(["23503", "23514"].includes(codeOf(crossRun)), `run with another List's build: ${errorOf(crossRun)}`);
  const viaRpc = await h.probe({ user: o.id }, (s) => s.query("SELECT * FROM qa_register_build($1, $2, $3, 'web.2')", [list2, seed.app1, seed.env1]));
  assert.equal(viaRpc.ok, false, "the RPC refuses a cross-List build too");
});

test("RPC-012: set_thing_description refuses non-owners, stale revisions and invalid documents, and bumps the revision", async () => {
  const o = await h.createUser("D012 Owner");
  const a = await h.createUser("D012 Assignee");
  await connect(h, o, a);
  const t = await makeThing(h, o, { assignee: a });
  const doc = JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Steps" }] }] });
  const set = (u, d, rev) => h.probe({ user: u.id }, (s) => s.value("SELECT (set_thing_description($1, $2::jsonb, $3)).description_revision", [t, d, rev]));
  const rev0 = await h.asAdmin((s) => s.value("SELECT description_revision FROM public.things WHERE id = $1", [t]));
  assert.match(errorOf(await set(a, doc, rev0)) ?? "", /Only the current Thing owner/);
  assert.match(errorOf(await set(o, doc, rev0 + 7)) ?? "", /changed in another session/);
  assert.match(errorOf(await set(o, JSON.stringify({ type: "script", content: [] }), rev0)) ?? "", /Invalid description document/);
  const ok = await set(o, doc, rev0);
  assert.equal(errorOf(ok), null);
  await h.asUser(o.id, (s) => s.query("SELECT set_thing_description($1, $2::jsonb, $3)", [t, doc, rev0]));
  assert.equal(await h.asAdmin((s) => s.value("SELECT description_revision FROM public.things WHERE id = $1", [t])), rev0 + 1);
  assert.match(errorOf(await set(o, doc, rev0)) ?? "", /changed in another session/, "the old revision is now stale");
});

test("RPC-014: add_thing_references caps at 10, refuses invisible sources and ignores repeats", async () => {
  const o = await h.createUser("D014 Owner");
  const x = await h.createUser("D014 Other");
  const t = await makeThing(h, o);
  const sources = [];
  for (let i = 0; i < 11; i++) sources.push(await makeThing(h, o, { title: `src ${i}` }));
  const hidden = await makeThing(h, x, { title: "hidden" });
  assert.match(errorOf(await h.probe({ user: o.id }, (s) => s.query("SELECT add_thing_references($1, $2::uuid[])", [t, sources]))) ?? "", /too many references/);
  assert.match(errorOf(await h.probe({ user: o.id }, (s) => s.query("SELECT add_thing_references($1, $2::uuid[])", [t, [hidden]]))) ?? "", /Referenced Thing not found/);
  await h.asUser(o.id, (s) => s.query("SELECT add_thing_references($1, $2::uuid[])", [t, sources.slice(0, 3)]));
  await h.asUser(o.id, (s) => s.query("SELECT add_thing_references($1, $2::uuid[])", [t, sources.slice(0, 3)]));
  assert.equal(await h.asAdmin((s) => s.value("SELECT count(*)::int FROM public.thing_references WHERE thing_id = $1", [t])), 3);
});

test("RPC-078: a comment notifies the other participants with comment_id and a preview, never the author", async () => {
  const o = await h.createUser("D078 Owner");
  const a = await h.createUser("D078 Assignee");
  await connect(h, o, a);
  const t = await makeThing(h, o, { title: "Quarterly report", assignee: a });
  const c = await h.asUser(a.id, (s) => s.value("INSERT INTO public.thing_comments (thing_id, author_actor_id, body) VALUES ($1, $2, 'Draft is in the folder <!--attachments:[1]-->') RETURNING id", [t, a.actorId]));
  const rows = await h.asAdmin((s) => s.query("SELECT profile_id, payload FROM public.notifications WHERE kind = 'thing_comment' AND thing_id = $1", [t]));
  assert.deepEqual(rows.map((r) => r.profile_id), [o.id], "only the owner, not the author");
  assert.equal(rows[0].payload.comment_id, c);
  assert.equal(rows[0].payload.preview, "Draft is in the folder");
});

test("RPC-105: coey_scheduler_tick posts to the configured follow-ups URL with the vault secret, every 5 minutes", async () => {
  const job = await h.asAdmin((s) => s.one("SELECT schedule, command FROM cron.job WHERE jobname = 'coey-followups'"));
  assert.deepEqual(job, { schedule: "*/5 * * * *", command: "SELECT katalist_priv.coey_scheduler_tick()" });
  const before = await h.asAdmin((s) => s.value("SELECT count(*)::int FROM net.requests"));
  await h.asAdmin((s) => s.query("DELETE FROM vault.secrets WHERE name = 'coey_scheduler_secret'"));
  await h.asAdmin((s) => s.query("INSERT INTO public.app_config (key, value) VALUES ('coey_followups_url', to_jsonb('https://app.example/api/jobs/coey-followups'::text)) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value"));
  assert.equal(await h.asAdmin((s) => s.value("SELECT katalist_priv.coey_scheduler_tick()")), null, "no secret, no request");
  await h.asAdmin((s) => s.query("INSERT INTO vault.secrets (name, secret) VALUES ('coey_scheduler_secret', 's3cret')"));
  const id = await h.asAdmin((s) => s.value("SELECT katalist_priv.coey_scheduler_tick()"));
  const req = await h.asAdmin((s) => s.one("SELECT url, headers FROM net.requests WHERE id = $1", [id]));
  assert.equal(req.url, "https://app.example/api/jobs/coey-followups");
  assert.equal(req.headers["x-cron-secret"], "s3cret");
  await h.asAdmin((s) => s.query("UPDATE public.app_config SET value = to_jsonb('http://app.example/api/jobs/coey-followups'::text) WHERE key = 'coey_followups_url'"));
  assert.equal(await h.asAdmin((s) => s.value("SELECT katalist_priv.coey_scheduler_tick()")), null, "a non-https URL is refused");
  assert.equal(await h.asAdmin((s) => s.value("SELECT count(*)::int FROM net.requests")), before + 1);
  const o = await h.createUser("D105 Client");
  for (const actor of [{ user: o.id }, "service"]) assert.equal((await h.probe(actor, (s) => s.query("SELECT katalist_priv.coey_scheduler_tick()"))).ok, false, JSON.stringify(actor));
});

test("CODE-005: confirming a workspace Thing replays by key and refuses a non-creator with 42501", async () => {
  const o = await h.createUser("D005 Owner");
  const v = await h.createUser("D005 Viewer");
  const list = await makeList(h, o, [[v, "view_only"]]);
  const sha = "a".repeat(40);
  const source = await h.asAdmin(async (s) => {
    await s.query("INSERT INTO public.code_activity_settings (key, value) VALUES ('master', 'true'::jsonb) ON CONFLICT (key) DO UPDATE SET value = 'true'::jsonb");
    await s.query("INSERT INTO public.code_activity_list_allowlist (list_id) VALUES ($1)", [list]);
    const conn = await s.value("INSERT INTO public.code_activity_connections (list_id, status, installation_id, repository_id, repository_full_name, connected_by_profile_id) VALUES ($1, 'active', 5005, 9, 'acme/app', $2) RETURNING id", [list, o.id]);
    return s.value("INSERT INTO public.code_activity_workspace_sources (connection_id, kind, provider_key, revision_sha, title) VALUES ($1, 'pull_request', '42', $2, 'Fix login') RETURNING id", [conn, sha]);
  });
  const key = randomUuid();
  const confirm = (u, title = "Review PR 42") =>
    h.probe({ user: u.id }, (s) => s.one("SELECT * FROM confirm_code_activity_workspace_thing($1, $2, $3, $4, NULL, $5, NULL, 'next', $6, false)", [list, source, key, title, o.actorId, sha]));
  const first = await confirm(o);
  assert.equal(errorOf(first), null);
  await h.asUser(o.id, (s) => s.query("SELECT * FROM confirm_code_activity_workspace_thing($1, $2, $3, 'Review PR 42', NULL, $4, NULL, 'next', $5, false)", [list, source, key, o.actorId, sha]));
  const replay = await confirm(o);
  assert.equal(replay.result.o_replayed, true);
  const created = await h.asAdmin((s) => s.query("SELECT thing_id FROM public.code_activity_confirmations WHERE idempotency_key = $1", [key]));
  assert.equal(created.length, 1);
  assert.equal(replay.result.o_thing_id, created[0].thing_id, "the replay returns the same Thing");
  assert.equal(codeOf(await confirm(o, "A different title")), "23505", "same key, different payload");
  assert.equal(codeOf(await h.probe({ user: v.id }, (s) => s.one("SELECT * FROM confirm_code_activity_workspace_thing($1, $2, $3, 'x', NULL, $4, NULL, 'next', $5, false)", [list, source, randomUuid(), o.actorId, sha]))), "42501", "view_only member");
});
