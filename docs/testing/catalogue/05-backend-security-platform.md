# 05 · Backend contract, security and platform — test-case catalogue

Written 7 Dec 2026 from the code on branch `test/full-coverage-20261207` (web and backend) and the current `katalist_mobile` working tree. Every row describes what the code actually does today, not what a plan or document says it should do. Where the code looks wrong, the row is written for the correct behaviour and the problem is listed under "Suspected bugs".

## Scope

Covered:

- **A.** The final state of all 131 files in `supabase/migrations`, applied in filename order. This covers:
  - row-level security (RLS) on tables, plus storage and realtime policies;
  - SECURITY DEFINER functions and their auth checks;
  - EXECUTE grants;
  - input validation and idempotency;
  - triggers that enforce business rules;
  - the mobile/backend contract, checked against `katalist_mobile/docs/API_MAP.md` and the mobile source (`lib/**`).
- **B.** All 69 server API routes under `src/routes/api/**`, plus the handlers in `server/handlers/**` they wrap. For each route: authentication, authorisation, validation, error responses, secrets handling and rate limits. Feature behaviour of the assistant, coey, nudges, lists, buckets, things and push routes belongs to other catalogue sections; this section covers only their authentication and validation.
- **C.** Code Activity, QA, Designs, demo mode (including the Arjun persona and the public Bridge API), the web app shell, routing and 404, `/api/version`, cross-cutting accessibility, the performance budget, the debug-only mobile widget gallery and the mobile app lifecycle.
- **D.** Build and release checks: typecheck, lint, `flutter analyze`, migration replay and lint, and required environment variables.

Not covered: the separate Neon + BetterAuth + PGLite stack (top-level `migrations/`, `scripts/migrate.mjs`, `src/lib/db.ts`, `src/lib/auth/*`). The app does not use it; it appears only in BUILD-012 and in two environment-variable notes.

**Source files read**

- Every file in `supabase/migrations/`. Final definitions were found by replaying CREATE, DROP, GRANT and REVOKE statements in order.
- `tests/support/supabase-replay.mjs`.
- All of `src/routes/api/**`, `server/handlers/**`, `server/lib/require-user.ts`, `server/lib/assistant-limits.ts`, `server/lib/assistant-actions.ts`, `server/lib/phone-auth.ts`, `server/lib/website-preview.ts`, `server/lib/link-preview.ts`, `server/lib/qa/http.ts`, `server/lib/qa/vault.ts`.
- `src/lib/assistant-route.server.ts`, `src/lib/h3-route.server.ts`, `src/lib/bridge-session.server.ts`, `src/lib/reset-controls.server.ts`, `src/lib/fixed-otp.ts`, `src/lib/demo-flag.ts`, `src/lib/validate-redirect.ts`, `src/lib/fcm.server.ts`.
- `src/features/code-activity/**`, including `server/*.server.ts`: http, service, webhook, drain, crypto, config, budget, ai, activity, thing, workspace.
- `src/features/qa/{qa-gate,use-qa-enabled,domain}.ts`, `src/features/designs/{figma-url,covers}.ts`, `src/features/demo/*.ts`, `src/features/calls/call-room.ts`.
- `src/routes/__root.tsx`, `src/router.tsx`, `src/components/layout/AppShell.tsx`.
- `vercel.json`, `netlify.toml`, `package.json`, `eslint.config.js`, `playwright.config.ts`, `scripts/t08-browser-verification.mjs`, `docs/runbooks/pending-migrations.md`.
- Mobile:
  - `docs/API_MAP.md`;
  - `lib/app/{router,routes,data_lifecycle,feature_overrides,route_backstop}.dart`, `lib/core/{env,api_client,auth}.dart`;
  - every repository under `lib/data/repositories/**` and `lib/features/*/data/**`;
  - `analysis_options.yaml`, `test/app/router_test.dart`, `test/data/repositories_test.dart`.

**Conventions**

- Migrations are cited as `<timestamp prefix>:<line>`; the prefix is unique per file. For example, `20260818144945:218` means `supabase/migrations/20260818144945_*.sql`, line 218.
- `kp` is the `katalist_priv` schema.
- Test paths without a prefix are relative to the web repository. Mobile test paths start with `katalist_mobile/test/`.
- "(partial)" means the file touches the rule but does not assert the whole row.
- "(source)" means the test reads source text rather than running the code.
- **Layers:**
  - `backend-sql`: a test that runs against Postgres, preferably the PGLite replay in `tests/support/supabase-replay.mjs`.
  - `web-unit`: a Node test runner test, including route handlers called in process with mocked clients.
  - `web-e2e`: Playwright.
  - `mob-widget`: a Flutter widget or unit test with fakes.
  - `mob-integration`: a Flutter test that checks the exact PostgREST call on the wire (`FakeDb`) or runs against a real backend.
  - `manual-device`: done by hand on a phone.

**What was run.** These were the only commands run:

- `tsc --noEmit`: exit 0.
- `eslint .`: 0 errors, 50 warnings.
- `flutter analyze`: no issues.
- An **in-memory** PGLite replay of all 131 migrations through `tests/support/supabase-replay.mjs`, with throwaway probe scripts in the session scratchpad: all 131 applied, 0 failures, about 2.6 s.

The probes confirmed suspected bugs B-01 to B-04 and B-11. No hosted database, UAT or external service was touched.

---

## A. Database: tables and RLS (final state)

### A1. Global database properties

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| SEC-001 | Given the full replay, when `pg_class` is queried for ordinary tables in `public`, then all 79 have `relrowsecurity = true`. | backend | backend-sql | P1 | tests/unit/backend/global-acl.test.mjs |
| SEC-002 | Given the full replay, when `has_function_privilege('anon', oid, 'EXECUTE')` is checked for every function in `public` and `katalist_priv`, then every result is false. | backend | backend-sql | P1 | tests/e2e/staging/t06-rpc-readonly.spec.ts (partial: 6 RPCs, live); tests/unit/morning-brief-receipts-sql.test.mjs (partial); tests/unit/backend/global-acl.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| SEC-003 | Given the full replay, when every `prosecdef` function in `public` and `katalist_priv` is listed, then each has a `search_path=` entry in `proconfig`. | backend | backend-sql | P1 | tests/unit/qa-schema-sql.test.mjs (partial: QA functions only); tests/unit/backend/global-acl.test.mjs |
| SEC-004 | Given a session as `authenticated`, when each server-only RPC is called, then each fails with permission denied or "server only". The server-only RPCs are: `run_nudge_escalation`, `run_daily_maintenance`, `bridge_redeem_token`, `bridge_get_thing`, `bridge_act`, both `bridge_comment` overloads, `assign_outside_katalist`, every `code_activity_server_*`, `qa_finalize_evidence`, `qa_stale_pending_evidence`, `claim_list_message_push`, `register_push_subscription`, `revoke_push_subscription`, `claim_notification_deliveries`, `finish_notification_delivery`, `claim_coey_pushes`, `finish_coey_push`, `coey_apply_followups`, `call_ring_recipients`, `consume_magic_box_ai_budget`, `phone_login_attempt`, `consume_uat_auth_rate_limit`, every `*_invitation_server` and `accept_*_server`, and `list_stale_pending_attachments`. | backend | backend-sql | P1 | tests/unit/bridge-authorization-sql.test.mjs (partial), tests/unit/coey-followup-sql.test.mjs (partial), tests/unit/authenticated-calls-sql.test.mjs (partial: phone_login_attempt); tests/unit/backend/global-acl.test.mjs |
| SEC-005 | Given the role `authenticated` with `request.jwt.claim.role = authenticated`, when an RPC guarded by `auth.role() <> 'service_role'` is called, then it raises before touching data. Examples: `coey_apply_followups` (20261013190000:120) and `claim_notification_deliveries` (20260825125932:335). | backend | backend-sql | P2 | tests/unit/coey-followup-sql.test.mjs (partial); tests/unit/backend/global-acl.test.mjs |
| SEC-006 | Given the role `anon`, when anything in schema `katalist_priv` is referenced, then it fails with permission denied, because the schema has `REVOKE ALL … FROM PUBLIC` (20260818125511:6-7). | backend | backend-sql | P2 | tests/unit/backend/global-acl.test.mjs |
| SEC-007 | Given the role `authenticated`, when it SELECTs from `kp.team_connections`, `kp.team_requests`, `kp.list_invitations` or `kp.team_invitations` (RLS off, no grants, 20260825102422:18-63), then permission is denied. | backend | backend-sql | P1 | tests/unit/explicit-connections-sql.test.mjs (partial: legacy RPCs closed); tests/unit/backend/global-acl.test.mjs |
| SEC-008 | Given the role `authenticated`, when it SELECTs from `kp.connection_blocks`, `kp.coey_submissions`, `kp.coey_followup_log`, `kp.phone_login_attempts`, `kp.uat_auth_rate_limits` or `kp.magic_box_ai_rate_limits`, then permission is denied. | backend | backend-sql | P2 | tests/unit/backend/global-acl.test.mjs |
| SEC-009 | Given a newly created function in `public`, when its ACL is read, then PUBLIC still has EXECUTE unless the migration revokes it explicitly. This guards against relying on the no-op `ALTER DEFAULT PRIVILEGES … FROM PUBLIC` at 20261013230000:23-24. The test should also list the 3 kp trigger functions that keep PUBLIC: `clear_personal_court_placement`, `check_list_message_reply` and `set_list_message_reaction_list`. | backend | backend-sql | P3 | tests/unit/backend/global-acl.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| SEC-010 | Given the role `authenticated`, when `run_backend_tests()`, `kp.test_seed_user`, `kp.test_bridge_fixture`, `kp.test_bridge_cleanup` or the public `test_bridge_*` wrappers are called, then permission is denied. Only `service_role` may run them; they insert into and delete from `auth.users` (20260818180122:285). | backend | backend-sql | P1 | tests/unit/backend/global-acl.test.mjs |
| SEC-011 | Given A, who shares nothing with B, when A selects from `public_identities` (20261013250000:38), then B is absent. The view exposes only `id, display_name, avatar_url, occupation`, and anon gets permission denied. | backend | backend-sql | P1 | tests/unit/explicit-connections-sql.test.mjs; tests/unit/backend/global-acl.test.mjs |
| SEC-012 | Given A has blocked B, when either selects from `public_identities` or calls `list_visible_identities()`, then the other is absent in both directions. | backend | backend-sql | P1 | tests/unit/explicit-connections-sql.test.mjs (partial); tests/unit/backend/global-acl.test.mjs |
| SEC-013 | Given the full replay, then the `supabase_realtime` publication contains exactly these tables: things, thing_activity, thing_comments, thing_assignments, list_messages, nudges, notifications, bucket_notes, lists, list_members, list_meetings, buckets, bucket_items, thing_attachments, profile_object_state, call_rings, call_signals, thing_court_placement, list_message_reactions. Tables without a SELECT policy for the subscriber must not be in it. | backend | backend-sql | P2 | tests/unit/realtime-publication-sql.test.mjs (partial: T07 tables); tests/unit/backend/global-acl.test.mjs |

### A2. Profiles, identity and configuration

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| RLS-001 | Given A and B, when A selects `profiles`, then only A's row is returned ("profiles select own", 20260818125511:86). | backend | backend-sql | P1 | tests/unit/explicit-connections-sql.test.mjs; tests/unit/backend/identity-lists.test.mjs |
| RLS-002 | Given A, when A inserts a profile row with `id = B`, then the insert fails WITH CHECK ("profiles insert own", :88). | backend | backend-sql | P2 | tests/unit/backend/identity-lists.test.mjs |
| RLS-003 | Given A, when A updates B's profile, then 0 rows change ("profiles update own", :90). | backend | backend-sql | P1 | tests/unit/backend/identity-lists.test.mjs |
| RLS-004 | Given A, when A sets their own `phone_e164` or `email` to a value they have not verified, then the update is rejected. Today it succeeds, and the victim's later signup then fails on `profiles_phone_e164_key`; see B-02. | backend | backend-sql | P1 | tests/unit/backend/identity-lists.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RLS-005 | Given A, when A sets `connect_handle` to B's handle, then the unique index (20261013121000:19) rejects it with 23505. | backend | backend-sql | P3 | tests/unit/backend/identity-lists.test.mjs |
| RLS-006 | Given A sets `tour_state` to a non-object JSON value, then the CHECK (20261205120000:6-8) rejects it. | backend | backend-sql | P3 | tests/unit/tour-state.test.mjs (partial, client); tests/unit/backend/identity-lists.test.mjs |
| RLS-007 | Given A, when A selects `actors`, then only rows with `profile_id = auth.uid()` are returned (20260818125511:141). The `actors` table has no client insert, update or delete. | backend | backend-sql | P2 | tests/unit/backend/identity-lists.test.mjs |
| RLS-008 | Given the role `authenticated`, when it selects `external_identities` (RLS on, no policies), then 0 rows are returned. | backend | backend-sql | P1 | tests/unit/backend/identity-lists.test.mjs |
| RLS-009 | Given A, when A performs any operation on `contacts`, then only rows with `owner = A` are visible or writable (20260818125511:194). | backend | backend-sql | P3 | tests/unit/backend/identity-lists.test.mjs |
| RLS-010 | Given any signed-in user, when they select `app_config`, then every row is returned (`USING (true)`, :54). The test must confirm that no secrets are stored there. | backend | backend-sql | P3 | tests/unit/bridge-authorization-sql.test.mjs (partial); tests/unit/backend/identity-lists.test.mjs |
| RLS-011 | Given A, when A selects `profile_calendars`, then only A's row is returned (20261013130000:34). Writes go only through `set_my_calendar`. | backend | backend-sql | P3 | tests/unit/coey-review-fixes-sql.test.mjs (partial); tests/unit/backend/identity-lists.test.mjs |
| RLS-012 | Given a new `auth.users` row, when `handle_new_user` fires (20261005080000:6), then exactly one profile (ON CONFLICT DO NOTHING) and one user actor exist. A second insert of the same id is a no-op. | backend | backend-sql | P1 | tests/unit/explicit-connections-sql.test.mjs (partial: first-login upsert); tests/unit/backend/identity-lists.test.mjs |
| RLS-013 | Given a new `auth.users` row whose phone matches an existing profile's `phone_e164`, when the trigger fires, then signup still succeeds. Today it fails; see B-02. | backend | backend-sql | P1 | tests/unit/backend/identity-lists.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |

### A3. Lists, membership, connections and read state

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| RLS-020 | Given a List owned by A with collaborator B and an outsider C, when each selects `lists` and `list_members`, then A and B see the row (`kp.can_view_list`, 20260818144945:169/175) and C sees nothing. | backend | backend-sql | P1 | tests/unit/katalist-foundation.test.mjs (partial), tests/unit/qa-schema-sql.test.mjs (partial); tests/unit/backend/identity-lists.test.mjs |
| RLS-021 | Given collaborator B, when B updates `lists.name` directly, then 0 rows change; only the owner may update (:171). | backend | backend-sql | P1 | tests/unit/backend/identity-lists.test.mjs |
| RLS-022 | Given owner A, when A updates `lists.owner_profile_id` or `context`, then `trg_lists_immutable` (:68) raises. | backend | backend-sql | P2 | tests/unit/backend/identity-lists.test.mjs |
| RLS-023 | Given any user, when they INSERT or DELETE `lists` directly, then the operation is denied (no policy); creation goes only through `create_list`. | backend | backend-sql | P2 | tests/unit/backend/identity-lists.test.mjs |
| RLS-024 | Given `lists.kind` outside `list`, `dm` and `group`, or a cover path that is not private, then CHECK constraints `lists_kind_check` (20260918210000:16) and `lists_cover_private_path` (20260825102422:14) reject it. | backend | backend-sql | P3 | tests/unit/backend/identity-lists.test.mjs |
| RLS-025 | Given A, when A selects `list_read_state`, then only A's rows are returned (20261207120300:15), and direct writes are denied. | backend | backend-sql | P2 | tests/unit/review-2d-sql.test.mjs; tests/unit/backend/identity-lists.test.mjs |
| RLS-026 | Given A and B with a pending request, when an outsider C selects `contact_requests`, then 0 rows are returned; requester and addressee each see it (20260918220000:44). | backend | backend-sql | P2 | tests/unit/explicit-connections-sql.test.mjs (partial); tests/unit/backend/identity-lists.test.mjs |
| RLS-027 | Given inviter A, when invitee or outsider B selects `invitations`, then 0 rows are returned (:49). | backend | backend-sql | P3 | tests/unit/backend/identity-lists.test.mjs |
| RLS-028 | Given owner A and an unconnected user B, when A inserts B into `list_members` of a `kind='dm'` or `'group'` List, then `kp.enforce_connected_conversation` (20261013120000:363) raises 42501. | backend | backend-sql | P1 | tests/unit/explicit-connections-sql.test.mjs; tests/unit/backend/identity-lists.test.mjs |
| RLS-029 | Given owner A, when A inserts themself into `list_members`, then `trg_list_members_no_owner` (20260818144945:81) raises. | backend | backend-sql | P3 | tests/unit/backend/identity-lists.test.mjs |

### A4. Buckets, items and notes

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| RLS-040 | Given A's Bucket, when B performs any operation on `buckets`, then 0 rows are visible or changed (20260818145207:101). | backend | backend-sql | P1 | tests/unit/katalist-multipersona.test.mjs (demo model only); tests/unit/backend/things-buckets.test.mjs |
| RLS-041 | Given A's Bucket, when B selects `bucket_items`, then 0 rows are returned (`is_bucket_owner`, :106). | backend | backend-sql | P1 | tests/unit/backend/things-buckets.test.mjs |
| RLS-042 | Given A, when A inserts a `bucket_notes` row into B's Bucket, then the insert is rejected (20260918160000:22). | backend | backend-sql | P1 | tests/unit/backend/things-buckets.test.mjs |
| RLS-043 | Given A's note in A's Bucket, when A updates `bucket_id` to B's Bucket, then the update is rejected. Today the policy has no WITH CHECK; see B-15. | backend | backend-sql | P3 | tests/unit/backend/things-buckets.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RLS-044 | Given A's note, when A inserts `bucket_note_links` to a Thing or List that A cannot see, then the insert is rejected (20260930140000:61). | backend | backend-sql | P1 | tests/unit/backend/things-buckets.test.mjs |
| RLS-045 | Given an existing link, when the same (note, kind, target, relation) is upserted, then it succeeds as a no-op. Today there is no UPDATE policy, so the ON CONFLICT path is suspected to fail; see B-16. | both | backend-sql | P2 | tests/unit/backend/things-buckets.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RLS-046 | Given A's note attachment, when A updates its `note_id` to another note, then the update is rejected (20260930140000:39 has CHECK on owner only). | backend | backend-sql | P3 | tests/unit/backend/things-buckets.test.mjs |
| RLS-047 | Given `private_activity` rows, when the owner tries UPDATE or DELETE, then the append-only trigger (20260818145207:44) raises. | backend | backend-sql | P3 | tests/unit/backend/things-buckets.test.mjs |
| RLS-048 | Given A, when A selects `profile_object_state` or `doorman_state`, then only A's rows are returned (20260818145412:17/43). | backend | backend-sql | P2 | tests/unit/backend/things-buckets.test.mjs |

