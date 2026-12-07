# Failing tests: 05 Backend, security and platform

Each row is a test that asserts the intended behaviour and fails because the product (or, for the
Mismatch 7 rows, its contract documentation) does not yet do it. The tests stay as written. Line numbers
refer to the working tree on 7 Dec 2026. Migration paths are under `supabase/migrations/`; mobile paths are
under `katalist_mobile/`. Bug numbers (B-xx) refer to the "Suspected bugs" table in
`../catalogue/05-backend-security-platform.md`.

## Backend SQL (PGLite replay, `tests/unit/backend/`)

| ID | Test file : test name | What fails | Likely cause file:line |
|---|---|---|---|
| SEC-002 | tests/unit/backend/global-acl.test.mjs : "SEC-002: anon cannot execute any function in public or katalist_priv" | anon keeps EXECUTE on three trigger functions (B-32). | `20261014120000_personal_court_placement.sql:55` (`katalist_priv.clear_personal_court_placement`), `20261207110000_chat_replies_reactions.sql:22` (`check_list_message_reply`) and `:63` (`set_list_message_reaction_list`) have no `REVOKE ... FROM PUBLIC, anon`; the default-privilege change at `20261013230000:23-24` does not cover them on a fresh replay. |
| SEC-009 | tests/unit/backend/global-acl.test.mjs : "SEC-009: no function in public or katalist_priv keeps EXECUTE for PUBLIC (defaults cannot be relied on)" | The same three functions keep PUBLIC EXECUTE (B-32). | As SEC-002. |
| RLS-004 | tests/unit/backend/identity-lists.test.mjs : "RLS-004: a user cannot set their own phone_e164 or email to an unverified value (B-02)" | The user can write an unverified phone or email onto their own profile. | `20260818125511:83,90` (GRANT UPDATE plus "profiles update own"). |
| RLS-013 | tests/unit/backend/identity-lists.test.mjs : "RLS-013: signup succeeds even when an existing profile carries the same (unverified) phone_e164 (B-02)" | Signup fails on `profiles_phone_e164_key` because another profile claimed the phone (B-02). | `20260818125511:83,90`. |
| RPC-030 | tests/unit/backend/identity-lists.test.mjs : "RPC-030: add_list_member refuses an unconnected profile and a blocking profile (B-01)" | The member is added. | `20260818144945_edbf836d-…sql:218-236`, granted at `:341`. |
| RPC-041 | tests/unit/backend/identity-lists.test.mjs : "RPC-041: find_person_for_connect is rate limited for a single caller" | No rate limit; every lookup answers (B-19). | `20261013121000_connect_discovery.sql:31`. |
| RPC-043 | tests/unit/backend/identity-lists.test.mjs : "RPC-043: resolve_actor_identities, resolve_profile_identities and list_visible_profile_identities hide a blocked pair (B-09)" | A blocked pair still resolves each other. | `20260825102422:130`; `20260820003000:4`; `20260825065954:18,64`. |
| RPC-044 | tests/unit/backend/identity-lists.test.mjs : "RPC-044: list_team_directory exposes no phone_e164 (or is not executable) (B-09)" | The directory returns `phone_e164`. | `20260825065954:18,64`. |
| RPC-052 | tests/unit/backend/identity-lists.test.mjs : "RPC-052: claim_external_identity refuses an unconfirmed phone (B-10)" | Raises the `uq_actors_profile` duplicate instead of a confirmation check. | `20260818161732:2, 98-117`; `20260824092736:128`. |
| RPC-053 | tests/unit/backend/identity-lists.test.mjs : "RPC-053: create_external_actor is rate limited or no longer executable (B-10)" | Unlimited calls succeed. | `20260818150623:86`, granted at `:380`. |
| RLS-067 | tests/unit/backend/things-buckets.test.mjs : "RLS-067: a comment author cannot move the comment or re-point mentions/references after insert (B-08)" | Updating `mention_ids` to someone without access is allowed. | Policy `20260818142601:273`; validation trigger is INSERT-only at `20260818161732:381`. |
| RPC-004 | tests/unit/backend/things-buckets.test.mjs : "RPC-004: a List collaborator without an actor row cannot change the owner's Thing through any status RPC (B-04)" | `cancel_thing`, `set_due` and other status RPCs succeed for a caller with no actor. | `20260818143455:385,458,495,530,566`; `20260818161732:197`; `20260903161000:1`. |
| RPC-011 | tests/unit/backend/things-buckets.test.mjs : "RPC-011: the owner can reopen a cancelled Thing (B-11)" | Raises "this Thing is cancelled and can no longer change". | Freeze trigger `20260818180122:27-37` runs before `reopen_thing` (`20260903161000:1`); see also `server/handlers/things/reopen.post.ts:50-61`. |
| RLS-043 | tests/unit/backend/things-buckets.test.mjs : "RLS-043: a note cannot be moved into a Bucket the author does not own (B-15)" | The `bucket_id` re-point succeeds. | `20260918160000:22` (UPDATE policy without a WITH CHECK on the Bucket owner). |
| RLS-045 CONTRACT-005 | tests/unit/backend/things-buckets.test.mjs : "RLS-045 CONTRACT-005: re-upserting an existing bucket_note_links row (client onConflict) succeeds as a no-op (B-16)" | "new row violates row-level security policy (USING expression) for table bucket_note_links". Contract mismatch 3. | `20260930140000:59-68` (SELECT, INSERT and DELETE policies only, no UPDATE). |
| RLS-085 | tests/unit/backend/notifications-chat.test.mjs : "RLS-085: re-registering a device token after an account switch moves it to the new profile (B-24)" | "new row violates row-level security policy (USING expression) for table device_tokens". | `20260917100000_device_tokens.sql:20` (UPDATE policy `profile_id = auth.uid()`); caller `katalist_mobile/lib/data/repositories/people_repository.dart:171`. |
| RLS-102 | tests/unit/backend/notifications-chat.test.mjs : "RLS-102: a chat message kind outside message/system is rejected (B-07)" | Any `kind` value is accepted. Note: the catalogue's stronger rule (reject client-sent `system` rows) is not asserted, because the web client itself posts call-history `system` rows (`src/features/lists/use-list-messages.ts:214-221`); that needs a product decision and a server-side path first. | `20260918100000_list_chat_attachments_and_events.sql:10` (no CHECK on `kind`). |
| RLS-103 | tests/unit/backend/notifications-chat.test.mjs : "RLS-103: a message author cannot rewrite pin, mentions, references, attachment or kind after posting (B-07)" | All five columns can be rewritten by the author. | Policy "list messages edited by author" `20260818144945:189`; INSERT-only validation `20260818161732:402`. |
| RLS-108 | tests/unit/backend/notifications-chat.test.mjs : "RLS-108: a collaborator cannot rewrite created_by on a Hub file someone else uploaded (B-15)" | `created_by` changes. | `20260918210000:216` (UPDATE policy with no column guard). |
| RLS-150 | tests/unit/backend/notifications-chat.test.mjs : "RLS-150: a collaborator who deletes a Hub file can also remove its blob (no orphaned upload)" | Storage DELETE is uploader-only, so the blob stays. Contract mismatch 8. | `20261006140000_restore_list_chat_hub_files_storage.sql:53`; mobile swallows the error at `lib/features/team/data/team_hub_repository.dart:398`. |
| RLS-140 | tests/unit/backend/storage-features-contract.test.mjs : "RLS-140: thing-attachments and list-covers buckets are created by a migration, so a fresh project works (B-17)" | Neither bucket exists after a full replay. Contract mismatch 6. | No creating migration; comment at `20260824122123:12`. |
| RLS-142 | tests/unit/backend/storage-features-contract.test.mjs : "RLS-142: a list-chat file is not readable by someone outside the List (B-03)" | An outsider can read the object. | `20261006140000:15`. |
| RLS-143 | tests/unit/backend/storage-features-contract.test.mjs : "RLS-143: a hub-files object is not readable by someone outside the List (B-03)" | An outsider can read the object. | `20261006140000:37`. |
| RLS-144 | tests/unit/backend/storage-features-contract.test.mjs : "RLS-144: a list-covers object is not readable by someone outside the List (B-03)" | An outsider can read the object. | `20261006120000:6`. |
| RLS-145 | tests/unit/backend/storage-features-contract.test.mjs : "RLS-145: someone outside a List cannot upload into its list-chat or list-covers prefix (B-03)" | An outsider can upload into another List's prefix. | `20261006140000:20,42`; `20261006120000:11` (INSERT checks only `owner = auth.uid()`). |
| CONTRACT-004 | tests/unit/backend/storage-features-contract.test.mjs : "CONTRACT-004: list_assignable_people returns the profile_id the mobile app reads (B-34)" | Returns only `actor_id, display_name, avatar_url`. Contract mismatch 2. | `20260825113403:15` vs `katalist_mobile/lib/data/repositories/people_repository.dart:62`. |
| BUILD-007 | tests/unit/backend/migration-lint.test.mjs : "BUILD-007: every migration UAT may lag on is schema-tolerant (re-runnable guards on tables, indexes, policies, triggers, publication)" | 16 unguarded statements. | `20261014120000:2,13,64`; `20261014140000:3,10,48`; `20261014160000:3,5,6,7,13`; `20261016120000:14-18`. |
| BUILD-008 | tests/unit/backend/migration-lint.test.mjs : "BUILD-008: no migration truncates, deletes without WHERE or drops a table without review" | Two unreviewed `DROP TABLE IF EXISTS` statements. After review, add `file:line` to `REVIEWED_DESTRUCTIVE` in the test. | `20261013120000_explicit_connections.sql:15-16`. |
| BUILD-009 | tests/unit/backend/migration-lint.test.mjs : "BUILD-009: no migration opens or commits its own transaction" | `BEGIN` and `COMMIT` in a migration. | `20261206120000_profile_cover_upload.sql:8,44`. |
| BUILD-010 | tests/unit/backend/migration-lint.test.mjs : "BUILD-010: every migration UAT may lag on applies a second time on top of the full replay" | Four files fail on re-run ("already exists"). | `20261014120000`, `20261014140000`, `20261014160000`, `20261016120000` (same statements as BUILD-007). |