### A5. Things, comments, attachments, references and Court

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| RLS-060 | Given Thing T with owner O, assignee S, List member M and creator-only C, when each selects `things`, then O, S and M see T and C does not (`kp.can_view_thing`, 20260818144945:128). | backend | backend-sql | P1 | tests/unit/bridge-authorization-sql.test.mjs (partial), tests/unit/katalist-foundation.test.mjs (source); tests/unit/backend/things-buckets.test.mjs |
| RLS-061 | Given any client role, when it runs INSERT, UPDATE or DELETE on `things` directly, then permission is denied (grant is SELECT only). | backend | backend-sql | P1 | tests/unit/backend/things-buckets.test.mjs |
| RLS-062 | Given a sorted or cancelled Thing, when any role, service_role included, updates status, assignee, pace, importance, due, context, list or title, then `validate_thing_transition` (20260818180122:27-37) raises "can no longer change". | backend | backend-sql | P1 | tests/unit/backend/things-buckets.test.mjs |
| RLS-063 | Given a Thing, when `id`, creator, owner or `created_at` is updated, then `trg_things_immutable` (20260818142601:124) raises. | backend | backend-sql | P2 | tests/unit/backend/things-buckets.test.mjs |
| RLS-064 | Given `thing_assignments`, when any role updates or deletes a row, then the immutability trigger (:176) raises. | backend | backend-sql | P2 | tests/unit/backend/things-buckets.test.mjs |
| RLS-065 | Given `thing_activity` and `nudges`, when UPDATE or DELETE is attempted, then the append-only triggers (20260818142601:147, 20260818150227:24) raise. | backend | backend-sql | P2 | tests/unit/backend/things-buckets.test.mjs |
| RLS-066 | Given viewer V, when V inserts `thing_comments` with `author_actor_id` set to another actor, then the insert fails WITH CHECK (20260818142601:266). | backend | backend-sql | P1 | tests/unit/backend/things-buckets.test.mjs |
| RLS-067 | Given a comment author, when the author updates `thing_id`, `author_actor_id` or `created_at`, then the trigger (20260818161732:381) raises. When the author updates `mention_ids` or `thing_reference_ids` to people or Things they cannot reach, then the update is rejected. Today it is allowed; see B-08. | backend | backend-sql | P2 | tests/unit/backend/things-buckets.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RLS-068 | Given a duplicate `(thing_id, client_token)` comment insert, then the unique index (20260926120000:10-14) raises 23505, and the clients treat that as "already applied". | both | backend-sql | P2 | tests/unit/backend/catalogue05-direct.test.mjs "RLS-068: …" (PGLite, passes); katalist_mobile/test/data/repositories_test.dart (client side: FakeDb) |
| RLS-069 | Given a `thing_attachments` row with status `pending`, when another viewer selects it, then it is hidden; only `status='ready'` rows are visible (20260824122123:44). Direct writes are denied. | backend | backend-sql | P1 | tests/unit/backend/things-buckets.test.mjs |
| RLS-070 | Given `thing_court_placement`, when a viewer who is not the current assignee selects it, then 0 rows are returned (20261014120000:13). | backend | backend-sql | P2 | tests/unit/personal-court-lane-sql.test.mjs |
| RLS-071 | Given a `thing_schedules` row with `private_wait = true`, when the holder (not the sender) selects it, then the row is hidden (20261013130000:130). | backend | backend-sql | P2 | tests/unit/backend/catalogue05-direct.test.mjs "RLS-071: …" (passes); tests/unit/coey-scheduling-sql.test.mjs (partial, older) |
| RLS-072 | Given `coey_conversations`, when the owner selects an expired row, then it is hidden. Another user sees nothing, and update CHECK keeps the owner fixed (20261016120000:14-17). | backend | backend-sql | P2 | tests/unit/coey-conversation-persistence.test.mjs |
| RLS-073 | Given `thing_references`, when a non-viewer selects it, then 0 rows are returned (20261009160000:21). | backend | backend-sql | P3 | tests/unit/backend/things-buckets.test.mjs |

### A6. Nudges, snooze, Catch Up, notifications and push tokens

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| RLS-080 | Given a Thing T, when a non-viewer selects `nudges` or `thing_nudge_state` for T, then 0 rows are returned (20260818150227:16, 20260916160000:28). | backend | backend-sql | P2 | tests/unit/backend/notifications-chat.test.mjs |
| RLS-081 | Given A, when A selects `notification_log`, `thing_snooze`, `catchup_receipts` or `morning_brief_presentations`, then only A's rows are returned. | backend | backend-sql | P2 | tests/unit/morning-brief-receipts-sql.test.mjs (partial: presentations only); tests/unit/backend/notifications-chat.test.mjs |
| RLS-082 | Given A, when A reads or writes `notification_prefs`, then only A's row is affected, and updating `profile_id` to B is rejected. | backend | backend-sql | P2 | tests/unit/backend/notifications-chat.test.mjs |
| RLS-083 | Given A's notification, when A updates anything other than read state (for example `title` or `payload`), then `notifications_immutable` (20260818151008:73) raises. B cannot read, update or delete A's notifications. | backend | backend-sql | P1 | tests/unit/backend/notifications-chat.test.mjs |
| RLS-084 | Given A, when A upserts a `device_tokens` row with `profile_id = B`, then the insert or update fails. When A deletes A's own row, it succeeds (20261207120100:5). | both | backend-sql | P1 | tests/unit/review-2d-sql.test.mjs (delete only); tests/unit/backend/notifications-chat.test.mjs |
| RLS-085 | Given a token already registered to A, when B upserts the same token (`onConflict: token`), then a defined outcome occurs: either the row moves to B or the call fails with a clear error. Today the conflict path fails the `profile_id = auth.uid()` check; see B-24. | both | backend-sql | P2 | tests/unit/backend/notifications-chat.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RLS-086 | Given `kp.push_subscriptions`, `kp.notification_deliveries` and `message_push_claims`, when `authenticated` selects them, then 0 rows are returned or permission is denied. | backend | backend-sql | P2 | tests/unit/chat-migration-sql.test.mjs (partial: claims); tests/unit/backend/notifications-chat.test.mjs |

### A7. Chat, Hub, meetings, reactions and calls

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| RLS-100 | Given List L, when an outsider selects `list_messages`, `list_meetings`, `hub_files` or `list_message_reactions` for L, then 0 rows are returned. | backend | backend-sql | P1 | tests/unit/chat-migration-sql.test.mjs (partial); tests/unit/backend/notifications-chat.test.mjs |
| RLS-101 | Given a view_only member, when they insert a `list_messages` row, then the INSERT policy (20260825102422:334) allows it. The test should confirm this is the intended product rule. | backend | backend-sql | P2 | tests/unit/backend/notifications-chat.test.mjs |
| RLS-102 | Given a member, when they insert `list_messages` with `kind = 'system'` or a call-history kind, then the insert is rejected. Today `kind` has no CHECK and anyone can spoof system events; see B-07. | backend | backend-sql | P1 | tests/unit/backend/notifications-chat.test.mjs (still partial: see note; asserts unknown kinds are rejected; rejecting client-sent system rows needs a product decision); some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RLS-103 | Given a message author, when the author updates `pinned_at`, `mentioned_profile_ids`, `thing_reference_ids`, `attachment` or `kind`, then the update is rejected. Pinning should be possible only through `pin_list_message`. Today all of these are allowed; see B-07. | backend | backend-sql | P1 | tests/unit/backend/notifications-chat.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RLS-104 | Given a message insert that mentions a non-member, then `validate_list_message_mentions` (20260924120000:17/41) raises 23514. | backend | backend-sql | P2 | tests/unit/chat-migration-sql.test.mjs |
| RLS-105 | Given a reply whose `reply_to_message_id` belongs to another List, then `kp.check_list_message_reply` (20261207110000:22/46) raises 23514. | backend | backend-sql | P2 | tests/unit/backend/catalogue05-direct.test.mjs "RLS-105: …" (insert and update, passes); tests/unit/chat-replies-reactions-data.test.mjs (partial, older) |
| RLS-106 | Given a reaction insert with a forged `list_id`, then the trigger (20261207110000:84) overwrites it from the message. A reaction for another profile is rejected (:96). | backend | backend-sql | P2 | tests/unit/backend/notifications-chat.test.mjs |
| RLS-107 | Given a DM between unconnected A and B, when either inserts `list_messages`, then `kp.enforce_connected_message` (20261013180000:33/62) raises 42501. | backend | backend-sql | P1 | tests/unit/explicit-connections-sql.test.mjs |
| RLS-108 | Given a `hub_files` row, when a collaborator who did not upload it changes `created_by`, then the update is rejected. Today it is allowed; see B-15. | backend | backend-sql | P3 | tests/unit/backend/notifications-chat.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RLS-109 | Given `call_rings`, when a third party selects them, then 0 rows are returned; the caller and the recipient each see the row (20261013210000:37). | backend | backend-sql | P1 | tests/unit/authenticated-calls-sql.test.mjs |
| RLS-110 | Given `call_signals`, when A inserts with `from_profile = B`, or to a peer that `kp.can_signal` rejects (blocked, not a party), then the insert fails (:106). | backend | backend-sql | P1 | tests/unit/authenticated-calls-sql.test.mjs |
| RLS-111 | Given `realtime.messages` exists, when a non-participant subscribes to topic `call:<listId>`, then `kp.in_call_room(realtime.topic())` denies read and write (20261013210000:136-145). The PGLite shim has no `realtime.messages`, so this needs a hosted check. | backend | manual-device | P2 | tests/unit/backend/notifications-chat.test.mjs "RLS-111: …" (PGLite with a reduced realtime.messages shim: owner and member read and write, outsider neither; passes); hosted half manual: docs/testing/manual/05-backend-security-platform.md M-BSP-03 (reason: needs the hosted Realtime service and two live UAT accounts; UAT runs not approved, not yet run) |

### A8. Code Activity, QA, Designs and Bridge tables

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| RLS-120 | Given `code_activity_connections`, when a List viewer selects it, then only columns in the column-level grant (20261007180021:129) are readable. Rows appear only when the status is active or suspended, the connection is not marked for reverification, and `kp.code_activity_enabled_for(list_id)` is true (:133). | backend | backend-sql | P1 | tests/unit/backend/storage-features-contract.test.mjs |
| RLS-121 | Given these tables: `code_activity_settings`, `_list_allowlist`, `_auth_states`, `_selection_proofs`, `_changes`, `_deliveries`, `_budget`, `_confirmations`, `_workspace_sources`. When `authenticated` or `service_role` selects any of them directly, then permission is denied; they are reachable only through definer functions. | backend | backend-sql | P1 | tests/unit/backend/storage-features-contract.test.mjs |
| RLS-122 | Given members, an outsider and anon, when each selects all 11 policy-loop QA tables (20261009144940:556), then members see rows and the others see nothing. Direct writes are denied to every role. | backend | backend-sql | P1 | tests/unit/qa-schema-sql.test.mjs |
| RLS-123 | Given `qa_account_secrets` and `qa_list_counters`, when any client role selects them, then permission is denied (no policy, no grant). | backend | backend-sql | P1 | tests/unit/qa-schema-sql.test.mjs |
| RLS-124 | Given `qa_attempt_evidence` with status `pending`, when a member who did not create it selects it, then it is hidden (:568). | backend | backend-sql | P2 | tests/unit/qa-schema-sql.test.mjs |
| RLS-125 | Given `qa_audit_events`, when a collaborator or view_only member selects it, then only managers see rows (:581), and client writes are denied. | backend | backend-sql | P2 | tests/unit/qa-schema-sql.test.mjs |
| RLS-126 | Given a QA row, when it references a run, case or build from another List, then the composite foreign keys (e.g. :125-126) reject it. | backend | backend-sql | P2 | tests/unit/backend/catalogue05-direct.test.mjs "RLS-126: …" (cross-List build and run, table and RPC, passes); tests/unit/qa-schema-sql.test.mjs (partial, older) |
| RLS-127 | Given the design tables, when an outsider or anon selects them, then 0 rows are returned. Favourites are personal, and direct writes are denied (20261009100000:477-501). | backend | backend-sql | P1 | tests/unit/design-resources-sql.test.mjs |
| RLS-128 | Given `bridge_grants` and `bridge_sessions`, when `authenticated` or `anon` selects them, then 0 rows are returned (RLS on, no policies). | backend | backend-sql | P1 | tests/unit/bridge-authorization-sql.test.mjs (partial); tests/unit/backend/storage-features-contract.test.mjs |

### A9. Storage buckets and object policies

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| RLS-140 | Given the full replay, then `storage.buckets` contains exactly 7 buckets: avatars (public), list-chat, hub-files, bucket-note-files, design-covers (5 MB, png/jpeg/webp), qa-evidence (25 MiB) and profile-covers (public, 2 MB, jpeg/png/webp). `thing-attachments` and `list-covers` are absent; see B-17. | backend | backend-sql | P1 | tests/unit/design-covers-sql.test.mjs (design-covers only); tests/unit/backend/storage-features-contract.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RLS-141 | Given `avatars` and `profile-covers`, when anon reads an object, then it succeeds (public). When A writes under `<B>/…`, then it fails, because folder[1] must equal `auth.uid()` (20261005090000:14-36, 20261206120000:29-40). | both | backend-sql | P1 | tests/unit/me-cover-photo-upload.test.mjs (client only); tests/unit/backend/storage-features-contract.test.mjs |
| RLS-142 | Given a `list-chat` object under List L, when user C, who is not a member of L, selects or signs it, then access is denied. Today any signed-in user can read it (20261006140000:15); see B-03. | backend | backend-sql | P1 | tests/unit/backend/storage-features-contract.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RLS-143 | Given a `hub-files` object, when a non-member selects it, then access is denied. Today it is readable by every signed-in user (20261006140000:37); see B-03. | backend | backend-sql | P1 | tests/unit/backend/storage-features-contract.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RLS-144 | Given a `list-covers` object, when a non-member selects it, then access is denied. Today it is readable by every signed-in user (20261006120000:6); see B-03. | backend | backend-sql | P2 | tests/unit/backend/storage-features-contract.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RLS-145 | Given user C, who is not a member of L, when C uploads to `list-chat/<L>/…` or `list-covers/<L>/…`, then the upload is rejected. Today INSERT checks only `owner = auth.uid()`; see B-03. | backend | backend-sql | P1 | tests/unit/backend/storage-features-contract.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RLS-146 | Given `thing-attachments`, when A uploads to `staging/<B>/…`, then it fails. When A reads `things/<T>/…` without `can_view_thing(T)`, then it fails (20261005100000:5-37). | both | backend-sql | P1 | tests/unit/backend/storage-features-contract.test.mjs |
| RLS-147 | Given `bucket-note-files`, when B reads A's `<A>/…` object, then access is denied. There is no UPDATE policy, so overwriting with upsert fails (20260930140000:72-76). | both | backend-sql | P2 | tests/unit/backend/storage-features-contract.test.mjs |
| RLS-148 | Given `design-covers`, when a viewer, an outsider or a manager acting on an archived design uploads, then only managers of an active design in their own List succeed; viewers can read, others cannot. | backend | backend-sql | P1 | tests/unit/design-covers-sql.test.mjs |
| RLS-149 | Given `qa-evidence`, when any client role touches `storage.objects` directly, then access is denied; only service-role signed URLs work. | backend | backend-sql | P1 | tests/unit/qa-schema-sql.test.mjs (partial); tests/unit/backend/storage-features-contract.test.mjs |
| RLS-150 | Given a `hub-files` object uploaded by A, when collaborator B deletes the Hub file in the app, then the blob is removed too, or the leftover is reported. Today only the uploader can delete it (20261006140000:53), and the mobile app swallows the error (`katalist_mobile/lib/features/team/data/team_hub_repository.dart:398`). | both | backend-sql | P3 | tests/unit/backend/notifications-chat.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |

---

## A. Database: RPCs (final definitions)

### A10. Things and Court

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| RPC-001 | Given a caller with no actor row, when `create_thing(...)` (20260820133000:5) is called, then it raises "not authenticated". Given a blank title, then it raises "a Thing needs a title". | backend | backend-sql | P1 | tests/unit/backend/things-buckets.test.mjs |
| RPC-002 | Given a List where the caller is view_only, or an archived List, when `create_thing(p_list_id => L)` is called, then it raises "you cannot create a Thing in that List" (`kp.can_create_thing_in_list`). | backend | backend-sql | P1 | tests/unit/backend/things-buckets.test.mjs |
| RPC-003 | Given an assignee who is not connected to the caller, or an external actor, when `create_thing` is called, then `kp.enforce_connected_assignment` (20261013120000:337) raises 42501. | backend | backend-sql | P1 | tests/unit/explicit-connections-sql.test.mjs |
| RPC-004 | Given a List collaborator whose profile has no actor row, when they call `cancel_thing`, `set_due`, `set_owner_importance`, `sort_thing`, `set_personal_pace`, `set_work_status` or `reopen_thing` on the owner's Thing, then each raises. Today the comparison `<> v_me` is NULL-unsafe; see B-04. | backend | backend-sql | P1 | tests/unit/backend/things-buckets.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RPC-005 | Given a Thing waiting for Catch, when the current assignee calls `catch_thing(id, pace)` twice, then the second call is idempotent. A non-assignee gets an error (20260825091541:11). | backend | backend-sql | P1 | tests/unit/catch-and-start-rpc.test.mjs |
| RPC-006 | Given a visible, uncaught Thing, when the assignee calls `catch_and_start(id, NULL)` (20261207120000:10, INVOKER), then the Thing is caught and set to under_progress, with the default pace taken from the owner's importance. A non-viewer changes nothing. | backend | backend-sql | P1 | tests/unit/review-2d-sql.test.mjs |
| RPC-007 | Given `set_work_status` on an uncaught Thing, then it raises "Catch the Thing before changing Work Status". Setting the same status again is idempotent. | backend | backend-sql | P2 | tests/unit/katalist-rpc-routing.test.mjs (source); tests/unit/backend/things-buckets.test.mjs |
| RPC-008 | Given `sort_thing` on an already sorted Thing, then it raises "already sorted" (20260818143455:479), which the mobile app treats as replay success. | both | backend-sql | P2 | tests/unit/backend/things-buckets.test.mjs |
| RPC-009 | Given `set_personal_pace(id, NULL)` after Catch, then it raises "Personal Pace cannot be cleared once caught" (:409). | backend | backend-sql | P3 | tests/unit/set-personal-pace-retry.test.mjs (client); tests/unit/backend/things-buckets.test.mjs |
| RPC-010 | Given `reassign_thing` by someone who is neither the owner nor the caught current assignee, then it raises. When the owner reassigns, the Court placement of the previous holder is cleared. | backend | backend-sql | P1 | tests/unit/personal-court-lane-sql.test.mjs |
| RPC-011 | Given a cancelled Thing, when its owner calls `reopen_thing(id)`, then the Thing returns to not_started. Today the transition trigger blocks it; see B-11. | both | backend-sql | P2 | tests/unit/backend/things-buckets.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RPC-012 | Given `set_thing_description(id, doc, revision)` (20261014140000:48), when the caller is not the owner, the revision is stale, or the document breaks the rich-text schema, then it raises. On success the revision increments. | backend | backend-sql | P1 | tests/unit/thing-description-sql.test.mjs |
| RPC-013 | Given `set_my_court_lane(id, pace)` by someone who is not the holder, then it raises. Passing NULL clears the lane. The call never changes shared Thing fields. | backend | backend-sql | P2 | tests/unit/personal-court-lane-sql.test.mjs |
| RPC-014 | Given `add_thing_references(id, ids)` with more than 10 ids, or a source Thing the caller cannot view, then it raises. Repeating the call is ON CONFLICT DO NOTHING (20261009160000:31). | backend | backend-sql | P2 | tests/unit/backend/catalogue05-direct.test.mjs "RPC-014: …" (cap, invisible source, repeat, passes); tests/unit/coey-commit-replay.test.mjs (partial, older) |
| RPC-015 | Given `get_thing_references(id)` called by a non-viewer, then it returns nothing or raises. | backend | backend-sql | P3 | tests/unit/backend/things-buckets.test.mjs |
| RPC-016 | Given `reserve_thing_attachment(thing, client, name, staging_key)` (20260824122123:101), when the staging key does not start with `staging/<auth.uid()>/`, or the Thing already has 5 files (:169), then it raises. Reserving again with the same client id is idempotent. | both | backend-sql | P1 | tests/unit/backend/things-buckets.test.mjs |
| RPC-017 | Given `complete_thing_attachment(id, key)` where no `storage.objects` row exists for the key, then it raises (:224). After completion the row is `ready` and visible. | both | backend-sql | P1 | tests/unit/backend/things-buckets.test.mjs |
| RPC-018 | Given `abandon_pending_attachment` called by someone who did not reserve it, then it raises or affects nothing. | both | backend-sql | P2 | tests/unit/backend/things-buckets.test.mjs |
| RPC-019 | Given `get_thing_overview_stats(ids[], ts[], context)` with 0 or more than 500 ids, then it raises 22023. Counts include only rows the caller can see (INVOKER). | both | backend-sql | P1 | tests/unit/thing-overview-stats-sql.test.mjs, tests/e2e/staging/t06-rpc-readonly.spec.ts |
| RPC-020 | Given `get_trophy_activity_stats('Not/AZone')`, then it raises 22023, because the zone is checked against `pg_timezone_names`. | both | backend-sql | P3 | tests/unit/trophy-activity-stats-sql.test.mjs |
| RPC-021 | Given `doorman_mark_presented` or `dismiss_breakthrough` on a Thing the caller cannot view, then it raises. Repeating the call is ON CONFLICT (idempotent). | both | backend-sql | P3 | tests/unit/backend/things-buckets.test.mjs |
| RPC-022 | Given `assign_thing(id, actor)`, then it behaves exactly like `reassign_thing`, because it is a SQL wrapper (20260818143455:324). | both | backend-sql | P3 | tests/unit/backend/things-buckets.test.mjs |

### A11. Lists, membership, connections and identity

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| RPC-030 | Given owner A and an unconnected or blocking user B, when A calls `add_list_member(L, B, 'collaborator')` (20260818144945:218), then it raises. Today it succeeds; see B-01. | both | backend-sql | P1 | tests/unit/backend/identity-lists.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RPC-031 | Given a non-owner, when they call `add_list_member`, `change_list_role` or `remove_list_member`, then each raises "only the List Owner …". `remove_list_member` also lets a member remove themself. | both | backend-sql | P1 | tests/unit/backend/identity-lists.test.mjs |
| RPC-032 | Given `add_connected_list_member` (20260825125932:159) without a team connection, then it raises. | backend | backend-sql | P2 | tests/unit/backend/identity-lists.test.mjs |
| RPC-033 | Given `create_list(name, context, description, cover)` (20260916130000:10), when the caller is unauthenticated, then it raises. The 2-argument overload no longer exists, so calling it returns PGRST202. | both | backend-sql | P2 | tests/unit/coey-review-fixes-sql.test.mjs (partial); tests/unit/backend/identity-lists.test.mjs |
| RPC-034 | Given `set_list_cover` or `set_list_description` called by a non-owner, then 0 rows change (the owner check is in the WHERE clause). The test must assert the return value or error the clients expect. | both | backend-sql | P2 | tests/unit/backend/identity-lists.test.mjs |
| RPC-035 | Given `list_list_roster(L)` or `resolve_list_names(ids)` with a List the caller cannot view, then that List is omitted. | both | backend-sql | P2 | tests/unit/backend/identity-lists.test.mjs |
| RPC-036 | Given `get_list_overview_counts(ids)`, then counts cover only visible Lists (INVOKER). | both | backend-sql | P2 | tests/unit/list-overview-counts-sql.test.mjs |
| RPC-037 | Given `mark_list_read(L)` by an outsider, then it raises. Called twice with an older timestamp, `last_read_at` never moves backwards (`greatest()`). | both | backend-sql | P1 | tests/unit/review-2d-sql.test.mjs |
| RPC-038 | Given `send_contact_request(B)` called twice, or with B's actor id, then it returns the same pending row. A blocked pair raises, and a reciprocal send does not auto-accept. | both | backend-sql | P1 | tests/unit/explicit-connections-sql.test.mjs |
| RPC-039 | Given `respond_contact_request`, `cancel_contact_request`, `disconnect_contact`, `block_contact` and `unblock_contact`, then each enforces the requester or addressee role. Blocking hangs up live calls. | both | backend-sql | P1 | tests/unit/explicit-connections-sql.test.mjs, tests/unit/authenticated-calls-sql.test.mjs |
| RPC-040 | Given `find_person_for_connect(text)` with partial text, then nothing is returned. With an exact email, phone or handle it returns one minimal identity, and a blocked user looks the same as "not found". | both | backend-sql | P1 | tests/unit/explicit-connections-sql.test.mjs |
| RPC-041 | Given `find_person_for_connect` called 1,000 times in a row by one user, then a rate limit applies. Today there is none; see B-19. | backend | backend-sql | P3 | tests/unit/backend/identity-lists.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RPC-042 | Given `list_visible_identities()`, then the result is self, connections and request counterparts only, with email for self only. | both | backend-sql | P1 | tests/unit/explicit-connections-sql.test.mjs |
| RPC-043 | Given A blocked by B, when A calls `resolve_actor_identities`, `resolve_profile_identities` or `list_visible_profile_identities`, then B is absent. Today these functions have no block filter; see B-09. | both | backend-sql | P2 | tests/unit/backend/identity-lists.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RPC-044 | Given `list_team_directory()` (20260825102422:130), then it returns no `phone_e164` and no blocked pairs, or the function is revoked. Today it leaks phone numbers; see B-09. | backend | backend-sql | P1 | tests/unit/backend/identity-lists.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RPC-045 | Given `get_or_create_dm(B)` and `get_or_create_dm(B, context)` (both overloads granted), when A and B are unconnected, then the call raises 42501. A second call returns the same List. | both | backend-sql | P1 | tests/unit/explicit-connections-sql.test.mjs |
| RPC-046 | Given `create_group(name, members, context)` that includes an unconnected member, then it raises 42501. Duplicate member ids are ON CONFLICT DO NOTHING. | both | backend-sql | P1 | tests/unit/explicit-connections-sql.test.mjs (partial); tests/unit/backend/identity-lists.test.mjs |
| RPC-047 | Given `create_invitation(text)` and `revoke_invitation(id)`, then only the inviter can revoke. | both | backend-sql | P3 | tests/unit/backend/identity-lists.test.mjs |
| RPC-048 | Given `accept_list_invitation_server(hash, profile)` (service role), then membership is added but no connection is created. | backend | backend-sql | P2 | tests/unit/explicit-connections-sql.test.mjs |
| RPC-049 | Given `my_connect_handle()` and `rotate_connect_handle()`, then rotation returns a new unique handle and the old handle no longer resolves. | both | backend-sql | P3 | tests/unit/explicit-connections-sql.test.mjs (partial: my_connect_handle); tests/unit/backend/identity-lists.test.mjs |
| RPC-050 | Given `list_my_sessions()` and `revoke_my_session(id)` for another user's session id, then nothing is revoked and the call raises 22023. Only the caller's `auth.sessions` rows are listed. | both | backend-sql | P1 | tests/unit/backend/identity-lists.test.mjs |
| RPC-051 | Given `enforce_device_limit(3)` with 4 sessions, then the oldest session other than the current one is deleted. The session with `auth.jwt()->>'session_id'` is never deleted. | both | backend-sql | P1 | tests/unit/backend/identity-lists.test.mjs |
| RPC-052 | Given `claim_external_identity(phone)` for a phone in `auth.users.phone` that is not confirmed, then it raises. Today it checks equality, not `phone_confirmed_at`; see B-10. | backend | backend-sql | P2 | tests/unit/backend/identity-lists.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RPC-053 | Given `create_external_actor(name, phone, email)` called repeatedly by a user, then a rate limit applies, or the function is revoked because external assignment is forbidden. Today it is open; see B-10. | backend | backend-sql | P2 | tests/unit/bridge-authorization-sql.test.mjs (partial); tests/unit/backend/identity-lists.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| RPC-054 | Given `promote_thing_person_to_list(L, actor, role)` from a non-owner, or for a Thing outside L, then it raises. | backend | backend-sql | P3 | tests/unit/backend/identity-lists.test.mjs |

### A12. Buckets, snooze, Catch Up, morning brief, notifications and maintenance

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| RPC-060 | Given `create_bucket(name, context)` with no session, then it raises. `rename_bucket`, `delete_bucket` and `set_bucket_pinned` called by a non-owner change nothing. | both | backend-sql | P2 | tests/unit/backend/things-buckets.test.mjs |
| RPC-061 | Given `add_to_bucket(bucket, thing, list)` with both targets set, neither set, a Bucket owned by someone else, or a target the caller cannot view, then it raises (20260825102421:8). | both | backend-sql | P1 | tests/unit/katalist-foundation.test.mjs (source); tests/unit/backend/things-buckets.test.mjs |
| RPC-062 | Given `remove_from_bucket` called by a non-owner, then it raises. | both | backend-sql | P3 | tests/unit/backend/things-buckets.test.mjs |
| RPC-063 | Given `get_bucket_progress(ids)` with more than 500 ids, then it raises. Progress counts only visible items. | both | backend-sql | P2 | tests/unit/bucket-progress-sql.test.mjs |
| RPC-064 | Given `shred_for_me(type, id)` and then `restore_for_me`, then only the caller's view changes, and repeating either is idempotent. | both | backend-sql | P2 | tests/unit/katalist-foundation.test.mjs (source); tests/unit/backend/things-buckets.test.mjs |
| RPC-065 | Given `snooze_thing(id, ts)` with `ts` in the past, or on a Thing the caller cannot view, then it raises. A second snooze updates the same row (ON CONFLICT DO UPDATE). | both | backend-sql | P1 | tests/unit/backend/things-buckets.test.mjs |
| RPC-066 | Given `unsnooze_thing(id)`, then only the caller's own snooze row is deleted. | both | backend-sql | P2 | tests/unit/backend/things-buckets.test.mjs |
| RPC-067 | Given `snooze_breakthrough(id, ts)` on a Thing the caller cannot view, then it raises. | both | backend-sql | P3 | tests/unit/backend/things-buckets.test.mjs |
| RPC-068 | Given `list_catchup_moments()` (20261207120200:5), then only Things the caller can view appear. A date-only due is "due soon" during its own day. | both | backend-sql | P1 | tests/unit/review-2d-sql.test.mjs |
| RPC-069 | Given `surface_catchup_moment(key)` called twice, then exactly one receipt exists (ON CONFLICT DO NOTHING). | both | backend-sql | P2 | tests/unit/backend/notifications-chat.test.mjs |
| RPC-070 | Given `claim_morning_brief(context, tz)` before the local 07:00 threshold, then it raises. A second claim on the same day returns `claimed:false`. | both | backend-sql | P1 | tests/unit/morning-brief-receipts-sql.test.mjs |
| RPC-071 | Given `dismiss_morning_brief` with 2 or 3 arguments (both overloads exist), then each records `dismissed_at`, and it is a no-op without an earlier claim. | both | backend-sql | P2 | tests/unit/morning-brief-receipts-sql.test.mjs |
| RPC-072 | Given `nudge_thing(id, reason, text)` from a non-owner, on the caller's own Thing, or inside the `app_config` cooldown, then it raises. | both | backend-sql | P1 | tests/unit/katalist-freeze.test.mjs (source); tests/unit/backend/notifications-chat.test.mjs |
| RPC-073 | Given `list_nudgeable_things()`, then only visible, active, non-terminal Things owned by the caller are listed. | both | backend-sql | P2 | tests/unit/backend/notifications-chat.test.mjs |
| RPC-074 | Given `run_nudge_escalation()` as service_role, then caps and quiet hours (`kp.can_send`, `kp.in_quiet_hours`) are respected. Running it twice in one day creates no duplicate notifications. | backend | backend-sql | P1 | tests/unit/coey-followup-sql.test.mjs (partial); tests/unit/backend/notifications-chat.test.mjs (run_nudge_escalation is retired (D19) and returns 0; the test asserts service-only and no output) |
| RPC-075 | Given `run_daily_maintenance()` as service_role run twice in one day, then exactly one morning brief or spring-clean notification exists per profile. | backend | backend-sql | P2 | tests/unit/backend/notifications-chat.test.mjs |
| RPC-076 | Given `mark_notification_read(id)` on another user's notification, then nothing changes. `mark_all_notifications_read()` and `unread_notification_count()` are scoped to the caller. | both | backend-sql | P2 | tests/unit/backend/notifications-chat.test.mjs |
| RPC-077 | Given `claim_list_message_push(message)` called twice, then exactly one claim succeeds. | backend | backend-sql | P1 | tests/unit/chat-migration-sql.test.mjs |
| RPC-078 | Given a comment insert, when `notify_on_thing_comment` (20261207100000:14) fires, then the participants receive a notification whose payload includes `comment_id` and a preview, and the author receives none. | backend | backend-sql | P2 | tests/unit/notification-comment-preview.test.mjs (client) |
| RPC-079 | Given `pin_list_message(id, true)` from a view_only member, then it raises. An owner or collaborator succeeds. | both | backend-sql | P2 | tests/unit/backend/notifications-chat.test.mjs |
| RPC-080 | Given `create_list_meeting` or `cancel_list_meeting` from a non-participant, or with end before start, then it raises. `get_my_upcoming_meetings(n)` lists only visible Lists. | both | backend-sql | P2 | tests/unit/meeting-reminder-timezone.test.mjs (client); tests/unit/backend/notifications-chat.test.mjs |
| RPC-081 | Given `get_hub_conversation_page` (3- and 4-argument overloads) and `get_hub_unread_counts`, then each returns only conversations the caller can see. Invalid paging raises 22023. | both | backend-sql | P1 | tests/unit/hub-conversation-page-sql.test.mjs, tests/e2e/staging/t06-rpc-readonly.spec.ts |
| RPC-082 | Given `ring_call(L, ids, type)` with more than 50 recipients, from someone who is not a party, or to a blocked peer, then the call raises or filters those recipients out. | both | backend-sql | P1 | tests/unit/authenticated-calls-sql.test.mjs |
| RPC-083 | Given `can_receive_call(L, from)`, then it returns false for blocked pairs and for DMs between unconnected users. | both | backend-sql | P2 | tests/unit/coey-rereview-fixes-sql.test.mjs |