## Web e2e (preview, `tests/e2e/preview/backend-security-platform-catalogue05.spec.ts`)

| ID | Test file : test name | What fails | Likely cause file:line |
|---|---|---|---|
| A11Y-005 | tests/e2e/preview/backend-security-platform-catalogue05.spec.ts : "A11Y-005: signed-in demo surfaces have no serious or critical axe violations" | axe `color-contrast` (serious) on every signed-in surface: Court 42 nodes, Lists 13, List detail 13, Nudges 9, Team 11, Buckets 2, Me 1. First node on each: `#667085` on `#eef1f8` at 12 px is 4.39:1 (needs 4.5:1). | `src/components/layout/TopNav.tsx:109,130` (inactive Work/Home toggle label); the remaining nodes are listed in the Playwright report for that test. |

## Web unit (`tests/unit/`)

| ID | Test file : test name | What fails | Likely cause file:line |
|---|---|---|---|
| API-090 | tests/unit/api-lists-things-routes.test.mjs : "API-090: /api/buckets/add-item maps an add_to_bucket error to 403 without the raw database message" | The 403 body carries the raw database message. | `server/handlers/buckets/add-item.post.ts:28`. |
| API-091 DEMO-007 | tests/unit/api-lists-things-routes.test.mjs : "API-091 DEMO-007: add-member with a personId that matches a demo persona only by substring makes no service-role lookup or createUser in a non-demo deployment, and returns 4…" | The service-role lookup runs (B-05). | `server/handlers/lists/add-member.post.ts:39-63`. |
| API-092 | tests/unit/api-lists-things-routes.test.mjs : "API-092: /api/lists/add-member from a non-owner returns 403 without the RPC's raw text" | Raw RPC text in the body. | `server/handlers/lists/add-member.post.ts:78`. |
| API-092 | tests/unit/api-lists-things-routes.test.mjs : "API-092: /api/lists/change-role from a non-owner returns 403 without the RPC's raw text" | Raw RPC text in the body. | `server/handlers/lists/change-role.post.ts:32`. |
| API-092 | tests/unit/api-lists-things-routes.test.mjs : "API-092: /api/lists/remove-member from a non-owner returns 403 without the RPC's raw text" | Raw RPC text in the body. | `server/handlers/lists/remove-member.post.ts:31`. |
| API-093 | tests/unit/api-lists-things-routes.test.mjs : "API-093: /api/lists/resolve-names with listIds that is not an array returns 400 (not a 500 TypeError)" | 500 TypeError. | `server/handlers/lists/resolve-names.post.ts:11`. |
| API-093 | tests/unit/api-lists-things-routes.test.mjs : "API-093: /api/lists/resolve-names with more than 500 ids returns 400 before any read" | No size cap. | `server/handlers/lists/resolve-names.post.ts:11`. |
| API-093 | tests/unit/api-lists-things-routes.test.mjs : "API-093: /api/lists/resolve-names does not answer a database error with 200 {ok:false, error}" | 200 with `{ok:false, error}`. | `server/handlers/lists/resolve-names.post.ts:24`. |
| API-095 | tests/unit/api-lists-things-routes.test.mjs : "API-095: a /api/things/complete-attachment storage failure is a 500 that does not echo the storage message" | Storage message echoed. | `server/handlers/things/complete-attachment.post.ts:57`. |
| API-095 | tests/unit/api-lists-things-routes.test.mjs : "API-095: a /api/things/complete-attachment RPC failure is a 500 that does not echo the RPC message" | RPC message echoed. | `server/handlers/things/complete-attachment.post.ts:67`. |
| API-097 | tests/unit/api-lists-things-routes.test.mjs : "API-097: /api/things/reopen of a cancelled Thing that the database refuses has a defined, neutral outcome (no raw trigger text)" | Raw trigger text returned (B-11). | `server/handlers/things/reopen.post.ts:64`. |
| API-099 | tests/unit/api-lists-things-routes.test.mjs : "API-099: /api/nudges/notify sends no push when no nudge_thing was recorded in the cooldown window" | A push is sent without a recorded nudge (B-06). | `src/routes/api/nudges/notify.ts`. |
| API-101 | tests/unit/api-lists-things-routes.test.mjs : "API-101: /api/calls/ring with more than 50 memberIds returns 400 and rings nobody" | The list is sliced to 50 and rung. | `src/routes/api/calls/ring.ts`. |
| API-101 | tests/unit/api-lists-things-routes.test.mjs : "API-101: /api/calls/ring with an unknown callType returns 400" | Returns 200. | `src/routes/api/calls/ring.ts`. |
| API-101 | tests/unit/api-lists-things-routes.test.mjs : "API-101: a non-party to /api/calls/ring gets the same response as for an unknown List (no existence oracle)" | 500 for a non-party vs 404 for an unknown List. | `src/routes/api/calls/ring.ts:31-36`. |
| API-041 | tests/unit/api-cron-secrets.test.mjs : "API-041: daily-maintenance and escalate-nudges compare CRON_SECRET in constant time (source assertion)" | Plain string comparison. | `src/routes/api/jobs/daily-maintenance.ts:18-21`; `src/routes/api/jobs/escalate-nudges.ts:14-17`. |
| API-043 | tests/unit/api-cron-secrets.test.mjs : "API-043: escalate-nudges stamps pushed_at only on rows whose push was sent, and rows beyond the first 500 are picked up on the next run" | Rows are stamped regardless of the send result. | `src/routes/api/jobs/escalate-nudges.ts:68-72`. |
| API-046 | tests/unit/api-cron-secrets.test.mjs : "API-046: /api/qa/evidence/cleanup compares CRON_SECRET in constant time (source assertion)" | Plain string comparison. | `server/handlers/qa/evidence/cleanup.post.ts:14`. |
| API-048 | tests/unit/api-cron-secrets.test.mjs : "API-048: a 500 from /api/jobs/daily-maintenance carries no raw database error.message" | Raw message in the 500. | `src/routes/api/jobs/daily-maintenance.ts:28`. |
| API-048 | tests/unit/api-cron-secrets.test.mjs : "API-048: a 500 from /api/jobs/escalate-nudges carries no raw database error.message" | Raw message in the 500. | `src/routes/api/jobs/escalate-nudges.ts:24`. |
| API-005 | tests/unit/api-auth-validation.test.mjs : "API-005: a code-activity route with Supabase env unset returns 503, not 401" | Returns 401. | `src/features/code-activity/server/http.server.ts:33`. |
| API-007 | tests/unit/api-auth-validation.test.mjs : "API-007: readBoundedJson rejects an over-limit body without Content-Length with 413 before buffering the whole body" | The whole body is buffered first. | `server/lib/assistant-limits.ts:83-88`. |
| API-008 | tests/unit/api-auth-validation.test.mjs : "API-008: a JSON body of null to /api/assistant/nudge, /api/auth/phone-login or /api/coey/conversation returns 400" | A null body is not a 400. | `src/routes/api/assistant/nudge.ts:15-20`; `src/routes/api/auth/phone-login.ts:20-26`; `src/routes/api/coey/conversation.ts:62-72`. |
| API-021 | tests/unit/api-auth-validation.test.mjs : "API-021: login-config returns the static code in static mode, but never when KATALIST_ENV=production" | The static code is returned in production. | `server/lib/phone-auth.ts:28-31`. |
| SEC-026 | tests/unit/api-auth-validation.test.mjs : "SEC-026: with KATALIST_AUTH_LIMIT_SECRET and SUPABASE_SERVICE_ROLE_KEY both unset, phone-login refuses to run instead of using the constant pepper" | A constant pepper is used. | `server/lib/phone-auth.ts:66`. |
| API-063 | tests/unit/api-assistant-coey-routes.test.mjs : "API-063: with ASSISTANT_ACTION_SECRET unset in production, preview and confirm return 503 and never fall back to CRON_SECRET" | Falls back to `CRON_SECRET`. | `server/lib/assistant-actions.ts:111`. |
| API-069 | tests/unit/api-assistant-coey-routes.test.mjs : "API-069: /api/coey/prepare-thought turns a fetch error or a model JSON parse error into a generic 502 without e.message" | `e.message` is echoed. | `server/lib/coey/prepare-thought.ts:41-45`. |
| API-070 | tests/unit/api-assistant-coey-routes.test.mjs : "API-070: /api/coey/conversation returns 413 for a state over 64,000 characters" | Returns 502. | `src/routes/api/coey/conversation.ts:62-72`. |
| API-071 | tests/unit/api-assistant-coey-routes.test.mjs : "API-071: /api/coey/reference-images with a null JSON body returns 400, not 502" | Returns 502. | `server/lib/coey/reference-images.ts:27-35`. |
| API-074 | tests/unit/api-link-preview-ssrf.test.mjs : "API-074: an upstream that drips bytes slowly ends within a fixed total deadline (30 s simulated)" | No total deadline. | `server/lib/website-preview.ts:49`. |
| API-122 | tests/unit/api-code-activity-routes.test.mjs : "API-122: 1,000 Bridge redeem attempts in a minute from one IP are rate-limited" | No rate limit on Bridge redeem. | `src/routes/api/public/bridge/redeem.ts` (no limiter). |
| SEC-021 | tests/unit/api-secrets-bundle.test.mjs : "SEC-021: VITE_TURN_CREDENTIAL, VITE_TURN_USERNAME and VITE_METERED_API_KEY are not referenced by client-reachable source (static check)" | TURN secrets are read by client code. | `src/features/calls/call-room.ts:153-154,174`. |
| SEC-023 | tests/unit/api-secrets-bundle.test.mjs : "SEC-023: netlify.toml does not commit VITE_KATALIST_FIXED_OTP for a deployment pointed at a shared Supabase project" | The fixed OTP is committed. | `netlify.toml:9-11`. |
| SEC-024 | tests/unit/api-secrets-sweep.test.mjs : "SEC-024: no /api route echoes an upstream error's text (sentinel) in its HTTP body, across every route and method" | Several routes echo the sentinel. | daily-maintenance, escalate-nudges, add-item and `server/handlers/things/sign-attachments.post.ts:37,47`. |
| DEMO-005 | tests/unit/platform-shell.test.mjs : "DEMO-005: Arjun's fixtures reach screens only through local-state, and every consumer gates local-state on a preview session (source)" | A consumer reads fixtures without the preview gate. | `src/features/court/CourtWorkspace.tsx:6,64`. |
| NAV-002 | tests/unit/platform-shell.test.mjs : "NAV-002: sanitizeRedirectTarget accepts only same-app paths and rejects /\\evil.example and other backslash forms" | Backslash forms are accepted (B-30). | `src/lib/validate-redirect.ts:7-14`. |
| NAV-010 | tests/unit/platform-shell.test.mjs : "NAV-010: the Supabase proxy cannot be steered outside the allow-list with percent-encoded dot segments" | Encoded dot segments escape the allow-list (B-31). | `server/routes/supabase/[...path].ts:16-20`. |
| API-028 | tests/unit/platform-shell.test.mjs : "API-028: the Vite dev maintenance middleware still serves /api/version, matching production" | Dev middleware blocks `/api/version`. | `vite.config.ts:16-23`. |