### A13. Coey, scheduling, Code Activity, QA, Designs and Bridge RPCs

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| RPC-100 | Given `coey_create_things(submission, items)` with 0 items, more than 25 items, or an unconnected assignee, then it raises 22023 or 42501. Replaying the same submission key returns the same ids with `replayed:true`. | both | backend-sql | P1 | tests/unit/coey-scheduling-sql.test.mjs, tests/unit/coey-commit-replay.test.mjs |
| RPC-101 | Given `coey_promise`, `coey_flag_blocker`, `coey_unblock`, `coey_serve_back`, `coey_wrong_person`, `coey_set_pace` and `coey_resolve_holder`, then each enforces its holder, sender or recipient rule and its enum validation (`p_kind` is sender or third_party; pace is urgent, normal or chill). | both | backend-sql | P1 | tests/unit/coey-scheduling-sql.test.mjs, tests/unit/coey-review-fixes-sql.test.mjs |
| RPC-102 | Given `set_my_calendar(json)` and `get_calendars(ids)`, then `get_calendars` returns only self and connected profiles, at most 200. | both | backend-sql | P2 | tests/unit/coey-scheduling-sql.test.mjs |
| RPC-103 | Given `record_check_dismissal(key)` called twice, then one row exists. | both | backend-sql | P3 | tests/unit/backend/notifications-chat.test.mjs |
| RPC-104 | Given `coey_save_conversation(id, state, revision, meta)` (INVOKER) with a stale revision, then it raises 40001. Another user's id raises 42501, and oversize state raises 22023. | web | backend-sql | P2 | tests/unit/coey-conversation-persistence.test.mjs |
| RPC-105 | Given `kp.coey_scheduler_tick()`, then it reads the secret from `vault.decrypted_secrets` and calls `net.http_post` to `/api/jobs/coey-followups`. The `cron.schedule` runs every 5 minutes (20261013220000:59-86). | backend | backend-sql | P2 | tests/unit/backend/catalogue05-direct.test.mjs "RPC-105: …" (cron.job schedule, vault secret, https-only URL, not client-callable; passes); tests/unit/coey-followup-sql.test.mjs (partial, older) |
| RPC-106 | Given `claim_coey_pushes(n)` and `finish_coey_push(id, ok, err)` as service_role, then no push is claimed twice. | backend | backend-sql | P3 | tests/unit/backend/notifications-chat.test.mjs |
| CODE-001 | Given `code_activity_start_authorization(L, …)` from a non-owner, then it raises 42501. When the List is already connected, it raises 23505; when rate limited, 54000 (20261007180021:140). | web | backend-sql | P1 | tests/unit/code-activity-server.test.mjs (mocked RPC); tests/unit/backend/storage-features-contract.test.mjs |
| CODE-002 | Given `code_activity_connect` and `code_activity_disconnect(L, confirm)` from a non-owner, then each raises 42501. | web | backend-sql | P1 | tests/unit/backend/storage-features-contract.test.mjs "CODE-002: …" (connect and disconnect from a non-owner, unconfirmed disconnect; passes); tests/unit/code-activity-server.test.mjs (partial, older: connect only) |
| CODE-003 | Given `code_activity_feed(L, cursor_ts, cursor_id, n)` and `code_activity_change_for_read` by a non-viewer, or while the feature flag is off, then nothing is returned. | web | backend-sql | P1 | tests/unit/code-activity-activity.test.mjs (mocked); tests/unit/backend/storage-features-contract.test.mjs |
| CODE-004 | Given `code_activity_begin_refresh(L)` from a view_only member, then it raises 42501. Within the lease it raises 55006; over the rate limit, 54000. | web | backend-sql | P2 | tests/unit/code-activity-activity.test.mjs (mocked); tests/unit/backend/storage-features-contract.test.mjs |
| CODE-005 | Given `confirm_code_activity_workspace_thing(…)` replayed with the same key, then it returns the same `o_thing_id` with `o_replayed = true`. A non-creator raises 42501. | web | backend-sql | P1 | tests/unit/code-activity-workspace-server.test.mjs (mocked) |
| CODE-006 | Given `code_activity_server_take_budget(installation, cost, interactive)`, then once the hourly 700 background / 300 interactive budget is spent, further calls are refused. | web | backend-sql | P2 | tests/unit/code-activity-webhook.test.mjs (mocked); tests/unit/backend/storage-features-contract.test.mjs |
| CODE-007 | Given `code_activity_server_apply_installation_event` with too many repository ids, then it raises 22023. | web | backend-sql | P3 | tests/unit/code-activity-webhook.test.mjs (mocked); tests/unit/backend/storage-features-contract.test.mjs |
| CODE-008 | Given `code_activity_assignee_candidates(L)` from a non-creator, then it raises. | web | backend-sql | P3 | tests/unit/backend/storage-features-contract.test.mjs |
| QA-001 | Given `qa_save_account(…)` from a collaborator without the manage grant, then it raises 42501. Unknown ids raise P0002. | web | backend-sql | P1 | tests/unit/qa-schema-sql.test.mjs |
| QA-002 | Given `qa_account_access(id)` with no session, then it raises 28000. Grants follow live membership, and revoking access takes effect immediately. | web | backend-sql | P1 | tests/unit/qa-schema-sql.test.mjs |
| QA-003 | Given `qa_register_build` called twice with the same identifier, then the same build is returned. | web | backend-sql | P2 | tests/unit/qa-schema-sql.test.mjs |
| QA-004 | Given `qa_create_run` or `qa_create_retest_run` with the same idempotency key, then one run exists. A retest on the same build raises 22023 `same_build`. | web | backend-sql | P1 | tests/unit/qa-schema-sql.test.mjs |
| QA-005 | Given `qa_record_attempt` on a run that is not active, then it raises 55000. A fail or blocked attempt without notes raises 22023, and the same idempotency key does not duplicate the attempt. | web | backend-sql | P1 | tests/unit/qa-schema-sql.test.mjs |
| QA-006 | Given `qa_complete_run(id, accept_blocked, accept_not_run)` with remaining blocked or not-run cases that were not accepted, then it raises 55000. | web | backend-sql | P2 | tests/unit/qa-schema-sql.test.mjs |
| QA-007 | Given `qa_begin_evidence` with a MIME type outside the allow-list, or a size outside 1..26,214,400 bytes, then it raises 22023. | web | backend-sql | P1 | tests/unit/qa-schema-sql.test.mjs |
| QA-008 | Given `qa_bulk_update_cases` with more than 500 ids, or `qa_import_cases` with more than 1,000 rows, then each raises 22023. | web | backend-sql | P2 | tests/unit/qa-schema-sql.test.mjs |
| QA-009 | Given `qa_link_thing(run_case, thing)` with a Thing in another List, then the guard raises P0002. Repeating the call is ON CONFLICT DO NOTHING. | web | backend-sql | P2 | tests/unit/qa-schema-sql.test.mjs |
| QA-010 | Given `qa_archive_account`, `qa_archive_case`, `qa_unlink_thing` and `qa_delete_view` from a non-manager or another user, then each raises. | web | backend-sql | P2 | tests/unit/backend/storage-features-contract.test.mjs "QA-010: …" (builds a QA run fixture: build, run, run case and a linked Thing via qa_link_thing; qa_unlink_thing, qa_archive_account, qa_archive_case and qa_delete_view refused for a view_only member and an outsider; the manager can unlink; passes) |
| DES-001 | Given `create_design_folder`, `add_design_resource`, `update_design_resource`, `set_design_resource_archived`, `link_design_thing` or `unlink_design_thing` from a view_only member, an outsider or anon, then each raises 42501, P0002 or 28000. | web | backend-sql | P1 | tests/unit/design-resources-sql.test.mjs |
| DES-002 | Given `add_design_resource` with a URL that is not an approved Figma URL, then `kp.parse_figma_url` raises 22023 with a machine-readable hint. Derived fields are re-derived even for privileged writers. | web | backend-sql | P1 | tests/unit/design-resources-sql.test.mjs |
| DES-003 | Given `set_design_cover(id, key)` where the key is outside `<list>/<design>/` or no object exists, then it raises 23514 or P0002. On success it returns the previous key. | web | backend-sql | P1 | tests/unit/design-covers-sql.test.mjs |
| DES-004 | Given an archived List or an archived design, when a design write is attempted, then it raises 55000. | web | backend-sql | P2 | tests/unit/design-resources-sql.test.mjs |
| DES-005 | Given `set_design_favorite` from a view_only member, then it succeeds and is personal to them. | web | backend-sql | P3 | tests/unit/design-resources-sql.test.mjs |
| RPC-110 | Given `issue_bridge_grant(thing)` from a non-owner, then it raises. `list_bridge_grants` and `revoke_bridge_grant` from a non-owner also raise. | web | backend-sql | P1 | tests/unit/bridge-authorization-sql.test.mjs (issue only); tests/unit/backend/storage-features-contract.test.mjs |
| RPC-111 | Given `bridge_redeem_token(raw)` with an expired, revoked or consumed token, then every case fails with the same generic error. A valid token issues a new session and records `first_used_at` once. | web | backend-sql | P1 | tests/unit/bridge-authorization-sql.test.mjs |
| RPC-112 | Given `bridge_act(session, action)` moving status backwards, changing status before Catch, or acting on a terminal Thing, then it raises. | web | backend-sql | P1 | tests/unit/bridge-authorization-sql.test.mjs, tests/unit/bridge-visible-status-actions.test.mjs |
| RPC-113 | Given `bridge_comment(session, body, client_token)` replayed, then one comment exists. The 2-argument overload still works. | web | backend-sql | P2 | tests/unit/bridge-authorization-sql.test.mjs |

---

## B. Server API routes (`src/routes/api/**`)

Shared helpers referenced below:

| Helper | Location | Behaviour |
|---|---|---|
| H1 | `requireAssistantUser`, `src/lib/assistant-route.server.ts:14-25` | Missing token returns 401 "Authentication required."; an invalid token returns 401 "Invalid or expired session."; missing Supabase env returns 500. |
| H2 | `requireUser`, `server/lib/require-user.ts:11-39` | Throws h3 401. Missing env throws a plain Error, which becomes a 500. |
| H3 | `authenticate`, `src/features/code-activity/server/http.server.ts:27-41` | Returns 401 `{error:"unauthorized"}`. It also returns 401 when env is missing. |
| H4 | Inline `supabaseAdmin.auth.getUser` | Returns 401 `{error:"unauthorized"}`. Every later read uses the service role. |
| H5 | `katalist_bridge` cookie | HttpOnly, Secure, SameSite=Lax. |
| H6 | GitHub HMAC | Checked in constant time. |
| H7 | In-memory, per-instance rate limiter | `server/lib/assistant-limits.ts:13-27`. |