## Mobile widget (`katalist_mobile/test/`)

| ID | Test file : test name | What fails | Likely cause file:line |
|---|---|---|---|
| Mismatch 1 (CONTRACT-001) | katalist_mobile/test/contract/wire_contract_test.dart : "Mismatch 1: when the backend rejects mention_ids (PGRST204) the comment still posts without mention_ids" | The comment fails; there is no retry without `mention_ids`. | `lib/data/repositories/thing_repository.dart:87-101`; `lib/data/db/db_errors.dart:23-26`. |
| Mismatch 8 | katalist_mobile/test/contract/wire_contract_test.dart : "Mismatch 8: the brief latest-comment query filters deleted_at is null" | No `deleted_at` filter. | `lib/features/notifications/data/brief_data.dart:132-139`. |
| Mismatch 8 | katalist_mobile/test/contract/wire_contract_test.dart : "Mismatch 8: a deleted newest comment is not shown as the latest comment" | The deleted comment is shown. | `lib/features/notifications/data/brief_data.dart:132-139`. |
| Mismatch 8 | katalist_mobile/test/contract/wire_contract_test.dart : "Mismatch 8: a replayed comment (23505) that has mentions still asks for the mention push" | A 23505 replay throws `AlreadyApplied` and never calls `/api/things/notify-mention`. | `lib/data/repositories/thing_repository.dart:98-100`. |
| Mismatch 7 | katalist_mobile/test/contract/api_map_doc_test.dart : "Mismatch 7: handlers are documented under server/handlers, not server/api" | API_MAP.md still points at `server/api/**`. | `docs/API_MAP.md:32` (and every handler reference). |
| Mismatch 7 | katalist_mobile/test/contract/api_map_doc_test.dart : "Mismatch 7: the web device limit is documented as p_max 3 (src/hooks/useSession.ts)" | Documented as default 2. | `docs/API_MAP.md:160` vs `src/hooks/useSession.ts:171`. |
| Mismatch 7 | katalist_mobile/test/contract/api_map_doc_test.dart : "Mismatch 7: the 5-file attachment limit, list_read_state and catch_and_start are documented" | Not documented. | `docs/API_MAP.md` §3 (attachments, near :251); limit at `20260824122123:169`. |
| Mismatch 7 | katalist_mobile/test/contract/api_map_doc_test.dart : "Mismatch 7: the device_tokens DELETE policy, profile-covers and list_message_reactions are documented" | Still says there is no contract for removing a token; the other two are missing. | `docs/API_MAP.md:532`; policy `20261207120100_device_tokens_delete_own.sql:5`. |
| NAV-023 | katalist_mobile/test/app/lifecycle_test.dart : "NAV-023: the whole-app harness (appTestOverrides, which can open a DM) resolves TeamConversationChrome" | `appTestOverrides` lacks `featureOverrides`. This is a shared test-support file, not production code. | `test/support/app_harness.dart:23-56`. |