### B1. Shared authentication, method and body handling

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| API-001 | Given any H1 route (assistant/*, coey/*, link-preview, things/improve-description) without `Authorization`, then it returns 401 `{"message":"Authentication required."}` with `cache-control: no-store`. | both | web-unit | P1 | tests/unit/assistant-nudge-route.test.mjs (nudge only) |
| API-002 | Given an H1 route with an expired or forged bearer token, then it returns 401 "Invalid or expired session." and makes no data call. | both | web-unit | P1 | tests/unit/api-auth-validation.test.mjs |
| API-003 | Given an H2 h3 route (buckets/add-item, lists/*, people/directory, qa/*, things/complete-attachment, reopen, sign-attachments) without a token, then it returns 401 with h3 JSON. | both | web-unit | P1 | tests/unit/qa-credentials-handlers.test.mjs (qa only) |
| API-004 | Given H2 with `SUPABASE_URL` unset, then it returns 500 with a generic body; no stack trace and no env name. | backend | web-unit | P3 | tests/unit/api-auth-validation.test.mjs |
| API-005 | Given H3 (code-activity) with Supabase env unset, then it returns 503, not 401. Today it returns 401 (http.server.ts:33); see B-27. | web | web-unit | P3 | tests/unit/api-auth-validation.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-006 | Given any route, when it is called with a method it does not register (for example GET on `/api/assistant/query`), then it returns 404 or 405 and never runs a handler. | backend | web-unit | P2 | tests/e2e/preview/backend-security-platform-catalogue05.spec.ts "API-006: …" (request level against the real TanStack Start handler on the dev preview); tests/unit/api-auth-validation.test.mjs "API-006: …" (handler table); some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-007 | Given `readBoundedJson` (64 KiB default) with a body over the limit and no `Content-Length`, then it rejects with 413 without buffering the full body. Today it buffers first (assistant-limits.ts:83-88); see B-26. | backend | web-unit | P3 | tests/unit/api-auth-validation.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-008 | Given a JSON body of `null` to `/api/assistant/nudge`, `/api/auth/phone-login` or `/api/coey/conversation`, then the route returns 400. Today these return 502 or 500; see B-25. | both | web-unit | P3 | tests/unit/api-auth-validation.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-009 | Given the H7 limiter, when the 21st query in one minute from the same user reaches `/api/assistant/query` or `/stream`, then it returns 429. The 31st action preview or confirm also returns 429. | both | web-unit | P2 | tests/unit/assistant-testplan.test.mjs (partial); tests/unit/api-auth-validation.test.mjs |
| API-010 | Given no route sets `Access-Control-*` headers, when a cross-origin preflight `OPTIONS` reaches any `/api/*` route, then no CORS allow header is returned. | backend | web-unit | P2 | tests/e2e/preview/backend-security-platform-catalogue05.spec.ts "API-010: …" (request level: OPTIONS, GET and POST from another Origin get no Access-Control-Allow-Origin, -Credentials or -Expose-Headers; passes. Under `vite dev` only, Vite's own cors middleware answers OPTIONS with Allow-Methods and no Allow-Origin, which grants nothing; production has no such middleware); tests/unit/api-auth-validation.test.mjs "API-010: …" (source and handler table) |

### B2. Auth, version and maintenance routes

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| API-020 | Given `GET /api/auth/login-config` with `KATALIST_PHONE_AUTH_MODE=sms`, then the body is `{mode:"sms", staticCode:null, maintenance}` with no-store. | both | web-unit | P1 | tests/unit/phone-sms-otp.test.mjs |
| API-021 | Given `KATALIST_PHONE_AUTH_MODE=static` and a valid six-digit `KATALIST_STATIC_LOGIN_CODE`, then login-config returns the code. This is by design and must never happen when `KATALIST_ENV=production`. | both | web-unit | P1 | tests/unit/phone-only-login.test.mjs (partial); tests/unit/api-auth-validation.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-022 | Given `NODE_ENV=production`, `KATALIST_PHONE_AUTH_MODE` unset and `VITE_KATALIST_FIXED_OTP=111111`, then `phoneAuthConfig()` returns mode `off` (server/lib/phone-auth.ts:33-37). | backend | web-unit | P1 | tests/unit/local-fixed-otp-auth.test.mjs (partial); tests/unit/api-auth-validation.test.mjs |
| API-023 | Given `POST /api/auth/phone-login` with an invalid phone, a wrong code, more than 10 attempts per number or more than 30 per IP in 15 minutes, a disabled mode, or maintenance on, then it returns 400 `invalid_phone`, 401 `wrong_code`, 429 with retry-after, 404 or 503 respectively. | both | web-unit | P1 | tests/unit/phone-auth-server.test.mjs, tests/unit/authenticated-calls-sql.test.mjs (limiter) |
| API-024 | Given phone-login, when the submitted code is checked, then the comparison uses `timingSafeEqual` after a `/^\d{6}$/` check (phone-auth.ts:59-62). | backend | web-unit | P2 | tests/unit/phone-auth-server.test.mjs (partial); tests/unit/api-auth-validation.test.mjs |
| API-025 | Given phone-login behind a proxy that does not overwrite `x-forwarded-for`, when the header is spoofed, then the per-IP limiter still counts the real client. Today the first XFF value is trusted (phone-login.ts:9-11); see B-20. | backend | manual-device | P3 | tests/unit/api-catalogue05-direct.test.mjs "API-025: …" (2 tests: a forged first X-Forwarded-For value gives the same client a new per-IP limiter key; x-real-ip wins when set); deployed-proxy half manual: docs/testing/manual/05-backend-security-platform.md M-BSP-04 (reason: needs a preview deployment behind the real Vercel or Netlify proxy; not yet run); some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-026 | Given `GET /api/version`, then it returns 200 `{commit, deployment}` with no-store and no auth. `commit` is `KATALIST_BUILD_SHA`, else `VERCEL_GIT_COMMIT_SHA`, else "unknown". | both | web-unit | P2 | tests/unit/api-auth-validation.test.mjs |
| API-027 | Given `KATALIST_MAINTENANCE=true`, when any `/api/*` route other than `/api/version` is called, then it is blocked before the application runs (src/lib/reset-controls.server.ts:7-9; server/middleware/00-reset-maintenance.ts). `/api/version` still answers. | both | web-unit | P1 | tests/unit/reset-fences.test.mjs |
| API-028 | Given the Vite dev server with maintenance on, then `/api/version` is still served, matching production. Today the dev middleware blocks it (vite.config.ts:16-23); see B-28. | web | web-unit | P3 | tests/unit/platform-shell.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |

### B3. Cron and job routes

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| API-040 | Given `/api/jobs/daily-maintenance` or `/api/jobs/escalate-nudges` with `CRON_SECRET` unset, then both return 401 even when a bearer token is sent. | backend | web-unit | P1 | tests/unit/reset-fences.test.mjs (source); tests/unit/api-cron-secrets.test.mjs |
| API-041 | Given those two routes with the wrong secret in either `Authorization: Bearer` or `x-cron-secret`, then they return 401. The comparison should be constant time; today it uses `===` (daily-maintenance.ts:18-21, escalate-nudges.ts:14-17); see B-12. | backend | web-unit | P2 | tests/unit/api-cron-secrets.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-042 | Given `KATALIST_BACKGROUND_JOBS_ENABLED` not set to "true", or maintenance on, then every job route returns 503 `background_jobs_disabled` before any database access, even with a valid secret. | backend | web-unit | P1 | tests/unit/reset-fences.test.mjs |
| API-043 | Given `escalate-nudges` with 600 pending notifications and FCM failing for some, then only sent rows get `pushed_at`, and rows beyond 500 are processed on the next run. Today all fetched rows are stamped, and there is no paging (escalate-nudges.ts:33-39, 68-72); see B-21. | backend | web-unit | P2 | tests/unit/api-cron-secrets.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-044 | Given `/api/jobs/coey-followups` with either `COEY_SCHEDULER_SECRET` or `CRON_SECRET` in bearer or `x-cron-secret`, then it authorises with `timingSafeEqual` after a length check. With both unset, it returns 401. | backend | web-unit | P1 | tests/unit/api-cron-secrets.test.mjs |
| API-045 | Given `/api/jobs/code-activity-drain` with a secret shorter than 16 characters or unset, then it returns 401 (drain.server.ts:25-30). | backend | web-unit | P2 | tests/unit/code-activity-webhook.test.mjs |
| API-046 | Given `/api/qa/evidence/cleanup` with the wrong bearer token, then it returns 401 `not_authenticated` (plain `!==`, cleanup.post.ts:14; see B-12). | backend | web-unit | P2 | tests/unit/qa-evidence-handlers.test.mjs; tests/unit/api-cron-secrets.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-047 | Given `vercel.json`, then the crons are exactly `/api/jobs/daily-maintenance` at "15 3 * * *" and `/api/jobs/escalate-nudges` at "30 3 * * *". Both routes exist, and coey-followups is not on Vercel. | backend | web-unit | P2 | tests/unit/vercel-crons.test.mjs |
| API-048 | Given cron routes answer 500, then the body has no raw database `error.message`. Today it is echoed (daily-maintenance.ts:28, escalate-nudges.ts:24); see B-14. | backend | web-unit | P3 | tests/unit/api-cron-secrets.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |

### B4. Assistant, Coey and link-preview routes (authentication and validation only)

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| API-060 | Given `/api/assistant/action/preview` with more than 20 targets, a target that is not a UUID, or an unknown action, then it returns 400. | both | web-unit | P1 | tests/unit/assistant-testplan.test.mjs |
| API-061 | Given `/api/assistant/action/confirm` with a token whose `uid` is another user, then it returns 403. An expired token returns 410; an `idempotencyKey` outside 8-100 characters returns 400; a token over 20,000 characters returns 400. | both | web-unit | P1 | tests/unit/assistant-testplan.test.mjs |
| API-062 | Given confirm replayed with the same idempotency key within 10 minutes, then the cached result is returned and no RPC runs again. | both | web-unit | P2 | tests/unit/assistant-testplan.test.mjs (partial); tests/unit/api-assistant-coey-routes.test.mjs |
| API-063 | Given `ASSISTANT_ACTION_SECRET` unset in production, then preview and confirm return 503. They should not fall back to `CRON_SECRET`, which they do today (assistant-actions.ts:111); see B-18. | backend | web-unit | P2 | tests/unit/api-assistant-coey-routes.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-064 | Given `/api/assistant/nudge` with `actorId` not equal to the Thing assignee, 0 or more than 20 thingIds, or a message over 500 characters, then it returns 409, 400 and truncates respectively. RPC messages are not echoed verbatim (today they are, at :69 and :78). | both | web-unit | P2 | tests/unit/assistant-nudge-route.test.mjs |
| API-065 | Given `/api/assistant/query` or `/stream` with a question of 0 or more than 800 characters, then it returns 400. The 12 s facts deadline returns 504, and a client abort returns 499. | both | web-unit | P1 | tests/unit/assistant-testplan.test.mjs, tests/unit/assistant-stream.test.mjs |
| API-066 | Given `/api/assistant/stream` with a `listId` the caller cannot view, then no facts from that List appear, because reads use the RLS client. | both | web-unit | P1 | tests/unit/api-assistant-coey-routes.test.mjs |
| API-067 | Given `/api/assistant/voice-config` or `/api/coey/capabilities`, then the body has booleans and fixed reason strings only. No key, model id or URL appears, and no `SARVAM_API_KEY` value. | both | web-unit | P1 | tests/e2e/preview/coey-voice.spec.ts (partial), tests/unit/coey-conversation-contract.test.mjs (module); tests/unit/api-assistant-coey-routes.test.mjs |
| API-068 | Given `/api/coey/interpret` with a mismatched `schema_version`, then it returns 409. Over 16 KiB returns 413, and the 91st call in a minute returns 429. | both | web-unit | P2 | tests/unit/magic-box-coey-flow.test.mjs (partial); tests/unit/api-assistant-coey-routes.test.mjs |
| API-069 | Given `/api/coey/prepare-thought`, when a PostgREST error, model JSON parse error or fetch error occurs, then the client gets a generic 502 without `e.message`. Today the message leaks (prepare-thought.ts:41-45); see B-13. | both | web-unit | P1 | tests/unit/api-assistant-coey-routes.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-070 | Given `/api/coey/conversation`: if durable storage is disabled, it returns 503; an invalid id returns 400; another user's id returns 404; a revision conflict returns 409; state over 64,000 characters returns 413; the 21st POST in a minute returns 429. | web | web-unit | P2 | tests/unit/api-assistant-coey-routes.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-071 | Given `/api/coey/reference-images` with a query of 0 or more than 160 characters, then it returns 400, not 502 (today 502, reference-images.ts:27-35). | web | web-unit | P3 | tests/unit/coey-reference-images.test.mjs (module); tests/unit/api-assistant-coey-routes.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-072 | Given `/api/link-preview?url=` with `http://127.0.0.1`, `http://10.0.0.1`, `http://[::1]`, `http://x.internal`, `http://user@host`, port 8080 or `file:` (server/lib/link-preview.ts:50-69), then it returns 400 `{preview:null}` with no network call. | web | web-unit | P1 | tests/unit/link-preview.test.mjs |
| API-073 | Given a public hostname whose DNS resolves to a private address, or a redirect chain of more than 3 hops, or a redirect to a private host, then the fetch is refused at socket lookup (server/lib/website-preview.ts:21-37, 95-100). | web | web-unit | P1 | tests/unit/link-preview.test.mjs (partial); tests/unit/api-link-preview-ssrf.test.mjs |
| API-074 | Given an upstream that drips bytes slowly, then the preview ends within a fixed total deadline. Today there is only a socket idle timeout (website-preview.ts:49); see B-29. | web | web-unit | P3 | tests/unit/api-link-preview-ssrf.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-075 | Given `/api/things/improve-description` with a body over 64,000 bytes, then it returns 413. The 9th call in a minute returns 429, a non-owner gets 403, and an upstream failure gives a neutral 502 or 504. | both | web-unit | P1 | tests/unit/description-improve-route.test.mjs |

### B5. Lists, Buckets, Things, people and push routes (authentication and validation only)

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| API-090 | Given `/api/buckets/add-item` without `bucketId`, or without both `thingId` and `listId`, then it returns 400. An RPC error returns 403 without the raw message (today the message is echoed, add-item.post.ts:28). | both | web-unit | P2 | tests/unit/api-lists-things-routes.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-091 | Given `/api/lists/add-member` with a `personId` that matches a demo persona only by substring (for example "a"), in a non-demo deployment, then no service-role lookup or `auth.admin.createUser` happens and the route returns 404. Today it does both (add-member.post.ts:39-62); see B-05. | both | web-unit | P1 | tests/unit/api-lists-things-routes.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-092 | Given `/api/lists/add-member`, `change-role` or `remove-member` from a non-owner, then it returns 403 without the RPC's raw text. A missing field returns 400. | both | web-unit | P2 | katalist_mobile/test/features/lists/list_detail_test.dart (fake); tests/unit/api-lists-things-routes.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-093 | Given `/api/lists/resolve-names` with `listIds` that is not an array, or more than 500 ids, then it returns 400. Today it throws a TypeError (500) and has no limit (resolve-names.post.ts:11). A database error should not return 200 `{ok:false, error}` (:24). | both | web-unit | P3 | tests/unit/api-lists-things-routes.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-094 | Given `/api/people/directory`, then only `list_visible_identities` rows for the caller are returned, with email for self only. | both | web-unit | P2 | tests/unit/api-lists-things-routes.test.mjs |
| API-095 | Given `/api/things/complete-attachment` from someone other than the uploader, then it returns 403. A key not equal to the database's staging or storage key returns 400. A 500 does not echo storage or RPC messages (today it does, at :57 and :67). | both | web-unit | P1 | tests/unit/api-lists-things-routes.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-096 | Given `/api/things/sign-attachments` with more than 100 paths, a path outside `things/`, or a Thing the caller cannot see, then those paths are refused, and signed URLs expire after 3,600 s. | both | web-unit | P1 | tests/unit/thing-attachment-batch-signing.test.mjs (client); tests/unit/api-lists-things-routes.test.mjs |
| API-097 | Given `/api/things/reopen` from a non-owner, then it returns 403; an unknown Thing returns 404. For a cancelled Thing, the result is a defined outcome. Today the service-role UPDATE (reopen.post.ts:50-61) is blocked by the transition trigger; see B-11. | both | web-unit | P1 | tests/unit/api-lists-things-routes.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-098 | Given `/api/things/notify-mention` with a comment whose author is not the caller, then it returns 403. Each mention is pushed at most once, because `payload->>pushed_at` is claimed atomically. | both | web-unit | P2 | tests/unit/api-lists-things-routes.test.mjs |
| API-099 | Given `/api/nudges/notify` from a non-owner, then it returns 403. When no `nudge_thing` was recorded in the cooldown window, then no push is sent. Today a push is sent regardless and without a limit; see B-06. | both | web-unit | P1 | tests/unit/api-lists-things-routes.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-100 | Given `/api/hub/notify-message` with a message that is not authored by the caller, deleted, of a kind other than `message`, or from another List, then it returns 403 or 404. A second call sends no second push (`claim_list_message_push`). | both | web-unit | P1 | tests/unit/api-lists-things-routes.test.mjs |
| API-101 | Given `/api/calls/ring` with more than 50 `memberIds` or an unknown `callType`, then it returns 400. A non-party gets the same response as an unknown List; today 404 comes before the membership check, which is an existence oracle (ring.ts:31-36); see B-23. | both | web-unit | P2 | katalist_mobile/test/features/calls/call_controllers_test.dart (fake); tests/unit/api-lists-things-routes.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| API-102 | Given `/api/push/test`, then it sends only to the caller's own `device_tokens`. With no tokens it returns 409; without `FIREBASE_SERVICE_ACCOUNT` it returns 503. | both | web-unit | P2 | tests/unit/api-push-fcm.test.mjs |

### B6. QA, Code Activity, Bridge and webhook routes

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| QA-020 | Given `/api/qa/credentials/save` with a label over 120 characters, role over 80, username over 320, instructions over 2,000, or more than 200 role or UUID entries, then it returns 400. The password is never echoed back. | web | web-unit | P1 | tests/unit/qa-credentials-handlers.test.mjs |
| QA-021 | Given `/api/qa/credentials/secret` when `qa_account_access.can_use` is false, then it returns 403 and the denial is audited. The 31st call in a minute returns 429 (server/lib/qa/http.ts:97-103). | web | web-unit | P1 | tests/unit/qa-credentials-handlers.test.mjs |
| QA-022 | Given `QA_VAULT_KEYS` unset or malformed, then save and secret return 503, and the error contains no key material. `/api/qa/credentials/status` returns only `{vaultConfigured}`. | web | web-unit | P1 | tests/unit/qa-vault.test.mjs, tests/unit/qa-credentials-handlers.test.mjs |
| QA-023 | Given `/api/qa/credentials/archive` where the service-role secret delete fails, then it returns 502, not success. | web | web-unit | P2 | tests/unit/quality-qa.test.mjs |
| QA-024 | Given `/api/qa/evidence/finalize` from someone other than the creator, then it returns 403. A size or type mismatch with the stored object returns 422. | web | web-unit | P1 | tests/unit/qa-evidence-handlers.test.mjs |
| QA-025 | Given `/api/qa/evidence/sign` with more than 50 ids or ids the caller cannot read, then only readable `ready` rows are signed, with a TTL of 300 s. | web | web-unit | P1 | tests/unit/qa-evidence-handlers.test.mjs |
| QA-026 | Given `/api/qa/evidence/abort` when storage removal fails, then it does not report success. | web | web-unit | P2 | tests/unit/quality-qa.test.mjs |
| CODE-020 | Given every code-activity route without a bearer token, then it returns 401 `{error:"unauthorized"}` with `Cache-Control: private, no-store` and `nosniff`. | web | web-unit | P1 | tests/unit/code-activity-server.test.mjs (partial); tests/unit/api-code-activity-routes.test.mjs |
| CODE-021 | Given `GET /api/code-activity/commit-detail` with a sha that does not match `^[0-9a-f]{40,64}$`, `compare` with an invalid ref, or `commits` with a path containing `..`, a leading `/` or more than 255 characters, then each returns 400. | web | web-unit | P2 | tests/unit/api-code-activity-routes.test.mjs |
| CODE-022 | Given `branches`, `change-stats`, `deployments` or `commits` for a List where `code_activity_connection_status` denies access, then no service-role connection read and no GitHub call happens (`authorizeProviderRead`, workspace.server.ts:64-84). | web | web-unit | P1 | tests/unit/api-code-activity-routes.test.mjs |
| CODE-023 | Given `POST /api/code-activity/github/authorize/start` from a non-owner, then it returns 403. On success it sets a nonce cookie with `Path=/api/code-activity; HttpOnly; Secure; SameSite=Lax; Max-Age=600`. | web | web-unit | P1 | tests/unit/code-activity-flow-ui.test.mjs (partial); tests/unit/api-code-activity-routes.test.mjs |
| CODE-024 | Given `GET /api/code-activity/github/authorize/callback` with a bad state, a missing or duplicate nonce cookie, or a replayed state, then it returns a neutral 400 and clears the cookie. On success it redirects only to `/lists/<uuid>?codeActivity=<fixed>`, so there is no open redirect. | web | web-unit | P1 | tests/unit/code-activity-server.test.mjs (handleCallback) |
| CODE-025 | Given `POST /api/code-activity/connection` without the nonce cookie, or with a proof bound to another List or profile, then it returns 403 or 409. DELETE without `confirm:true` returns 400. | web | web-unit | P1 | tests/unit/code-activity-flow-ui.test.mjs (partial); tests/unit/api-code-activity-routes.test.mjs |
| CODE-026 | Given `POST /api/code-activity/changes/draft` or `/summary` with consent off, then it returns 403. Over the database rate limit (SQLSTATE 54000) it returns 429, and consent is re-checked after the model call. | web | web-unit | P1 | tests/unit/api-code-activity-routes.test.mjs "CODE-026: changes/draft|summary …" (consent off 403, SQLSTATE 54000 429, consent re-checked after the model call, for both routes; passes); tests/unit/code-activity-ai.test.mjs (draft, older) |
| CODE-027 | Given `POST /api/code-activity/drafts/confirm` or `/workspace-confirm` with a title of 0 or more than 300 characters, notes over 8,000, a bad importance value or a bad ISO date, then it returns 400. | web | web-unit | P2 | tests/unit/code-activity-workspace-server.test.mjs (partial); tests/unit/api-code-activity-routes.test.mjs |
| CODE-028 | Given `POST /api/public/code-activity/github/webhook`: a missing secret returns 503; a body over 2 MiB returns 413 before parsing; a bad HMAC returns 401; ping returns 200; an unknown event returns 202; a delivery id that is not a UUID returns 400; invalid UTF-8 returns 400. | web | web-unit | P1 | tests/unit/code-activity-webhook.test.mjs |
| CODE-029 | Given the same GitHub delivery id sent twice, then the second delivery is recorded as a duplicate and applied once. | web | web-unit | P1 | tests/unit/code-activity-webhook.test.mjs |
| API-120 | Given `/api/public/bridge/redeem` with a token under 20 or over 512 characters, or an invalid token, then it returns 401 with the same neutral message. On success it sets `katalist_bridge` with HttpOnly, Secure and SameSite=Lax. | web | web-unit | P1 | tests/unit/bridge-route-safety.test.mjs, tests/run-bridge-e2e.ts |
| API-121 | Given `/api/public/bridge/thing`, `/act` or `/comment` without the cookie, then each returns 401 "This link is no longer active." An action outside catch, not_started, under_progress and sorted returns 400; a comment body of 0 or more than 4,000 characters returns 400. | web | web-unit | P1 | tests/unit/bridge-route-safety.test.mjs, tests/e2e/preview/bridge-negative-cases.spec.ts |
| API-122 | Given 1,000 redeem attempts per minute from one IP, then the route rate-limits them. Today there is no limit on any Bridge route; see B-22. | web | web-unit | P2 | tests/unit/api-code-activity-routes.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |

### B7. Secrets and environment handling

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| SEC-020 | Given a production `vite build`, when `dist/**` is searched, then it contains none of these values: `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `FIREBASE_SERVICE_ACCOUNT`, `SARVAM_API_KEY`, `CODE_ACTIVITY_*` secrets, `QA_VAULT_KEYS`, `ASSISTANT_ACTION_SECRET`, `COEY_SCHEDULER_SECRET`, `KATALIST_STATIC_LOGIN_CODE`. Plant sentinel values to check. | web | web-unit | P1 | tests/build/build-client-bundle-secrets.test.mjs "SEC-020: …" (a real production build of the Vite client environment into a temporary directory, with a sentinel planted in every listed server secret; passes); tests/unit/api-secrets-bundle.test.mjs "SEC-020: …" (static checks) |
| SEC-021 | Given the client bundle, then `VITE_TURN_CREDENTIAL`, `VITE_TURN_USERNAME` and `VITE_METERED_API_KEY` are not present. TURN credentials should be minted by a server route. Today they are bundled (src/features/calls/call-room.ts:153-154, 174); see B-06b. | web | web-unit | P1 | tests/build/build-client-bundle-secrets.test.mjs "SEC-021: …" (real production client build with planted sentinels); tests/unit/api-secrets-bundle.test.mjs "SEC-021: …" (static check); some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| SEC-022 | Given `VITE_KATALIST_ENV=production`, or a production build without a test environment, then `localFixedOtp()` returns null (src/lib/fixed-otp.ts:10-16). | web | web-unit | P1 | tests/unit/local-fixed-otp-auth.test.mjs |
| SEC-023 | Given `netlify.toml`, then it does not commit `VITE_KATALIST_FIXED_OTP` for a deployment pointed at a shared Supabase project. Today `111111` is committed for project `jrdsmmiggezrhiakncwc` (netlify.toml:9-11); see B-06c. | web | web-unit | P2 | tests/unit/api-secrets-bundle.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| SEC-024 | Given every error body from `src/routes/api/**`, when the upstream throws an error containing a sentinel such as "SECRET_SENTINEL", then the sentinel never appears in the HTTP body. Run this across all routes; see B-14. | backend | web-unit | P1 | tests/unit/api-secrets-sweep.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| SEC-025 | Given the Firebase sender (src/lib/fcm.server.ts:13), when `FIREBASE_SERVICE_ACCOUNT` is malformed, then push routes return 503 and log without the JSON. | backend | web-unit | P3 | tests/unit/fcm-native-options.test.mjs (partial); tests/unit/api-push-fcm.test.mjs |
| SEC-026 | Given `KATALIST_AUTH_LIMIT_SECRET` and `SUPABASE_SERVICE_ROLE_KEY` both unset, then phone-login refuses to run rather than using the constant pepper "katalist" (phone-auth.ts:66). | backend | web-unit | P3 | tests/unit/api-auth-validation.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| SEC-027 | Given `src/lib/auth/preview.ts:20-21` (`PREVIEW_CLIENT_SECRET`, Neon stack only), then it is imported only on the server and never in the client bundle. | web | web-unit | P3 | tests/unit/api-secrets-bundle.test.mjs |

---

## C. Remaining feature areas

### C1. Code Activity (web)

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| CODE-040 | Given `resolveCodeActivityPreview({development:false, flag:"true"})`, then it returns false. Given development with an unset flag, it returns true, and given the flag "false" it returns false (src/features/code-activity/preview-gate.ts). | web | web-unit | P1 | tests/unit/code-activity-preview.test.mjs |
| CODE-041 | Given `capabilitiesFor('view_only')`, then only `canRead` is true. For a collaborator, refresh, AI actions and create are true but not connection management or consent. For the owner, everything is true (access.ts). | web | web-unit | P1 | tests/unit/code-activity-preview.test.mjs |
| CODE-042 | Given `aiActionState(role, consent=false)`, then the owner sees the reason `consent_off_owner` and a member sees `consent_off_member`. Clicking Draft never turns consent on. | web | web-unit | P2 | tests/unit/code-activity-preview.test.mjs |
| CODE-043 | Given a patch over 102,400 bytes or 2,000 lines, more than 300 files, or more than 200 check runs, then the UI truncates with a stated limit (limits.ts). | web | web-unit | P2 | tests/unit/code-activity-format.test.mjs |
| CODE-044 | Given a production build with the tab flag off, then the Code Activity tab is absent and no code-activity module or GitHub request is made. | web | web-e2e | P1 | tests/e2e/preview/code-activity.spec.ts |
| CODE-045 | Given no connection, then the tab shows an honest not-configured state with no sample data and no outside request. | web | web-e2e | P2 | tests/e2e/preview/code-activity.spec.ts |
| CODE-046 | Given the live feed, when a row opens the overlay, then Escape closes it and focus returns to the row. Tabs work by keyboard and focus is trapped. | web | web-e2e | P2 | tests/e2e/preview/code-activity-live.spec.ts |
| CODE-047 | Given the workspace on desktop, then the list sits beside the detail. Create Thing or Ctrl+K opens the List-scoped composer once, in place. On a phone, Back returns to the same row. | web | web-e2e | P2 | tests/e2e/preview/code-activity-workspace.spec.ts |
| CODE-048 | Given a branch page from an old scope or cursor, then it is rejected. Changing category clears hidden filter selections. | web | web-unit | P3 | tests/unit/quality-code-activity.test.mjs |
| CODE-049 | Given reduced motion, then nothing in the tab animates continuously. Below 1,024 px there is no horizontal overflow. | web | web-e2e | P3 | tests/e2e/preview/code-activity-live.spec.ts, tests/e2e/preview/code-activity.spec.ts |
| CODE-050 | Given `CODE_ACTIVITY_STATE_SECRET` shorter than 32 characters, a `CODE_ACTIVITY_GITHUB_CALLBACK_URL` that is not https or not in `CODE_ACTIVITY_ALLOWED_ORIGINS`, or a webhook secret shorter than 20 characters, then the config check reports "not configured" and the routes return 503 (config.server.ts:6-126). | web | web-unit | P1 | tests/unit/code-activity-bootstrap.test.mjs (partial); tests/unit/platform-shell.test.mjs |

### C2. QA workspace (web)

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| QA-040 | Given `resolveQaEnabled`: flag "false" gives off everywhere; flag "true" gives on; unset follows `development`. The tab is absent on the first server render (`useQaEnabled`). | web | web-unit | P1 | tests/unit/platform-shell.test.mjs |
| QA-041 | Given `validateAttempt('fail', '')`, then it returns an error. `checkCompletion` requires explicit acceptance of blocked and not-run cases (domain.ts:60-69). | web | web-unit | P2 | tests/unit/qa-domain.test.mjs |
| QA-042 | Given a CSV import, then `guessMapping` maps standard headers, and `casesToRows` and `runCasesToRows` produce the exact export headers. | web | web-unit | P3 | tests/unit/qa-domain.test.mjs |
| QA-043 | Given the Access workspace, then a credential secret is hidden by default. Copy and reveal call `/api/qa/credentials/secret`, and the secret is cleared from the DOM when the panel is closed. | web | web-e2e | P1 | tests/e2e/preview/qa-workspace.spec.ts, tests/unit/qa-secret-ui.test.mjs |
| QA-044 | Given the run flow, when a case fails with evidence and a linked Thing, then retest, completion and history all show the failure. | web | web-e2e | P2 | tests/e2e/preview/qa-workspace.spec.ts |
| QA-045 | Given QA views at every viewport, then there is no page overflow and targets meet the minimum size. | web | web-e2e | P3 | tests/e2e/preview/qa-workspace.spec.ts |

### C3. Designs (web)

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| DES-020 | Given `parseFigmaUrl` with http, a host that is not on the Figma allow-list, or a malformed string, then it returns `insecure_protocol`, `unsupported_host` or `malformed`. Embed URLs are derived only from `https://embed.figma.com` (src/features/designs/figma-url.ts:71-86). | web | web-unit | P1 | tests/unit/figma-url.test.mjs |
| DES-021 | Given `validateCoverFile` with an empty file, a file over 5 MB, a GIF, SVG or HEIC, or a renamed non-image, then it refuses before upload (covers.ts:37). | web | web-unit | P1 | tests/unit/design-covers.test.mjs |
| DES-022 | Given cover signing, then batches have at most 100 keys and URLs live 3,600 s. | web | web-unit | P3 | tests/unit/platform-shell.test.mjs |
| DES-023 | Given deep-link state, when the target changes, then the missing and bounded-search state resets, and an incomplete client filter offers "more results". | web | web-unit | P3 | tests/unit/quality-designs.test.mjs, tests/unit/design-queries.test.mjs |
| DES-024 | Given the Designs tab, then it is reachable by keyboard and isolated in preview, and the other List tabs still work. | web | web-e2e | P2 | tests/e2e/preview/designs-tab.spec.ts |
| DES-025 | Given a view_only member, then the add, edit and archive controls are hidden, and favourites stay available. | web | web-unit | P2 | tests/unit/designs-ui.test.mjs "DES-025: …" (Active view, Archived view and viewer: no add, edit, archive or restore; favourite star in the Active view; passes) and "view-only members can favorite but cannot add, edit, archive or manage folders" |

### C4. Demo mode, the Arjun persona and the public Bridge page

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| DEMO-001 | Given `VITE_KATALIST_DEMO_MODE` unset or any value other than "true", then `demoEnabled()` is false (src/lib/demo-flag.ts). | web | web-unit | P1 | tests/unit/demo-flag.test.mjs |
| DEMO-002 | Given demo mode, then the preview directory resolves sample identities without any network request. | web | web-unit | P2 | tests/unit/demo-directory-no-network.test.mjs |
| DEMO-003 | Given `canDemoActorViewThing`, when the viewer is the creator only, then the Thing is hidden. The owner, assignee, List owner and members see it (src/features/demo/visibility.ts:5-17). | web | web-unit | P1 | tests/unit/katalist-multipersona.test.mjs |
| DEMO-004 | Given `roleForDemoList` and `projectDemoList`, when a non-member views a List, then it returns null. The owner line reads "Owned by you" for the owner. | web | web-unit | P2 | tests/unit/katalist-multipersona.test.mjs (partial); tests/unit/platform-shell.test.mjs |
| DEMO-005 | Given the Arjun persona (no database row), then `ARJUN_THINGS`, `ARJUN_LISTS` and `ARJUN_BUCKETS` load only in demo mode. A real session never shows Arjun data (src/features/demo/arjun-workspace.ts). | web | web-unit | P1 | tests/unit/platform-shell.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| DEMO-006 | Given a generated local persona, then it keeps its own actor id and never falls back to Priya. | web | web-unit | P2 | tests/unit/katalist-multipersona.test.mjs |
| DEMO-007 | Given a non-demo deployment, then `/api/lists/add-member` never resolves demo persona names. This is the same requirement as API-091. | web | web-unit | P1 | tests/unit/api-lists-things-routes.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| DEMO-008 | Given `/bridge/$token` with an empty, fabricated or path-like token, then a generic unavailable state appears with no raw error or stack trace. | web | web-e2e | P1 | tests/e2e/preview/bridge-negative-cases.spec.ts, tests/e2e/preview/smoke.spec.ts |
| DEMO-009 | Given a valid Bridge link, then the guest catches, progresses and sorts in order, and importance is read-only. | web | web-e2e | P1 | tests/run-bridge-e2e.ts (live, service role) |

### C5. Web app shell, navigation, routing and 404

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| NAV-001 | Given no session, when any AppShell route is opened (`/`, `/lists`, `/buckets`, `/nudges`, `/team`, `/me`), then the app navigates to `/auth` with `replace: true` (src/components/layout/AppShell.tsx:62-65). | web | web-e2e | P1 | tests/e2e/preview/smoke.spec.ts (partial); tests/e2e/preview/backend-security-platform-catalogue05.spec.ts |
| NAV-002 | Given `/auth?redirect=…`, then `sanitizeRedirectTarget` accepts only `/path`. It rejects `//evil`, `https://…`, values containing `://`, and empty or non-string input. It should also reject `/\evil.example`, which is not tested today; see B-30. | web | web-unit | P1 | tests/unit/platform-shell.test.mjs "NAV-002: …" (includes `/\evil.example` and other backslash forms); tests/unit/validate-redirect.test.mjs (older); some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| NAV-003 | Given an unknown path such as `/does-not-exist`, then the root `NotFoundComponent` shows "404", "Page not found" and a "Go home" link to `/` (src/routes/__root.tsx:29-48). | web | web-e2e | P2 | tests/e2e/preview/backend-security-platform-catalogue05.spec.ts |
| NAV-004 | Given a route loader that throws, then `ErrorComponent` shows "This page didn't load" with "Try again" (which calls `router.invalidate()` and `reset()`) and "Go home". The error is reported once. | web | web-unit | P2 | tests/unit/platform-shell-ui.test.mjs |
| NAV-005 | Given `/welcome`, then it renders without a session. `/auth` shows the OTP entry with no console errors. | web | web-e2e | P1 | tests/e2e/preview/smoke.spec.ts |
| NAV-006 | Given Cmd+K or Ctrl+K on any AppShell surface, then the Code Activity dock handles it first, then an on-screen Magic Box, then the global composer, and only one opens. | web | web-unit | P2 | tests/unit/global-magic-box-and-bucket-progress.test.mjs (partial); tests/unit/platform-shell-ui.test.mjs |
| NAV-007 | Given a route change, then `RouteLoadTelemetry` logs `route_load` with the path scope only, never the query string. | web | web-unit | P3 | tests/unit/t15-telemetry-wiring.test.mjs |
| NAV-008 | Given an identity switch from A to B, then no data for A renders after the switch begins, and protected consumers remount (IdentityBoundary). | web | web-unit | P1 | tests/unit/identity-boundary.test.mjs |
| NAV-009 | Given a query that fails with permission or not-found, then the router's QueryClient does not retry it. A transient read failure is retried once (`retryReadOnce`, src/router.tsx). | web | web-unit | P2 | tests/unit/platform-shell.test.mjs |
| NAV-010 | Given the Supabase proxy (`server/routes/supabase/[...path].ts`), when a path contains percent-encoded dot segments, then it cannot escape the allow-list; see B-31. | web | web-unit | P3 | tests/unit/supabase-proxy.test.mjs (partial); tests/unit/platform-shell.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| NAV-011 | Given `/connect/$handle` with an unknown handle, then a neutral "not found" appears, and blocked users look the same. | web | web-e2e | P3 | tests/e2e/preview/backend-security-platform-catalogue05.spec.ts "NAV-011: …" (demo preview; the find_person_for_connect response is stubbed at the network layer with no row, as the server returns for both cases; identical neutral text, no button, no alert; no hosted request); tests/unit/backend/identity-lists.test.mjs "NAV-011: …" (SQL rule: unknown and blocked look the same; passes) |
| NAV-012 | Given the mobile router: a debug build opens `/gallery` without a session, and a release build has no `/gallery` route. An unknown path shows `NotFoundScreen` (katalist_mobile/lib/app/router.dart:67-76, 172-179). | mobile | mob-widget | P2 | katalist_mobile/test/app/router_catalogue05_test.dart "NAV-012: …" (unknown path shows NotFoundScreen; release router has no /gallery); katalist_mobile/test/app/router_test.dart ("the widget gallery is only registered when enabled") |
| NAV-013 | Given a mobile deep link while signed out, then sign-in waits and the link opens afterwards. A `from` value starting with `//` or pointing to a signed-out path is ignored (`_safeReturn`). | mobile | mob-widget | P1 | katalist_mobile/test/app/router_test.dart |
| NAV-014 | Given a mobile deep link to `/thing/:id` with no parent route, then system Back goes to Court instead of closing the app (`RouteBackstop`). | mobile | mob-widget | P2 | katalist_mobile/test/app/router_test.dart |
| NAV-015 | Given the mobile Court tab in a debug build, then a "Widget gallery" button exists. In a release build (`kDebugMode` false) it is absent (lib/features/tabs/tab_root_screen.dart:48-56). | mobile | mob-widget | P3 | katalist_mobile/test/app/router_catalogue05_test.dart "NAV-015: …" (debug half, widget); katalist_mobile/integration_test/widget_gallery_build_mode_test.dart "NAV-015: …" (release half: the assertion reads kDebugMode at run time, so the same file checks a release build; flutter analyze clean here; the release run needs `flutter drive --release` on the central emulator, which also needs a test_driver entry the package does not have yet, see the failures file) |
| NAV-016 | Given the mobile maintenance screen, then it polls `/api/version` and leaves maintenance when the server answers. | mobile | mob-widget | P2 | katalist_mobile/test/features/start/start_flow_test.dart |

### C6. Mobile app lifecycle and feature bindings

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| NAV-020 | Given `DataLifecycle`, when the app resumes, then `realtimeManager.resumed()` refetches everything and replays the outbox. On pause, `paused()` stops polls (katalist_mobile/lib/app/data_lifecycle.dart:22-26). | mobile | mob-widget | P1 | katalist_mobile/test/app/lifecycle_test.dart "NAV-020: pause calls realtimeManager.paused() and resume calls resumed()" and "NAV-020: signed out …" (widget wiring through DataLifecycle; passes); katalist_mobile/test/data/state_test.dart (manager behaviour) |
| NAV-021 | Given user A signed in, when `currentUserIdProvider` changes to B or to null, then `AccountDataScope.forget(dir, A)` deletes A's caches. A's unsent outbox stays in its own directory. | mobile | mob-widget | P1 | katalist_mobile/test/app/lifecycle_test.dart |
| NAV-022 | Given A signs out with unsent writes, then signs in again, then A's outbox is sent. B never sends A's writes. | mobile | mob-integration | P1 | katalist_mobile/integration_test/account_outbox_test.dart "NAV-022: …" (mob-integration; flutter analyze clean; the device run happens centrally on the emulator, not run here) |
| NAV-023 | Given `featureOverrides`, then `conversationChromeProvider` resolves to `TeamConversationChrome` in the app and in every feature harness (lib/app/feature_overrides.dart). | mobile | mob-widget | P3 | katalist_mobile/test/features/lists/lists_harness.dart (indirect); katalist_mobile/test/app/lifecycle_test.dart; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| NAV-024 | Given a real device moving from background to foreground after 10 minutes, then Court shows fresh data within the read deadline. | mobile | manual-device | P2 | manual: docs/testing/manual/05-backend-security-platform.md M-BSP-05 (reason: needs a real phone left in the background for 10 minutes and a second live account sending a Thing; not yet run) |
| NAV-025 | Given `Env` with any of `KT_SUPABASE_URL`, `KT_SUPABASE_KEY` or `KT_API_BASE_URL` missing, then every missing value is reported (lib/core/env.dart). | mobile | mob-widget | P1 | katalist_mobile/test/core/env_test.dart |
| NAV-026 | Given `ApiClient` with a burst of 401s, then one refresh is shared and each request retries once. A failed refresh ends the session, and status codes map to user-safe exceptions. | mobile | mob-widget | P1 | katalist_mobile/test/core/api_client_test.dart |

### C7. Accessibility (cross-cutting)

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| A11Y-001 | Given `/welcome`, then axe reports no serious or critical violations. | web | web-e2e | P1 | tests/e2e/preview/accessibility-cross-cutting.spec.ts |
| A11Y-002 | Given `/auth`, then axe reports no serious or critical violations. | web | web-e2e | P1 | tests/e2e/preview/accessibility-cross-cutting.spec.ts |
| A11Y-003 | Given `/auth`, then Tab visits only real controls (A, BUTTON, INPUT, SELECT, TEXTAREA), each with an accessible name and a visible focus ring, and more than one distinct label. | web | web-e2e | P1 | tests/e2e/preview/accessibility-cross-cutting.spec.ts |
| A11Y-004 | Given reduced motion requested, then no continuous animation runs on the covered pages. Opacity transitions may remain. | web | web-e2e | P2 | tests/e2e/preview/accessibility-cross-cutting.spec.ts, tests/unit/t08-motion-caps.test.mjs |
| A11Y-005 | Given signed-in surfaces (Court, Lists, List detail, Buckets, Nudges, Team, Me) in demo preview, then axe reports no serious or critical violations. Today only `/welcome` and `/auth` are scanned. | web | web-e2e | P1 | tests/e2e/preview/backend-security-platform-catalogue05.spec.ts; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| A11Y-006 | Given design tokens, then text meets contrast, the type floor is at least 12 px, hit targets meet the minimum, and elevation and shadow rules hold. | web | web-unit | P2 | tests/unit/t08-palette-contrast.test.mjs, t08-typography-floor.test.mjs, t08-hit-targets.test.mjs, t08-elevation-tokens.test.mjs, t08-shadow-suppression.test.mjs |
| A11Y-007 | Given Court at 200 % zoom, then content reflows without loss (t15). | web | web-unit | P3 | tests/unit/t15-court-zoom-reflow.test.mjs |
| A11Y-008 | Given mobile Profile → Reduced Motion, then `context.kt.reduceMotion` applies app-wide. | mobile | mob-widget | P2 | katalist_mobile/test/app/reduce_motion_scope_test.dart |
| A11Y-009 | Given TalkBack and VoiceOver on a real phone, then every Court, Thing and Magic Box control has a spoken label. | mobile | manual-device | P2 | manual: docs/testing/manual/05-backend-security-platform.md M-BSP-06 (reason: needs TalkBack and VoiceOver on real phones; not yet run) |

### C8. Performance budget

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| A11Y-020 | Given the desktop (1440x900) demo preview, when SPA navigation between nav routes is warm, then p75 is at most 300 ms (scripts/t08-browser-verification.mjs:225-250). This is the only numeric budget found in the repository. | web | web-e2e | P2 | tests/e2e/preview/backend-security-platform-catalogue05.spec.ts "A11Y-020: …" (20 warm link navigations after priming; measured on the `vite dev` preview, which is slower than a production build); scripts/t08-browser-verification.mjs (production-mode preview, outside npm test); some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| A11Y-021 | Given first load of Court, then LCP, CLS and long tasks over 50 ms are recorded and reported (t08 script). No threshold is defined; the team should agree on one. | web | web-e2e | P3 | tests/e2e/preview/backend-security-platform-catalogue05.spec.ts "A11Y-021: …" (records LCP, CLS and long tasks over 50 ms on Court first load and attaches them to the report; passes). Decision needed: no threshold is agreed, so only recording is asserted; scripts/t08-browser-verification.mjs |
| A11Y-022 | Given `get_thing_overview_stats`, `get_bucket_progress` and `get_list_overview_counts` at 500 ids, then each returns within the deadline in `fetch-court-read-deadline`. | web | web-unit | P3 | tests/unit/thing-overview-volume.test.mjs, tests/unit/bucket-progress-volume.test.mjs, tests/unit/list-overview-volume.test.mjs |

---

## D. Build and release checks

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| BUILD-001 | Given the web repository, then `npm run typecheck` (`tsc --noEmit`) exits 0. On 7 Dec it exited 0. | web | web-unit | P1 | tests/build/build-gates.test.mjs "BUILD-001: …" (runs tsc --noEmit; passes) |
| BUILD-002 | Given the web repository, then `npm run lint` exits with 0 errors. On 7 Dec it had 0 errors and 50 warnings, for example the unused `requireUserFromReq` in vite.config.ts:33. `tests/unit/**`, `tests/support/**`, `scripts/**` and `tooling/**` are excluded from lint (eslint.config.js). | web | web-unit | P2 | tests/build/build-gates.test.mjs "BUILD-002: …" (runs eslint . and counts errors; fails on 1 prefer-const error in a catalogue 04 test file, not product code); some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| BUILD-003 | Given the web repository, then `npm test` (Node test runner over `tests/unit/**/*.test.mjs`) passes. | web | web-unit | P1 | tests/unit/api-catalogue05-direct.test.mjs "BUILD-003: …" (the test script and its glob cover every unit and backend test file; passes); whether the suite passes is the result of the full `npm test` run itself |
| BUILD-004 | Given the mobile repository, then `flutter analyze` reports no issues. The rules include `strict-casts`, `strict-inference`, `unawaited_futures` as an error, and `avoid_print`. On 7 Dec it reported no issues. | mobile | mob-widget | P1 | katalist_mobile/test/contract/analysis_gate_test.dart "BUILD-004: …" (runs flutter analyze; fails on 2 infos in catalogue 02 and 03 test files, not product code); some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| BUILD-005 | Given the mobile repository, then `flutter test` passes, including goldens under `test/goldens`. | mobile | mob-widget | P1 | katalist_mobile/test/** |
| BUILD-006 | Given an empty PGLite database with the replay shim, when all 131 migrations are applied in order, then every file succeeds. On 7 Dec all 131 applied with 0 failures. | backend | backend-sql | P1 | tests/unit/explicit-connections-sql.test.mjs:198 and the other 10 `replayMigrations()` suites (implicit) |
| BUILD-007 | Given each migration added after 20261014 (the files UAT may lag on), then it is schema-tolerant: `IF NOT EXISTS`, `DROP POLICY IF EXISTS` before `CREATE POLICY`, and publication-membership checks. Known failures: 20261014120000 (unguarded CREATE TABLE, POLICY and TRIGGER, and ALTER PUBLICATION at :67), 20261014140000:3-7, 20261014160000:2-6 and 20261016120000. | backend | backend-sql | P1 | tests/unit/backend/migration-lint.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| BUILD-008 | Given any migration, then it contains no `TRUNCATE`, no `DELETE` without `WHERE`, and no `DROP TABLE` without review. Today the destructive statements are 20261013120000:15-16 (DROP TABLE IF EXISTS google_contact_*) and :25 (dedupe DELETE). | backend | backend-sql | P2 | tests/unit/backend/migration-lint.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| BUILD-009 | Given any migration, then it does not include its own `BEGIN`/`COMMIT`. Today 20261206120000:8/44 does. | backend | backend-sql | P3 | tests/unit/backend/migration-lint.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| BUILD-010 | Given every migration applied twice to the PGLite replay, then the second pass succeeds for files marked as re-runnable. This is a lint for the "apply single file to UAT" runbook. | backend | backend-sql | P2 | tests/unit/backend/migration-lint.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| BUILD-011 | Given the Supabase project, then storage buckets `thing-attachments` and `list-covers` exist, because no migration creates them. Check by read-only `select id from storage.buckets` on UAT. | backend | manual-device | P1 | manual: docs/testing/manual/05-backend-security-platform.md M-BSP-01 (reason: needs a read-only query on the hosted UAT project; not yet run); tests/unit/backend/storage-features-contract.test.mjs "RLS-140: thing-attachments and list-covers buckets are created by a migration …" (shows no migration creates them; fails, B-17); some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| BUILD-012 | Given `npm run db:migrate` without `DATABASE_URL`, then it skips and never touches `supabase/migrations` (scripts/migrate.mjs; Neon stack only). | backend | web-unit | P3 | tests/unit/platform-shell.test.mjs |
| BUILD-013 | Given a deployment, then these server variables are set. Supabase: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`. Secrets: `CRON_SECRET`, `ASSISTANT_ACTION_SECRET`, `FIREBASE_SERVICE_ACCOUNT`, `SARVAM_API_KEY`/`SARVAM_MODEL`. Switches: `KATALIST_PHONE_AUTH_MODE` and `KATALIST_BACKGROUND_JOBS_ENABLED`. Optional sets: `CODE_ACTIVITY_*`, `QA_VAULT_KEYS`/`QA_VAULT_ACTIVE_KEY_VERSION`, `COEY_SCHEDULER_SECRET`, `COEY_VOICE_*`, `KATALIST_*` switches. Client variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PROJECT_ID` and the optional `VITE_*` flags. A config check should fail fast when a required value is missing. | both | web-unit | P1 | Decision needed: there is no central boot-time config validator; today each variable fails closed where it is used, and that is tested directly: tests/unit/api-catalogue05-direct.test.mjs "BUILD-013: …" (publishable key missing fails fast and names it; VITE_SUPABASE_PROJECT_ID is read by no code), tests/unit/api-secrets-bundle.test.mjs "BUILD-013: …" (service-role clients fail fast; every required name is read), tests/unit/api-cron-secrets.test.mjs "API-040" and "API-044" (CRON_SECRET unset gives 401), tests/unit/api-assistant-coey-routes.test.mjs "API-063" (ASSISTANT_ACTION_SECRET unset gives 503), tests/unit/api-push-fcm.test.mjs "API-102" (FIREBASE_SERVICE_ACCOUNT unset gives 503), tests/unit/api-auth-validation.test.mjs "API-022" (phone auth off by default) |
| BUILD-014 | Given a mobile build, then `--dart-define` provides `KT_ENV`, `KT_SUPABASE_URL`, `KT_SUPABASE_KEY` and `KT_API_BASE_URL`, and the app refuses to start without them. | mobile | mob-widget | P1 | katalist_mobile/test/core/env_test.dart |
| BUILD-015 | Given the Playwright config, then the staging and live projects register only when their explicit approval variables are set (`KATALIST_STAGING_ISOLATED=true`, `KATALIST_LIVE_TARGET_APPROVED=true`), and preview projects use port 4173 with `reuseExistingServer:false`. | web | web-e2e | P2 | tests/build/build-gates.test.mjs "BUILD-015: …" (3 tests: the config is evaluated in a child process under each environment; preview-only by default on 4173 with reuseExistingServer false; staging and live only with the exact approval values; KATALIST_E2E_PORT; passes) |
| BUILD-016 | Given `docs/runbooks/pending-migrations.md`, then every migration file newer than the production baseline is listed with its UAT and production status. Today `20261006150000_mention_notifications.sql` is missing although UAT lacks it; see CONTRACT-001. | both | manual-device | P1 | tests/unit/api-catalogue05-direct.test.mjs "BUILD-016: …" (2 tests: every file newer than the oldest ledger entry is listed with both statuses; 20261006150000_mention_notifications.sql is listed); whether the UAT and production statuses are true is manual: docs/testing/manual/05-backend-security-platform.md M-BSP-02 (reason: needs a read-only catalog query on hosted UAT; not yet run); some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| BUILD-017 | Given `tests/run-backend-tests.ts`, then it calls `run_backend_tests()` only with service-role credentials, against an approved non-production project, and the suite rolls back (`KATALIST_TESTS_DONE`). | backend | backend-sql | P2 | tests/run-backend-tests.ts |

---

## Mobile/backend contract

### Mobile/backend contract mismatches

The mobile app makes 86 RPC calls, reads or writes 33 tables and views, uses 7 storage buckets, calls 22 `/api` routes and opens 5 realtime channels; each was checked against the final schema. Every RPC the mobile app calls exists, with matching parameter names and required parameters, and EXECUTE granted to `authenticated`. No mobile call depends on a function that only the service role may run. These are the mismatches:

1. **`thing_comments.mention_ids` is missing on UAT.** The mobile app inserts `mention_ids` whenever a comment has mentions (`katalist_mobile/lib/data/repositories/thing_repository.dart:93`; the composer passes them from `lib/features/thing/thing_screen.dart:1093`). The column comes from `20261006150000_mention_notifications.sql:13`. Two in-repository notes say UAT never received that migration: `katalist_mobile/docs/review/2026-12-07-findings-plan.md:225` and `supabase/migrations/20261207100000_comment_notification_preview.sql:8-10`. On UAT, every comment with an @mention should fail with PGRST204 and be rejected by the outbox (`outbox.dart:171`), and `/api/things/notify-mention` has nothing to push. The runbook does not list this migration.
2. **`list_assignable_people` return shape.** The mobile app reads `profile_id` (`lib/data/repositories/people_repository.dart:62`, `lib/features/thing/data/thing_detail_repository.dart:433`). The function returns only `(actor_id, display_name, avatar_url)` (20260825113403:15). As a result, `Identity.profileId` and `AssignablePerson.profileId` are always null. No failing consumer was found, but every feature that uses this field is silently degraded.
3. **The `bucket_note_links` upsert has no UPDATE policy.** The mobile app (`lib/features/buckets/data/bucket_work_repository.dart:301-308`) and the web (`src/features/buckets/BucketNotesWorkspace.tsx:170`) upsert with `onConflict: note_id,target_kind,target_id,relation`. The table has SELECT, INSERT and DELETE policies only (20260930140000:59-68), so re-linking an existing target is suspected to fail RLS on the conflict path. This was not verified live.
4. **Hard dependencies on December migrations that production does not have.** The pending-migrations runbook marks all 10 as not applied in production:
   - `ListMessage.columns` always selects `reply_to_message_id`, which needs 20261207110000 (`lib/data/models/collections.dart:147-149`). Without it, every chat or DM page read fails.
   - `setCoverTheme` writes `cover_url: null` (`lib/features/you/data/you_repository.dart:326`) and `uploadCover` uses the `profile-covers` bucket. Both need 20261206120000. Only the read at `:302-308` tolerates the column being missing.
5. **Columns read on every Court load with no fallback.** These are `things.reference_number` (20261014160000), `things.description_*` (20261014140000) and `thing_court_placement` (20261014120000). Whether UAT has them cannot be verified from code, because the UAT ledger is documented as unreliable.
6. **Buckets with no creating migration.** `thing-attachments` and `list-covers` are used by the mobile app (thing_detail_repository.dart:457, toss_backend.dart:254, lists_feature_repository.dart:248), but no migration creates them. They must be provisioned out of band (BUILD-011).
7. **Contract details that differ from API_MAP.md.** API_MAP.md is stale in these places:
   - It refers to `server/api/**`; the handlers now live in `server/handlers/**`.
   - The web now calls `enforce_device_limit` with `p_max: 3` (src/hooks/useSession.ts:171); API_MAP says 2. A third web sign-in can end the mobile session.
   - Server read state (`list_read_state`) and `catch_and_start` now exist.
   - A 5-file attachment limit is enforced (20260824122123:169); API_MAP §3 says there is no limit.
   - The `device_tokens` DELETE policy now exists.
   - `profile-covers` and `list_message_reactions` are not documented.
8. **Other suspicious behaviour, not a signature mismatch:**
   - Device-token upsert across accounts fails RLS (RLS-085).
   - Hub-file deletion by a collaborator leaves the blob behind (RLS-150).
   - `lib/features/notifications/data/brief_data.dart:134` reads the latest comment without a `deleted_at` filter.
   - A replayed comment that returns 23505 is treated as applied, so its mention push is never sent.
   - The list-member routes collapse every RPC error into 403, so the mobile app shows a generic `PermissionException`.

### Contract test cases

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| CONTRACT-001 | Given UAT (read-only catalog query), then `thing_comments.mention_ids` and `kp.resolve_mention_profiles` exist, or the mobile app omits `mention_ids` when the column is missing. | both | manual-device | P1 | katalist_mobile/test/contract/wire_contract_test.dart "Mismatch 1: …" (app side: mention_ids omitted or retried when the column is missing); hosted half manual: docs/testing/manual/05-backend-security-platform.md M-BSP-02 (reason: needs a read-only catalog query on hosted UAT; not yet run); some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| CONTRACT-002 | Given the PGLite replay, when every RPC name and named parameter the mobile app sends is called (from the mobile call inventory, about 86 calls) using `to_regprocedure`/`pg_get_function_arguments`, then each exists with those parameter names, and `has_function_privilege('authenticated', …)` is true. This should be a generated test. | both | backend-sql | P1 | tests/unit/backend/storage-features-contract.test.mjs |
| CONTRACT-003 | Given the PGLite replay, when every table and column the mobile app selects, inserts or updates is checked (from the mobile `columns` constants), then each exists in `information_schema.columns`. | both | backend-sql | P1 | tests/unit/backend/storage-features-contract.test.mjs |
| CONTRACT-004 | Given `list_assignable_people()`, then the returned columns include `profile_id`, or the mobile app stops reading it. | both | backend-sql | P2 | tests/unit/backend/storage-features-contract.test.mjs; katalist_mobile/test/contract/wire_contract_test.dart; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| CONTRACT-005 | Given a `bucket_note_links` upsert of an existing link as the note author, then it succeeds (needs an UPDATE policy or `ignoreDuplicates`). | both | backend-sql | P2 | tests/unit/backend/things-buckets.test.mjs; some tests fail on product behaviour, see docs/testing/failures/05-backend-security-platform.md |
| CONTRACT-006 | Given the mobile `FakeDb` repository tests, then each Court, comment and chat-send write records the exact RPC name and parameters (`p_thing_id`, etc.). | mobile | mob-integration | P1 | katalist_mobile/test/data/repositories_test.dart |
| CONTRACT-007 | Given these calls with no wire-level test: the attachment saga (`reserve_thing_attachment`, `/api/things/complete-attachment`, `abandon_pending_attachment`), every `coey_*` holder action, `set_my_court_lane`, `shred_for_me`, `set_owner_importance`, `pin_list_message`, `rename_bucket`, `set_list_description`, `unread_notification_count` and `list_visible_identities`, then add `FakeDb` assertions for name and parameters. | mobile | mob-integration | P2 | katalist_mobile/test/contract/wire_contract_test.dart "CONTRACT-007: …" (FakeDb wire assertions of name and parameters for every listed call; this catalogue defines mob-integration to include FakeDb wire checks; passes) |
| CONTRACT-008 | Given these mobile `/api` calls with no path test: interpret, action preview and confirm, assistant nudge, improve-description, complete-attachment, notify-mention, resolve-names, reopen, nudges/notify and push/test, then a fake HTTP client asserts method, path, bearer header and JSON keys. | mobile | mob-integration | P2 | katalist_mobile/test/contract/api_contract_test.dart "CONTRACT-008: …" (fake HTTP client asserts method, path, bearer header and JSON keys for every listed route; passes) |
| CONTRACT-009 | Given the mobile `catch_and_start` call on a backend without the function (PGRST202/42883), then it falls back to `catch_thing` and then `set_work_status` (court_repository.dart:338). | mobile | mob-integration | P1 | katalist_mobile/test/data/repositories_test.dart (165-185) |
| CONTRACT-010 | Given the mobile `mark_list_read` and `list_my_blocks` calls on a backend without them, then the app tolerates the missing function without crashing. | mobile | mob-integration | P2 | katalist_mobile/test/contract/wire_contract_test.dart "CONTRACT-010: …" (mark_list_read params, and a backend without it is tolerated: null, no throw); katalist_mobile/test/features/team/team_hub_repository_test.dart (list_my_blocks missing, PGRST202, tolerated) |
| CONTRACT-011 | Given the mobile realtime channel `katalist-movement` subscribing to 16 tables, then all 16 are in `supabase_realtime` (cross-check with SEC-013). | both | backend-sql | P2 | tests/unit/backend/storage-features-contract.test.mjs |
| CONTRACT-012 | Given private channel `call:<listId>` on UAT, then a non-participant cannot join (RLS-111). | both | manual-device | P2 | manual: docs/testing/manual/05-backend-security-platform.md M-BSP-03 (reason: needs the hosted Realtime service and two live UAT accounts; not yet run); the policies are covered in PGLite by tests/unit/backend/notifications-chat.test.mjs "RLS-111: …" |
| CONTRACT-013 | Given the mobile storage path conventions `staging/<uid>/<client>/…`, `<uid>/avatar.ext`, `<uid>/cover.ext`, `<listId>/<uid>/…` (list-chat) and `<uid>/<note>/…`, then each matches the folder checks in the storage policies (RLS-141 to RLS-147). | both | backend-sql | P1 | tests/unit/backend/storage-features-contract.test.mjs |
| CONTRACT-014 | Given `/api/auth/login-config`, then it never returns 503, which makes the mobile 503 branch dead (`lib/core/auth.dart:80`). Either remove the branch or document it. | mobile | mob-widget | P3 | katalist_mobile/test/core/auth_test.dart; katalist_mobile/test/contract/api_contract_test.dart |

---

## How backend tests can run safely

**What already exists.**

- `@electric-sql/pglite` `^0.5.4` is already a **runtime** dependency (package.json:24). It is also used by the Neon fallback in `src/lib/db.ts`.
- `tests/support/supabase-replay.mjs` already replays every file in `supabase/migrations` into an in-memory PGLite with a Supabase shim. The shim provides:
  - roles `anon`, `authenticated`, `service_role` (with BYPASSRLS), `authenticator` and `postgres`;
  - schemas `auth`, `storage`, `extensions`, `realtime` and `vault`;
  - `auth.users`, `auth.sessions`, `auth.refresh_tokens` and `auth.identities`;
  - `auth.uid()` and `auth.role()`, which read `request.jwt.claim.sub` and `request.jwt.claim.role`;
  - `auth.jwt()` and `auth.email()`;
  - `storage.buckets` and `storage.objects` with RLS, plus `foldername`, `filename` and `extension`;
  - the `supabase_realtime` publication;
  - real `pgcrypto`;
  - stand-ins for `cron.schedule`, `net.http_post` and `vault.decrypted_secrets`;
  - a stub `public.rls_auto_enable()`.
- The harness exports `actAs(db, profileId, role)` and `createUser(db, …)`. The signup trigger then creates the profile and actor.
- 11 unit suites already call `replayMigrations()`. Another 16 load PGLite with hand-built fixtures.
- On 7 Dec the full replay applied all 131 files with 0 failures in about 2.6 s. The probes in this audit (B-01 to B-04, B-11) ran on it unchanged.

**Known gaps in the shim.** A test author must account for these:

1. Hosted Supabase default privileges are not reproduced. In the shim, `authenticated` has no grant on `storage.objects` or on tables a migration did not grant explicitly. A test must `GRANT` what the hosted project grants, as `design-covers-sql` does, or it will report false denials.
2. `auth.uid()` reads only `request.jwt.claim.sub`, not the `request.jwt.claims` JSON. The in-migration `run_backend_tests()` and `kp.test_*` functions therefore see a NULL uid and cannot be run in PGLite.
3. `auth.users` has no `instance_id` column, so `kp.test_seed_user` fails when called.
4. `realtime.messages` is missing, so the call-room policies (20261013210000:136) are skipped silently.
5. There is no PostgREST layer, so PGRST error codes, overload resolution by parameter name, and the exposed-schema setting are not exercised.
6. There is no Storage API, so signed-URL creation and the bucket size and MIME limits run only as SQL.

**Recommendation**

1. **Default, for every RLS-, RPC-, QA-, DES-, CODE- SQL row and every CONTRACT-002/003/005/011/013 row:** extend the existing PGLite replay. Add a `grantHostedDefaults(db)` helper that mirrors Supabase's default privileges: ALL on public tables to `anon` and `authenticated`, and `storage.objects` grants. Also make `auth.uid()` read either claim form. Then write tests with `actAs`. These tests are in-memory, deterministic, need no Docker or network, and run in `npm test`. To generate CONTRACT-002 and CONTRACT-003, extract the mobile call inventory into a JSON fixture under `tests/support/fixtures/`.
2. **For what PGLite cannot show** (PostgREST overloads and error codes, Storage signed URLs, `realtime.messages`, the hosted grants, and whether UAT actually has a migration): run add-only tests against UAT (`jrdsmmiggezrhiakncwc`) under these rules:
   - Use only two dedicated test accounts whose display names start with `zz-test-`, created once through the normal sign-up path.
   - Every row a test creates carries a run prefix in a free-text field (for example a Thing title of `zz-test-<runId>-…`) or a fresh `client_token`.
   - Cleanup deletes only rows the test itself created, through normal user-scoped RPCs such as `cancel_thing`, `delete_bucket` or `remove_list_member`, and only by the ids it recorded.
   - No `TRUNCATE`, no service-role key, and never `supabase db reset`, `db push` or the `reset-demo` scripts.
   - Catalog checks (CONTRACT-001, BUILD-011) are read-only `select` statements through `supabase db query --linked`.
   - Gate the suite behind an explicit approval variable, following `KATALIST_STAGING_ISOLATED`/`KATALIST_LIVE_TARGET_APPROVED` in playwright.config.ts.

   Before anyone runs it, please confirm this approach with the team. UAT is shared, so even add-only rows are visible to other UAT users.
3. **Do not use pg-mem.** It does not support plpgsql, RLS or `SECURITY DEFINER`, so it cannot run these migrations.

---

## Suspected bugs

Security issues come first. "Confirmed" means it was reproduced in the in-memory PGLite replay. Everything else comes from reading the code and should be verified against the hosted database, because the migration history has drifted. This list is informational; please confirm the priority and the fix with the team before acting on it.

| # | Severity | Location | What and why |
|---|---|---|---|
| B-01 | High (confirmed) | `supabase/migrations/20260818144945_edbf836d-52e8-4fd2-867c-01bfd663c6cb.sql:218-236`, granted at :341 | `add_list_member` checks only that the caller owns the List and that the profile exists. It has no connection check and no block check; `enforce_connected_conversation` covers only DM and group Lists. Any owner can add any profile UUID to a List. The victim then sees the List, and the owner can see the victim's identity through `kp.visible_profile_ids`. The newer `add_connected_list_member` exists, but the old RPC is still granted and is used by `server/handlers/lists/add-member.post.ts`. |
| B-02 | High (confirmed) | `20260818125511:83,90` (GRANT UPDATE plus "profiles update own") | The owner of a profile row can write `phone_e164`, `email` and `connect_handle` freely. Setting another person's phone number blocks that person's signup: in PGLite the victim's `auth.users` insert failed on `profiles_phone_e164_key`. `find_person_for_connect` then returns the squatter for that number. |
| B-03 | High (confirmed) | `20261006140000:15,20,37,42`; `20261006120000:6,11` | The `list-chat`, `hub-files` and `list-covers` storage SELECT policies are `bucket_id = 'X'` only. Any signed-in user can list, download and sign every chat attachment, Hub file and List cover. INSERT checks only `owner = auth.uid()`, so files can be planted under any List's prefix; both were reproduced. |
| B-04 | High (confirmed) | `20260818143455:385` (set_personal_pace), `:458` (sort_thing), `:495` (cancel_thing), `:530` (set_owner_importance), `:566` (set_due); `20260818161732:197` (set_work_status); `20260903161000:1` (reopen_thing) | Each uses `IF v_thing.<col> <> v_me THEN RAISE` without checking `v_me IS NULL`, and NULL comparisons skip the guard. A List collaborator whose profile has no actor row could cancel, re-date and re-prioritise the owner's Thing in PGLite. Such profiles can exist: clients may insert profiles, and 20261005080000:2 says the signup trigger was missing for a period. |
| B-05 | High | `server/handlers/lists/add-member.post.ts:39-62` | The demo-persona fallback runs in every environment. It uses the service role to find a profile by `ilike display_name`, substring-matched against any `personId` fragment (line 41). It returns that real user's `profileId` and adds them, or calls `auth.admin.createUser` for any authenticated caller. It also echoes `createErr.message` (line 58). |
| B-06 | Medium | `src/routes/api/nudges/notify.ts:9-77` | An owner can send unlimited "Nudge" pushes without a recorded `nudge_thing`, which bypasses cooldown, caps and quiet hours. |
| B-06b | Medium | `src/features/calls/call-room.ts:153-154, 174` | `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL` and `VITE_METERED_API_KEY` are bundled into client JavaScript. Anyone can reuse the TURN relay or mint Metered credentials, which is a cost-abuse risk. |
| B-06c | Medium (by design, still risky) | `server/lib/phone-auth.ts:6-14, 33-37`; `src/routes/api/auth/login-config.ts`; `netlify.toml:9-11` | In static mode anyone who knows a registered number can sign in as that account, and login-config publishes the code. `netlify.toml` commits `VITE_KATALIST_FIXED_OTP = "111111"` for the shared UAT project. The server accepts that code whenever `NODE_ENV` and `KATALIST_ENV` are not "production". |
| B-07 | Medium | Policy `20260818144945:189`; trigger `20260818161732:402`; `20260918100000:9` | A `list_messages` author can update `pinned_at` (which bypasses `pin_list_message`'s role rule), `mentioned_profile_ids` and `thing_reference_ids` (validation is INSERT-only), and `attachment` and `kind`. `kind` has no CHECK, so any viewer can insert spoofed system or call events. |
| B-08 | Medium | Policy `20260818142601:273`; trigger `20260818161732:381` | A `thing_comments` author can update `mention_ids` and `thing_reference_ids` after insert, bypassing the INSERT-only validation (20261006150000:141, 20261009170000:74). |
| B-09 | Medium | `20260825102422:130`; `20260820003000:4`; `20260825065954:18,64` | `list_team_directory()` returns connections' `phone_e164` with no block filter, and it is still granted to `authenticated`. `resolve_actor_identities`, `resolve_profile_identities` and `list_visible_profile_identities` ignore blocks. Both contradict the privacy intent stated at 20261013250000:1-9. |
| B-10 | Medium | `20260818161732:2, 98-117`; `20260824092736:128`; `20260818150623:86` | An external identity is claimed by phone or email when the `auth.users` row is inserted, and `claim_external_identity` checks phone equality, not `phone_confirmed_at`. `create_external_actor` is still callable by `authenticated` without a rate limit; `external_identities.phone_e164` is UNIQUE, so its error reveals whether a phone was invited. |
| B-11 | Medium, functional (confirmed) | `20260818180122:27-37`; `20260903161000:1`; `server/handlers/things/reopen.post.ts:50-61` | A cancelled Thing cannot be reopened. `validate_thing_transition` freezes sorted and cancelled rows for every role, so both `reopen_thing` and the service-role UPDATE in `/api/things/reopen` raise "this Thing is cancelled and can no longer change". The mobile app calls the route and then falls back to the RPC, so both paths fail. The route also skips any status predicate or audit trail. |
| B-12 | Medium | `src/routes/api/jobs/daily-maintenance.ts:18-21`; `src/routes/api/jobs/escalate-nudges.ts:14-17`; `server/handlers/qa/evidence/cleanup.post.ts:14` | `CRON_SECRET` is compared with `===`/`!==`, not in constant time. There is no missing-secret bypass, because an unset secret returns 401. |
| B-13 | Medium | `src/routes/api/coey/prepare-thought.ts:41-45` | It returns `e.message` for any error, including PostgREST errors (server/lib/coey/agent/workspace.ts:107, 179), model JSON parse errors and fetch errors. |
| B-14 | Low-Medium | `server/handlers/buckets/add-item.post.ts:28`; `lists/add-member.post.ts:58,78`; `lists/change-role.post.ts:32`; `lists/remove-member.post.ts:31`; `lists/resolve-names.post.ts:24`; `things/reopen.post.ts:64`; `things/complete-attachment.post.ts:57,67`; `things/sign-attachments.post.ts:37,47`; `src/routes/api/assistant/nudge.ts:69,78`; `jobs/daily-maintenance.ts:28`; `jobs/escalate-nudges.ts:24` | Raw database or storage error messages are returned to clients; h3 v2 serialises handled error messages. |
| B-15 | Low | `20260918160000:22` (bucket_notes update); `20260930140000:39` (bucket_note_attachments); `20260918210000:216` (hub_files) | These UPDATE policies have no WITH CHECK, or only a weak one. Rows can be re-pointed: a note to a Bucket the user does not own, an attachment to another note, and `created_by` rewritten by any collaborator. |
| B-16 | Low | `20260930140000:59-68` | `bucket_note_links` has no UPDATE policy, but both clients upsert. The conflict path is suspected to fail RLS (CONTRACT-005). |
| B-17 | Low (operational) | No creating migration; comment at 20260824122123:12 | Buckets `thing-attachments` and `list-covers` exist only if they were provisioned by hand. A fresh project has broken attachments and covers. |
| B-18 | Low | `server/lib/assistant-actions.ts:111` | The HMAC key for assistant action tokens falls back to `CRON_SECRET`, so one secret serves two purposes. |
| B-19 | Low | `20261013121000:31` | `find_person_for_connect` has no rate limit, so it can be used to enumerate members by exact phone or email. |
| B-20 | Low | `src/routes/api/auth/phone-login.ts:9-11, 26`; `server/lib/phone-auth.ts:66` | The per-IP limiter trusts the first `x-forwarded-for` value, which is suspected to be spoofable outside Vercel (Netlify and Nitro presets exist). A `null` JSON body is an unhandled 500. The limiter pepper falls back to the constant "katalist". |
| B-21 | Low | `src/routes/api/jobs/escalate-nudges.ts:33-39, 68-72` | `pushed_at` is stamped on every fetched row whether or not the send succeeded, and rows beyond 500 are never paged. |
| B-22 | Low | `src/routes/api/public/bridge/*.ts` | The unauthenticated Bridge routes have no rate limit. Token entropy (`kp.new_token`) is the only defence against guessing. |
| B-23 | Low | `src/routes/api/calls/ring.ts:31-36`; `nudges/notify.ts:31-36`; `things/notify-mention.ts:33-39`; `hub/notify-message.ts:35-41` | Service-role reads return 404 before the 403 check, which reveals whether an object exists. The ids are UUIDs, so the impact is low. |
| B-24 | Low | `20260917100000:20`; `katalist_mobile/lib/data/repositories/people_repository.dart:171` | Upserting a `device_tokens` row whose token still belongs to another profile fails the update check, so push registration fails after an account switch on the same device. |
| B-25 | Low | `src/routes/api/coey/conversation.ts:62-72`; `coey/reference-images.ts:27-35`; `assistant/nudge.ts:15-20`; `server/handlers/lists/resolve-names.post.ts:11` | Wrong status codes: 413, 400 and null-body cases return 502 or 500, and `resolve-names` accepts an unbounded or non-array `listIds`. |
| B-26 | Low | `server/lib/assistant-limits.ts:83-88`; `src/features/code-activity/server/http.server.ts:57-64` | Request bodies are buffered in full before the size check when `Content-Length` is absent, and several routes call `request.json()` with no bound. |
| B-27 | Low | `src/features/code-activity/server/http.server.ts:33` | A configuration fault (missing Supabase env) is reported as 401. |
| B-28 | Info | `vite.config.ts:16-23` vs `src/lib/reset-controls.server.ts:7-9` | The dev maintenance middleware blocks `/api/version`; production does not. |
| B-29 | Low | `server/lib/website-preview.ts:49` | Link preview has a socket idle timeout but no total deadline, so a slow-drip upstream can hold the request open. |
| B-30 | Low (suspected) | `src/lib/validate-redirect.ts:7-14` | `/\evil.example` passes the sanitiser, and the WHATWG URL parser treats `\` as `/`. Today the value goes to TanStack `navigate`, where a cross-origin `pushState` is expected to throw rather than redirect, but no test covers it. |
| B-31 | Low (suspected) | `server/routes/supabase/[...path].ts:16-20` | Percent-encoded dot segments may be normalised after the allow-list test. The impact is limited because the proxy adds no credentials. |
| B-32 | Low (latent) | `20261013230000:23-24` | `ALTER DEFAULT PRIVILEGES … REVOKE EXECUTE … FROM PUBLIC` per schema does not remove the global PUBLIC default, so future functions stay PUBLIC-executable unless revoked explicitly. Three kp trigger functions already are. |
| B-33 | Low (latent) | `20260818180122:179-302` | Test-infrastructure functions that insert into and delete from `auth.users` and toggle triggers ship in production migrations. Only `service_role` can run them. |
| B-34 | Low, functional | `20260825113403:15` vs mobile `people_repository.dart:62` | `list_assignable_people` returns no `profile_id`, so the mobile `profileId` is always null (CONTRACT-004). |

---

## Coverage summary

Recomputed on 7 Dec 2026 (Phase 3) from the rows above. A row counts as covered when a test exists on each automatable layer it lists, whether that test passes or fails; failing tests are product findings, listed in `docs/testing/failures/05-backend-security-platform.md`.

- **Cases:** 386. **GAP:** 0. **Partial:** 1 (RLS-102, kept as written while the product decision on client-sent `system` rows is pending; RPC-074 is likewise kept as written for the same reason and counts as covered because its current behaviour is asserted).
- **Covered by the manual checklist or an analyze-only integration test (no automated run here; the reason is in the row):** 10. Manual only: NAV-024, A11Y-009, CONTRACT-012. Automated part plus a manual hosted or deployment half: RLS-111, API-025, BUILD-011, BUILD-016, CONTRACT-001. Analyze-only integration tests (device run happens centrally on the emulator): NAV-022, and the release half of NAV-015.
- **Decision needed (current safety-relevant behaviour is tested):** BUILD-013 (no central boot-time config validator; each variable fails closed where it is used), A11Y-021 (no performance threshold agreed; recording is asserted).
- **Rows with at least one failing test:** 72. **Suspected bugs:** 36 entries (B-01 to B-34, including B-06b and B-06c). **Mobile/backend contract mismatches:** 8 numbered items.
- **How rows are classed:** "Covered" means a test asserts the rule directly on each listed automatable layer, or the row is a manual-device row with a checklist entry and its reason. "Partial" means part of the row is still unasserted; the row says what is missing. A covered row can still have failing tests; those failures are product findings, not missing tests.

**By layer**

| Layer | Cases | Covered | Partial or indirect | GAP |
|---|---|---|---|---|
| backend-sql | 214 | 213 | 1 | 0 |
| web-unit | 120 | 120 | 0 | 0 |
| web-e2e | 23 | 23 | 0 | 0 |
| mob-widget | 15 | 15 | 0 | 0 |
| mob-integration | 6 | 6 | 0 | 0 |
| manual-device | 8 | 8 | 0 | 0 |
| **Total** | **386** | **385 (99.7 %)** | **1** | **0** |

**By prefix**

| Prefix | Cases | Covered | Partial or indirect | GAP |
|---|---|---|---|---|
| SEC | 21 | 21 | 0 | 0 |
| RLS | 85 | 84 | 1 | 0 |
| RPC | 82 | 82 | 0 | 0 |
| API | 60 | 60 | 0 | 0 |
| CONTRACT | 14 | 14 | 0 | 0 |
| CODE | 29 | 29 | 0 | 0 |
| QA | 23 | 23 | 0 | 0 |
| DES | 11 | 11 | 0 | 0 |
| DEMO | 9 | 9 | 0 | 0 |
| NAV | 23 | 23 | 0 | 0 |
| A11Y | 12 | 12 | 0 | 0 |
| BUILD | 17 | 17 | 0 | 0 |
| **Total** | **386** | **385 (99.7 %)** | **1** | **0** |

**By priority**

| Priority | Cases | Covered | Partial or indirect | GAP |
|---|---|---|---|---|
| P1 | 186 | 185 | 1 | 0 |
| P2 | 139 | 139 | 0 | 0 |
| P3 | 61 | 61 | 0 | 0 |
| **Total** | **386** | **385 (99.7 %)** | **1** | **0** |

**By platform**

| Platform | Cases | Covered | Partial or indirect | GAP |
|---|---|---|---|---|
| backend | 144 | 143 | 1 | 0 |
| both | 102 | 102 | 0 | 0 |
| web | 117 | 117 | 0 | 0 |
| mobile | 23 | 23 | 0 | 0 |
| **Total** | **386** | **385 (99.7 %)** | **1** | **0** |

**What the numbers say (Phase 3, 7 Dec 2026).** Database authorisation runs directly in the PGLite replay (`tests/support/supabase-rls-harness.mjs`). Phase 3 added a real production build of the browser bundle with planted secret sentinels (`tests/build/build-client-bundle-secrets.test.mjs`), request-level API checks against the running TanStack Start handler (`tests/e2e/preview/backend-security-platform-catalogue05.spec.ts`), the typecheck, lint and Playwright-config gates as tests (`tests/build/build-gates.test.mjs`), and the remaining route and runbook checks (`tests/unit/api-catalogue05-direct.test.mjs`). New product findings from that work: TURN credentials are in the browser bundle (SEC-021, B-06b, now confirmed in the built output); an unregistered method on an API route returns the 200 HTML app shell instead of 404 or 405 (API-006); a forged first `X-Forwarded-For` value resets the per-IP sign-in limiter when no `x-real-ip` is set (API-025, B-20); the pending-migrations ledger omits `20261006150000_mention_notifications.sql` (BUILD-016); and warm SPA navigation misses the 300 ms p75 budget on the dev-server preview (A11Y-020, to be confirmed on a production preview). The largest open risks are unchanged: storage reads and uploads across Lists (B-03), status RPCs for callers without an actor (B-04), chat message rewrites (B-07), non-re-runnable UAT-lag migrations (BUILD-007 to BUILD-010) and colour contrast on every signed-in surface (A11Y-005).