## Untestable without a seam

| ID | Why | What would make it testable |
|---|---|---|
| BUILD-013 | The fail-fast config check cannot be exercised without changing the boot path; `VITE_SUPABASE_PROJECT_ID` is not read by any app code. | An exported config validator called at boot. |
| NAV-015 (release half) | `kDebugMode` is a compile-time constant at `katalist_mobile/lib/features/tabs/tab_root_screen.dart:48`, and `TabRootScreen` is not used by any route. | Inject the debug flag (for example through a provider), or delete the unused screen. |
| API-006, API-010 | Only handler-table or source-level assertions are possible without a request-level seam. | A shared handler factory that tests can call with a fake event. |
| NAV-022 | Integration only (sign-out with unsent writes, then sign-in); covered at analyze level in `katalist_mobile/integration_test/account_outbox_test.dart`. | Run on a device or emulator. |

## Needs a real backend

| ID | Why |
|---|---|
| NAV-011 (web e2e half) | `/connect/$handle` calls `find_person_for_connect` directly with no preview handling, so against the dead Supabase URL the page shows the network-error state. The neutral not-found and blocked-equals-unknown rule is covered at the SQL level by `tests/unit/backend/identity-lists.test.mjs` "NAV-011: …" (passes). |
| RLS-111 hosted half, CONTRACT-012, CONTRACT-001, BUILD-011, BUILD-016, API-025 | Listed in `../manual/05-backend-security-platform.md`. |
