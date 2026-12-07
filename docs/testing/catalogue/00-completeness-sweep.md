# 00 · Completeness sweep

Written 7 Dec 2026 on branch `test/full-coverage-20261207`. Every inventory below was built mechanically by a script, not by hand, so that the list of things to test does not depend on what someone remembered. An item counts as covered when at least one row of a catalogue table (files `01` to `07`) names it by path, class, function, table, trigger, policy or setting label.

## How it was built

- Script: `/private/tmp/claude-501/s/023503114692/scratchpad/sweep/inventory.py` (re-run with `python3 -I inventory.py --md <this file>`). It is a session scratch file; the method is recorded here so the sweep can be rebuilt.
- SQL inventories come from the final migration state, not from grepping the files: all 131 migrations were replayed into in-memory PGLite with `tests/support/supabase-rls-harness.mjs` (`sql-inventory.mjs`) and `pg_proc`, `pg_class`, `pg_trigger`, `pg_policies` and `storage.buckets` were read. Functions or tables dropped by a later migration are therefore not listed. Overloads count once.
- Web routes: every `src/routes/*.tsx`. API: every `src/routes/api/**/*.ts` plus `server/handlers/**`, `server/routes/**` and `server/middleware/*`. Library files under `server/lib/` are reached through those routes and are not listed separately.
- Mobile routes: every `GoRoute` in `lib/app/router.dart` and `lib/features/*/routes.dart`, with path constants resolved. Mobile widgets: every public class in `lib/**` whose name ends in `Screen`, `Sheet` or `Dialog`.
- Web dialogs: every `src/**/*.tsx` outside `components/ui/` that renders `Dialog`, `AlertDialog`, `Sheet`, `Drawer`, `role="dialog"` or `aria-modal`.
- Settings: curated from `src/routes/me.tsx`, `src/features/me/*`, `src/features/code-activity/ConnectionPanels.tsx` and `katalist_mobile/lib/features/you/routes.dart`, plus the three product-wide settings the brief asked about (theme, account deletion, data export).
- Matching is by name, so a row that tests an item without naming it does not count. Where the sweep found no row, a row naming the item was added to `07-cross-cutting.md` (section S, "Sweep gaps"), so every item now has at least one named case.

## Summary

| Inventory | Items | MISSING before | MISSING after |
|---|---|---|---|
| Web routes (src/routes/*.tsx) | 18 | 0 | 0 |
| Web API routes and server handlers (src/routes/api/**, server/**) | 91 | 19 | 0 |
| Mobile GoRoutes (lib/app/router.dart and lib/features/*/routes.dart) | 65 | 25 | 0 |
| Mobile screen widgets (classes ending in Screen, Sheet or Dialog) | 93 | 78 | 0 |
| SQL functions and RPCs (public, katalist_priv; final migration state) | 341 | 112 | 0 |
| Tables and views (public, katalist_priv; final migration state) | 96 | 30 | 0 |
| Triggers (final migration state) | 79 | 64 | 0 |
| Storage buckets and storage policies (final migration state) | 37 | 8 | 0 |
| Web dialogs and modals | 35 | 32 | 0 |
| User-facing settings and toggles | 28 | 14 | 0 |
| **Total** | **883** | **382** | **0** |

"MISSING before" is the count with catalogues 01 to 06 as they stood when the sweep first ran (06 was still being written). "MISSING after" includes `07-cross-cutting.md`.

## 1. Web routes (src/routes/*.tsx)

| Item | Catalogue IDs covering it | Status |
|---|---|---|
| (root layout, error and not-found components)  (src/routes/__root.tsx) | NAV-003, XC-ERR-001, XC-ERR-002 | covered |
| /auth  (src/routes/auth.tsx) | AUTH-030, AUTH-047, AUTH-093, AUTH-095, ONB-021, ONB-025 (+18 more) | covered |
| /bridge/$token  (src/routes/bridge.$token.tsx) | GUARD-003, DEMO-008 | covered |
| /buckets/$bucketId  (src/routes/buckets.$bucketId.tsx) | CTX-006, BUCKET-032, NOTE-016, XC-DLG-003 | covered |
| /buckets  (src/routes/buckets.index.tsx) | CTX-006, BUCKET-001, BUCKET-010, BUCKET-032, NOTE-016, NAV-001 (+1 more) | covered |
| /buckets  (src/routes/buckets.tsx) | CTX-006, BUCKET-001, BUCKET-010, BUCKET-032, NOTE-016, NAV-001 (+1 more) | covered |
| /connect/$handle  (src/routes/connect.$handle.tsx) | GUARD-003, CONN-001, CONN-012, TEAM-022, TEAM-023, TEAM-035 (+1 more) | covered |
| /  (src/routes/index.tsx) | AUTH-093, ONB-022, ONB-034, GUARD-007, PUSH-014, TOUR-001 (+27 more) | covered |
| /lists/$listId  (src/routes/lists.$listId.tsx) | GUARD-002, PUSH-014, LIST-035, LIST-041, LIST-059, MEM-023 (+6 more) | covered |
| /lists  (src/routes/lists.index.tsx) | GUARD-002, PUSH-009, PUSH-014, LIST-001, LIST-002, LIST-035 (+19 more) | covered |
| /lists  (src/routes/lists.tsx) | GUARD-002, PUSH-009, PUSH-014, LIST-001, LIST-002, LIST-035 (+18 more) | covered |
| /me  (src/routes/me.tsx) | PUSH-014, FEED-028, NAV-001, UPL-AVA-004, XC-NAV-001, XC-DLG-003 | covered |
| /nudges  (src/routes/nudges.tsx) | NUDGE-001, NUDGE-012, NUDGE-014, ESC-026, JOB-013, NAV-001 (+2 more) | covered |
| /onboarding  (src/routes/onboarding.tsx) | ONB-025, ONB-026, ONB-027, GUARD-003 | covered |
| /team/$conversationId  (src/routes/team.$conversationId.tsx) | PUSH-014, CTX-005, CHAT-043, DM-007, FEED-016, FEED-028 (+2 more) | covered |
| /team  (src/routes/team.index.tsx) | ONB-041, PUSH-009, PUSH-014, TOUR-005, CUP-018, CTX-005 (+17 more) | covered |
| /team  (src/routes/team.tsx) | ONB-041, PUSH-009, PUSH-014, TOUR-005, CUP-018, CTX-005 (+17 more) | covered |
| /welcome  (src/routes/welcome.tsx) | AUTH-044, ONB-020, ONB-021, ONB-022, ONB-023, ONB-024 (+5 more) | covered |

## 2. Web API routes and server handlers (src/routes/api/**, server/**)

| Item | Catalogue IDs covering it | Status |
|---|---|---|
| /api/assistant/action/confirm  (src/routes/api/assistant/action/confirm.ts) | API-061 | covered |
| /api/assistant/action/preview  (src/routes/api/assistant/action/preview.ts) | ACT-001, API-060 | covered |
| /api/assistant/nudge  (src/routes/api/assistant/nudge.ts) | NUDGE-028, NUDGE-029, NUDGE-043, API-008, API-064, B-14 | covered |
| /api/assistant/query  (src/routes/api/assistant/query.ts) | COEY-002, COEY-019, API-006, API-009, API-065 | covered |
| /api/assistant/stream  (src/routes/api/assistant/stream.ts) | COEY-001, COEY-002, COEY-009, COEY-019, API-066 | covered |
| /api/assistant/voice-config  (src/routes/api/assistant/voice-config.ts) | VOICE-002, API-067 | covered |
| /api/auth/login-config  (src/routes/api/auth/login-config.ts) | AUTH-001, API-020, CONTRACT-014, B-06c | covered |
| /api/auth/phone-login  (src/routes/api/auth/phone-login.ts) | AUTH-005, AUTH-065, API-008, API-023, B-20 | covered |
| /api/buckets/add-item  (src/routes/api/buckets/add-item.ts) | BUCKET-018, BUCKET-021, API-090 | covered |
| /api/calls/ring  (src/routes/api/calls/ring.ts) | CALL-007, CALL-008, API-101, B-23 | covered |
| /api/code-activity/assignee-candidates  (src/routes/api/code-activity/assignee-candidates.ts) | XC-API-003 | covered |
| /api/code-activity/branches  (src/routes/api/code-activity/branches.ts) | XC-API-001 | covered |
| /api/code-activity/capabilities  (src/routes/api/code-activity/capabilities.ts) | XC-API-003 | covered |
| /api/code-activity/change-stats  (src/routes/api/code-activity/change-stats.ts) | XC-API-001 | covered |
| /api/code-activity/changes/detail  (src/routes/api/code-activity/changes/detail.ts) | XC-API-003 | covered |
| /api/code-activity/changes/draft  (src/routes/api/code-activity/changes/draft.ts) | CODE-026 | covered |
| /api/code-activity/changes/summary  (src/routes/api/code-activity/changes/summary.ts) | XC-API-001 | covered |
| /api/code-activity/commit-detail  (src/routes/api/code-activity/commit-detail.ts) | CODE-021 | covered |
| /api/code-activity/commits  (src/routes/api/code-activity/commits.ts) | XC-API-001 | covered |
| /api/code-activity/compare  (src/routes/api/code-activity/compare.ts) | XC-API-001 | covered |
| /api/code-activity/connection  (src/routes/api/code-activity/connection.ts) | CODE-025 | covered |
| /api/code-activity/consent  (src/routes/api/code-activity/consent.ts) | XC-SET-009, XC-API-003 | covered |
| /api/code-activity/deployments  (src/routes/api/code-activity/deployments.ts) | XC-API-001 | covered |
| /api/code-activity/drafts/confirm  (src/routes/api/code-activity/drafts/confirm.ts) | CODE-027 | covered |
| /api/code-activity/feed  (src/routes/api/code-activity/feed.ts) | XC-API-003 | covered |
| /api/code-activity/github/authorize/callback  (src/routes/api/code-activity/github/authorize/callback.ts) | CODE-024 | covered |
| /api/code-activity/github/authorize/start  (src/routes/api/code-activity/github/authorize/start.ts) | CODE-023 | covered |
| /api/code-activity/github/repositories  (src/routes/api/code-activity/github/repositories.ts) | XC-API-003 | covered |
| /api/code-activity/refresh  (src/routes/api/code-activity/refresh.ts) | XC-API-003 | covered |
| /api/code-activity/workspace-confirm  (src/routes/api/code-activity/workspace-confirm.ts) | XC-API-002 | covered |
| /api/code-activity/workspace-source  (src/routes/api/code-activity/workspace-source.ts) | XC-API-002 | covered |
| /api/coey/capabilities  (src/routes/api/coey/capabilities.ts) | THOUGHT-023, API-067 | covered |
| /api/coey/conversation  (src/routes/api/coey/conversation.ts) | THOUGHT-020, API-008, API-070, B-25 | covered |
| /api/coey/interpret  (src/routes/api/coey/interpret.ts) | THOUGHT-013, API-068 | covered |
| /api/coey/prepare-thought  (src/routes/api/coey/prepare-thought.ts) | THOUGHT-001, API-069, B-13 | covered |
| /api/coey/reference-images  (src/routes/api/coey/reference-images.ts) | THOUGHT-018, API-071 | covered |
| /api/hub/notify-message  (src/routes/api/hub/notify-message.ts) | CHAT-005, HUB-044, API-100 | covered |
| /api/jobs/code-activity-drain  (src/routes/api/jobs/code-activity-drain.ts) | API-045 | covered |
| /api/jobs/coey-followups  (src/routes/api/jobs/coey-followups.ts) | JOB-001, JOB-003, RPC-105, API-044 | covered |
| /api/jobs/daily-maintenance  (src/routes/api/jobs/daily-maintenance.ts) | API-040, API-047, B-12 | covered |
| /api/jobs/escalate-nudges  (src/routes/api/jobs/escalate-nudges.ts) | API-040, API-047, B-12, B-21 | covered |
| /api/link-preview  (src/routes/api/link-preview.ts) | API-072 | covered |
| /api/lists/add-member  (src/routes/api/lists/add-member.ts) | MEM-005, MEM-008, API-091, API-092, DEMO-007 | covered |
| /api/lists/change-role  (src/routes/api/lists/change-role.ts) | MEM-011 | covered |
| /api/lists/remove-member  (src/routes/api/lists/remove-member.ts) | MEM-014 | covered |
| /api/lists/resolve-names  (src/routes/api/lists/resolve-names.ts) | LIST-060, API-093 | covered |
| /api/nudges/notify  (src/routes/api/nudges/notify.ts) | ACT-009, NUDGE-025, NUDGE-037, NUDGE-038, NUDGE-039, NUDGE-040 (+2 more) | covered |
| /api/people/directory  (src/routes/api/people/directory.ts) | PEOP-002, TEAM-028, API-094 | covered |
| /api/public/bridge/act  (src/routes/api/public/bridge/act.ts) | XC-API-004 | covered |
| /api/public/bridge/comment  (src/routes/api/public/bridge/comment.ts) | XC-API-004 | covered |
| /api/public/bridge/redeem  (src/routes/api/public/bridge/redeem.ts) | BRDG-001, API-120 | covered |
| /api/public/bridge/thing  (src/routes/api/public/bridge/thing.ts) | BRDG-001, API-121 | covered |
| /api/public/code-activity/github/webhook  (src/routes/api/public/code-activity/github/webhook.ts) | CODE-028 | covered |
| /api/push/test  (src/routes/api/push/test.ts) | NOTIF-005, PUSH-018, PUSH-019, API-102 | covered |
| /api/qa/credentials/archive  (src/routes/api/qa/credentials/archive.ts) | QA-023 | covered |
| /api/qa/credentials/save  (src/routes/api/qa/credentials/save.ts) | QA-020 | covered |
| /api/qa/credentials/secret  (src/routes/api/qa/credentials/secret.ts) | QA-021, QA-043 | covered |
| /api/qa/credentials/status  (src/routes/api/qa/credentials/status.ts) | QA-022 | covered |
| /api/qa/evidence/abort  (src/routes/api/qa/evidence/abort.ts) | QA-026 | covered |
| /api/qa/evidence/begin  (src/routes/api/qa/evidence/begin.ts) | UPL-QA-001, XC-API-005 | covered |
| /api/qa/evidence/cleanup  (src/routes/api/qa/evidence/cleanup.ts) | API-046, UPL-ALL-009, UPL-QA-005 | covered |
| /api/qa/evidence/finalize  (src/routes/api/qa/evidence/finalize.ts) | QA-024 | covered |
| /api/qa/evidence/sign  (src/routes/api/qa/evidence/sign.ts) | QA-025 | covered |
| /api/things/complete-attachment  (src/routes/api/things/complete-attachment.ts) | FILE-001, API-095, CONTRACT-007, UPL-THING-001 | covered |
| /api/things/improve-description  (src/routes/api/things/improve-description.ts) | DESC-008, API-075 | covered |
| /api/things/notify-mention  (src/routes/api/things/notify-mention.ts) | MENT-006, API-098 | covered |
| /api/things/reopen  (src/routes/api/things/reopen.ts) | ACT-005, ACT-006, API-097, B-11 | covered |
| /api/things/sign-attachments  (src/routes/api/things/sign-attachments.ts) | API-096, UPL-THING-012 | covered |
| /api/version  (src/routes/api/version.ts) | ONB-045, API-026, API-027, API-028, NAV-016, B-28 | covered |
| server/handlers/buckets/add-item.post.ts | BUCKET-018, BUCKET-021, API-090, B-14 | covered |
| server/handlers/lists/add-member.post.ts | MEM-005, MEM-008, API-091, API-092, DEMO-007, B-01 (+1 more) | covered |
| server/handlers/lists/change-role.post.ts | MEM-011 | covered |
| server/handlers/lists/remove-member.post.ts | MEM-014 | covered |
| server/handlers/lists/resolve-names.post.ts | LIST-060, API-093, B-25 | covered |
| server/handlers/people/directory.get.ts | PEOP-002, TEAM-028, API-094 | covered |
| server/handlers/qa/credentials/archive.post.ts | QA-023 | covered |
| server/handlers/qa/credentials/save.post.ts | QA-020 | covered |
| server/handlers/qa/credentials/secret.post.ts | QA-021, QA-043 | covered |
| server/handlers/qa/credentials/status.get.ts | QA-022 | covered |
| server/handlers/qa/evidence/abort.post.ts | QA-026 | covered |
| server/handlers/qa/evidence/begin.post.ts | UPL-QA-001, XC-API-005 | covered |
| server/handlers/qa/evidence/cleanup.post.ts | API-046, B-12, UPL-ALL-009, UPL-QA-005 | covered |
| server/handlers/qa/evidence/finalize.post.ts | QA-024 | covered |
| server/handlers/qa/evidence/sign.post.ts | QA-025 | covered |
| server/handlers/things/complete-attachment.post.ts | FILE-001, API-095, CONTRACT-007, UPL-THING-001 | covered |
| server/handlers/things/reopen.post.ts | ACT-005, ACT-006, API-097, B-11 | covered |
| server/handlers/things/sign-attachments.post.ts | API-096, UPL-THING-012 | covered |
| server/middleware/00-reset-maintenance.ts | API-027 | covered |
| server/middleware/grok-pwa.ts | XC-API-007 | covered |
| server/routes/api/assistant/voice.ts | XC-API-006 | covered |
| server/routes/supabase/[...path].ts | NAV-010, B-31 | covered |

## 3. Mobile GoRoutes (lib/app/router.dart and lib/features/*/routes.dart)

| Item | Catalogue IDs covering it | Status |
|---|---|---|
| / → router.dart redirect to /court | AUTH-032, AUTH-043, AUTH-064, AUTH-072, AUTH-093, AUTH-094 (+109 more) | covered |
| /sign-in → SignInScreen | AUTH-030, AUTH-050, AUTH-075, AUTH-076, AUTH-077, AUTH-094 (+5 more) | covered |
| /sign-in/code → CodeScreen | AUTH-076, AUTH-077, GUARD-008, XC-SCALE-004 | covered |
| /court → CourtScreen | GUARD-007, PUSH-014, COURT-024, COURT-040, COURT-041, COURT-042 (+9 more) | covered |
| /court/search → CourtSearchScreen | COURT-024, COURT-042, XC-SCALE-003 | covered |
| /court/lane/:lane → CourtLaneScreen | XC-SCALE-003 | covered |
| /court/with-others → WithOthersScreen | XC-SCALE-003 | covered |
| /court/nudges → NudgesScreen | COURT-040, NUDGE-023, XC-SCALE-003 | covered |
| /court/nudges/search → NudgesSearchScreen | COURT-040, NUDGE-023, XC-SCALE-003 | covered |
| /lists → ListsScreen | GUARD-002, PUSH-009, PUSH-014, LIST-001, LIST-002, LIST-035 (+18 more) | covered |
| /lists/new → CreateListSheet | XC-SCALE-006, XC-DBL-006 | covered |
| /lists/:listId → ListDetailScreen | GUARD-002, PUSH-014, LIST-035, LIST-041, MEM-023, CHAT-043 (+5 more) | covered |
| /lists/:listId/members → ListMembersScreen | MEM-023, XC-SCALE-005 | covered |
| /lists/:listId/chat → ListChatScreen | CHAT-045, DM-007 | covered |
| /lists/:listId/chat/search → ListChatSearchScreen | XC-SCALE-005 | covered |
| /buckets → BucketsScreen | CTX-006, BUCKET-001, BUCKET-010, BUCKET-032, NOTE-016, NAV-001 (+2 more) | covered |
| /buckets/:id → BucketDetailScreen | CTX-006, BUCKET-032, NOTE-016, XC-SCALE-005 | covered |
| /buckets/:id/notes/:noteId → NoteEditorScreen | NOTE-016, XC-SCALE-005 | covered |
| /team → TeamScreen | ONB-041, PUSH-009, PUSH-014, TOUR-005, CUP-018, CTX-005 (+18 more) | covered |
| /team/new-group → NewGroupSheet | XC-SCALE-006, XC-DBL-006 | covered |
| /team/people → PeopleContactsSheet | CUP-018, XC-SCALE-006 | covered |
| /team/connect → ConnectScreen | ONB-041 | covered |
| /team/c/:id → redirect to chat | DM-007, DM-018, FEED-016, FEED-027, FEED-028, HUB-050 | covered |
| /team/c/:id/files → ListChatScreen(files) | HUB-050 | covered |
| /connect/:handle → ConnectScreen | CONN-001, CONN-012, TEAM-022, TEAM-023, TEAM-035 | covered |
| /you → YouScreen | SET-003, PUSH-014, COURT-055, TEAM-012, FEED-028, XC-SCALE-001 (+4 more) | covered |
| /you/settings → SettingsScreen | SET-003, XC-SCALE-002, XC-SET-001, XC-SET-008 | covered |
| /you/settings/context → ContextScreen | XC-SCALE-002, XC-SET-001 | covered |
| /you/settings/working-time → WorkingTimeScreen | XC-SCALE-002, XC-SET-002 | covered |
| /you/settings/coey → CoeyPresenceScreen | XC-SCALE-002, XC-SET-003 | covered |
| /you/settings/appearance → AppearanceScreen | XC-SCALE-002, XC-SET-004 | covered |
| /you/settings/privacy → PrivacyScreen | XC-SCALE-002, XC-SET-005 | covered |
| /you/settings/integrations → IntegrationsScreen | XC-SCALE-002, XC-SET-006 | covered |
| /you/settings/devices → DevicesScreen | XC-SCALE-002, XC-SET-007 | covered |
| /you/settings/notifications → NotificationSettingsScreen | XC-SCALE-002, XC-SET-008 | covered |
| /you/trophies → TrophyRoomScreen | XC-SCALE-003 | covered |
| /404 → NotFoundScreen | NAV-012, XC-SCALE-003, XC-ERR-006 | covered |
| /thing/:id → ThingScreen | THING-001, THING-012, THING-013, ACTV-005, CHAT-017, RES-014 (+6 more) | covered |
| /thing/:id/comments → ThingThreadScreen | XC-SCALE-005, XC-MOB-001 | covered |
| /thing/:id/activity → ThingThreadScreen | ACTV-005, XC-SCALE-005, XC-MOB-001 | covered |
| /thing/:id/files → ThingThreadScreen | XC-SCALE-005, XC-MOB-001 | covered |
| /thing/:id/history → ThingHistoryScreen | ACTV-005, XC-SCALE-005, XC-MOB-002 | covered |
| /toss → MagicBoxSheet | COURT-010, COURT-056, TOSS-028, ACT-013, LIST-046, BUCKET-035 (+3 more) | covered |
| /toss/how → MagicBoxHowItWorksScreen | TOSS-028, XC-SCALE-003 | covered |
| /coey → CoeyScreen | COURT-056, TOSS-007, COEY-001, STRM-023, THOUGHT-024, THOUGHT-025 (+2 more) | covered |
| /coey/inbox → CoeyInboxScreen | XC-SCALE-003 | covered |
| /coey/thought → CoeyThoughtScreen | XC-SCALE-003 | covered |
| /coey/d/:id → CoeyScreen(discussion) | THOUGHT-024, XC-SCALE-004 | covered |
| /call/:listId/start → StartCallSheet | XC-SCALE-006, XC-MOB-003 | covered |
| /call/:listId → CallScreen | CALL-013, CALL-041, XC-MOB-003 | covered |
| /notifications → NotificationsScreen | COURT-042, FEED-001, FEED-026, FEED-028, XC-SCALE-003, XC-MOB-004 | covered |
| /notifications/permission → NotificationPrimingScreen | XC-SCALE-003, XC-MOB-004 | covered |
| /brief → BriefDigestScreen | FEED-017, FEED-028, XC-SCALE-003 | covered |
| /brief/:index → BriefMomentScreen | XC-SCALE-003 | covered |
| /start → SplashScreen | AUTH-091, AUTH-094, ONB-030, ONB-043, GUARD-007, GUARD-008 (+2 more) | covered |
| /start/hi → HiCoeyScreen | XC-SCALE-004 | covered |
| /start/toss → FirstTossScreen | XC-SCALE-004, XC-TEXT-014 | covered |
| /start/read → CoeyReadScreen | XC-SCALE-004 | covered |
| /start/landed → LandedScreen | XC-SCALE-004, XC-MOB-005 | covered |
| /start/in → YouAreInScreen | ONB-043, XC-SCALE-004 | covered |
| /start/profile → ProfileScreen | AUTH-091, ONB-043, XC-SCALE-004 | covered |
| /start/notify → NotifyScreen | ONB-043, XC-SCALE-004 | covered |
| /start/people → FindPeopleScreen | ONB-043, XC-SCALE-004 | covered |
| /maintenance → MaintenanceScreen | ONB-045, XC-SCALE-003 | covered |
| /gallery → WidgetGalleryScreen | NAV-012, XC-MOB-006 | covered |

## 4. Mobile screen widgets (classes ending in Screen, Sheet or Dialog)

| Item | Catalogue IDs covering it | Status |
|---|---|---|
| AddReferenceSheet  (lib/features/buckets/add_reference_sheet.dart) | XC-SCALE-006 | covered |
| AppearanceScreen  (lib/features/you/settings_pages.dart) | XC-SCALE-002, XC-SET-004 | covered |
| BriefDigestScreen  (lib/features/notifications/screens/brief_digest_screen.dart) | XC-SCALE-003 | covered |
| BriefMomentScreen  (lib/features/notifications/screens/brief_moment_screen.dart) | XC-SCALE-003 | covered |
| BucketDetailScreen  (lib/features/buckets/bucket_detail_screen.dart) | XC-SCALE-005 | covered |
| BucketNameSheet  (lib/features/buckets/bucket_name_sheet.dart) | XC-SCALE-006, XC-DBL-006 | covered |
| BucketSettingsSheet  (lib/features/buckets/bucket_settings_sheet.dart) | XC-SCALE-006 | covered |
| BucketsScreen  (lib/features/buckets/buckets_screen.dart) | BUCKET-001, BUCKET-002, BUCKET-004, BUCKET-005, BUCKET-010, BUCKET-012 (+9 more) | covered |
| CallScreen  (lib/features/calls/screens/call_screen.dart) | XC-MOB-003 | covered |
| ChatAttachSheet  (lib/features/lists/widgets/chat_attach_sheet.dart) | XC-SCALE-006 | covered |
| ChatLocationConfirmSheet  (lib/features/lists/widgets/chat_attach_sheet.dart) | XC-SCALE-006 | covered |
| ChatMessageActionsSheet  (lib/features/lists/widgets/chat_reply_widgets.dart) | XC-SCALE-006 | covered |
| CodeScreen  (lib/features/auth/code_screen.dart) | XC-SCALE-004 | covered |
| CoeyConfirmSheet  (lib/features/coey/widgets/coey_sheets.dart) | ACT-033, XC-SCALE-006 | covered |
| CoeyInboxScreen  (lib/features/coey/coey_inbox_screen.dart) | XC-SCALE-003 | covered |
| CoeyPeopleSheet  (lib/features/coey/widgets/coey_sheets.dart) | XC-SCALE-006 | covered |
| CoeyPresenceScreen  (lib/features/you/settings_pages.dart) | XC-SCALE-002, XC-SET-003 | covered |
| CoeyReadScreen  (lib/features/start/screens/coey_read_screen.dart) | XC-SCALE-004 | covered |
| CoeyScreen  (lib/features/coey/coey_screen.dart) | COEY-001, COEY-013, COEY-022, COEY-037, COEY-043, COEY-092 (+24 more) | covered |
| CoeyThoughtScreen  (lib/features/coey/coey_thought_screen.dart) | XC-SCALE-003 | covered |
| ConnectScreen  (lib/features/team/connect_screen.dart) | TEAM-018, TEAM-023, XC-SCALE-007 | covered |
| ContextScreen  (lib/features/you/settings_pages.dart) | XC-SCALE-002, XC-SET-001 | covered |
| CourtLaneScreen  (lib/features/court/court_lane_screen.dart) | XC-SCALE-003 | covered |
| CourtPersonSheet  (lib/features/court/widgets/court_card_sheets.dart) | XC-SCALE-006 | covered |
| CourtScreen  (lib/features/court/court_screen.dart) | DOOR-001, DOOR-002, DOOR-003, COURT-008, COURT-010, COURT-011 (+21 more) | covered |
| CourtSearchScreen  (lib/features/court/court_search_screen.dart) | XC-SCALE-003 | covered |
| CoverSheet  (lib/features/you/you_sheets.dart) | XC-SCALE-006 | covered |
| CreateListSheet  (lib/features/lists/screens/create_list_sheet.dart) | XC-SCALE-006, XC-DBL-006 | covered |
| DevicesScreen  (lib/features/you/devices_screen.dart) | XC-SCALE-002, XC-SET-007 | covered |
| DoormanSheet  (lib/features/court/widgets/doorman_sheet.dart) | XC-SCALE-006 | covered |
| EditProfileSheet  (lib/features/you/you_sheets.dart) | XC-EDIT-020, XC-SCALE-006 | covered |
| FindPeopleScreen  (lib/features/start/screens/find_people_screen.dart) | XC-SCALE-004 | covered |
| FirstTossScreen  (lib/features/start/screens/first_toss_screen.dart) | XC-SCALE-004, XC-SCALE-007, XC-TEXT-014 | covered |
| HiCoeyScreen  (lib/features/start/screens/hi_coey_screen.dart) | XC-SCALE-004 | covered |
| HowNudgesWorkSheet  (lib/features/court/nudges_screen.dart) | XC-SCALE-006 | covered |
| IntegrationsScreen  (lib/features/you/settings_pages.dart) | XC-SCALE-002, XC-SET-006 | covered |
| InviteSheet  (lib/features/lists/screens/invite_sheet.dart) | XC-SCALE-006, XC-DBL-006 | covered |
| LandedScreen  (lib/features/start/screens/landed_screen.dart) | XC-SCALE-004, XC-MOB-005 | covered |
| ListChatScreen  (lib/features/lists/screens/list_chat_screen.dart) | XC-SCALE-005 | covered |
| ListChatSearchScreen  (lib/features/lists/screens/list_chat_search_screen.dart) | XC-SCALE-005 | covered |
| ListDetailScreen  (lib/features/lists/screens/list_detail_screen.dart) | XC-SCALE-005 | covered |
| ListMembersScreen  (lib/features/lists/screens/list_members_screen.dart) | XC-SCALE-005 | covered |
| ListNoAccessScreen  (lib/features/moments/system/system_states.dart) | XC-MOB-007 | covered |
| ListsScreen  (lib/features/lists/screens/lists_screen.dart) | LIST-001, LIST-006, LIST-007, LIST-009, LIST-010, LIST-011 (+10 more) | covered |
| MagicBoxHowItWorksScreen  (lib/features/toss/how_it_works_screen.dart) | XC-SCALE-003 | covered |
| MagicBoxSheet  (lib/features/toss/magic_box_sheet.dart) | TOSS-001, TOSS-007, TOSS-013, TOSS-014, TOSS-020, TOSS-024 (+9 more) | covered |
| MaintenanceScreen  (lib/features/start/screens/maintenance_screen.dart) | XC-SCALE-003 | covered |
| MomentDecisionSheet  (lib/features/moments/widgets/moment_sheets.dart) | XC-SCALE-006 | covered |
| MomentSheet  (lib/features/moments/widgets/moment_host.dart) | XC-SCALE-006 | covered |
| NewGroupSheet  (lib/features/team/new_group_sheet.dart) | CTX-004, DM-016, HUB-020, XC-SCALE-006, XC-DBL-006 | covered |
| NotFoundScreen  (lib/features/moments/system/system_states.dart) | NAV-012, XC-SCALE-003, XC-ERR-006 | covered |
| NoteEditorScreen  (lib/features/buckets/note_editor_screen.dart) | XC-SCALE-005 | covered |
| NotificationPrimingScreen  (lib/features/notifications/screens/notification_priming_screen.dart) | XC-SCALE-003, XC-MOB-004 | covered |
| NotificationSettingsScreen  (lib/features/notifications/screens/notification_settings_screen.dart) | XC-SCALE-002, XC-SET-008 | covered |
| NotificationsScreen  (lib/features/notifications/screens/notifications_screen.dart) | FEED-001, FEED-005, FEED-013, FEED-014, FEED-015, FEED-016 (+5 more) | covered |
| NotifyScreen  (lib/features/start/screens/notify_screen.dart) | XC-SCALE-004 | covered |
| NudgesScreen  (lib/features/court/nudges_screen.dart) | XC-SCALE-003 | covered |
| NudgesSearchScreen  (lib/features/court/nudges_search_screen.dart) | XC-SCALE-003 | covered |
| OrderFilterSheet  (lib/features/court/widgets/order_filter_sheet.dart) | XC-SCALE-006 | covered |
| PeopleContactsSheet  (lib/features/team/people_contacts_sheet.dart) | TEAM-017, TEAM-018, TEAM-019, TEAM-022, TEAM-024, TEAM-025 (+7 more) | covered |
| PrivacyScreen  (lib/features/you/settings_pages.dart) | XC-SCALE-002, XC-SET-005 | covered |
| ProfileScreen  (lib/features/start/screens/profile_screen.dart) | XC-SCALE-004 | covered |
| QuieterSheet  (lib/features/moments/widgets/moment_sheets.dart) | XC-SCALE-006 | covered |
| RareFindSheet  (lib/features/moments/widgets/moment_sheets.dart) | XC-SCALE-006 | covered |
| ScheduleMeetingSheet  (lib/features/lists/screens/schedule_meeting_sheet.dart) | XC-SCALE-006, XC-DBL-006 | covered |
| SettingsScreen  (lib/features/you/settings_screen.dart) | XC-SCALE-002, XC-SET-008 | covered |
| ShreddedSheet  (lib/features/you/you_sheets.dart) | XC-SCALE-006 | covered |
| SignInScreen  (lib/features/auth/sign_in_screen.dart) | XC-SCALE-004 | covered |
| SnoozeSheet  (lib/features/court/widgets/snooze_sheet.dart) | XC-SCALE-006 | covered |
| SortedThingsSheet  (lib/features/you/you_sheets.dart) | XC-SCALE-006 | covered |
| SpeakForMeSheet  (lib/features/moments/widgets/moment_sheets.dart) | XC-SCALE-006 | covered |
| SplashScreen  (lib/features/start/screens/splash_screen.dart) | XC-SCALE-004 | covered |
| StartCallSheet  (lib/features/calls/screens/start_call_sheet.dart) | XC-SCALE-006, XC-SCALE-007, XC-MOB-003 | covered |
| SwitchContextSheet  (lib/features/court/widgets/switch_context_sheet.dart) | XC-SCALE-006 | covered |
| TabRootScreen  (lib/features/tabs/tab_root_screen.dart) | NAV-015 | covered |
| TeamScreen  (lib/features/team/team_screen.dart) | CTX-004, TEAM-001, TEAM-002, TEAM-004, TEAM-006, TEAM-007 (+15 more) | covered |
| ThingAddToBucketSheet  (lib/features/thing/sheets/thing_sheets.dart) | XC-SCALE-006 | covered |
| ThingDescriptionSheet  (lib/features/thing/sheets/thing_sheets.dart) | XC-SCALE-006 | covered |
| ThingDueSheet  (lib/features/thing/sheets/thing_small_sheets.dart) | XC-SCALE-006 | covered |
| ThingHistoryScreen  (lib/features/thing/thing_history_screen.dart) | XC-SCALE-005, XC-MOB-002 | covered |
| ThingMoreActionsSheet  (lib/features/thing/sheets/thing_sheets.dart) | XC-SCALE-006 | covered |
| ThingReassignSheet  (lib/features/thing/sheets/thing_small_sheets.dart) | XC-SCALE-006 | covered |
| ThingScreen  (lib/features/thing/thing_screen.dart) | LANE-014, CATCH-008, CATCH-017, CATCH-018, SNOOZE-009, UNDO-005 (+12 more) | covered |
| ThingSnoozeSheet  (lib/features/thing/sheets/thing_small_sheets.dart) | XC-SCALE-006 | covered |
| ThingThreadScreen  (lib/features/thing/thing_thread_screen.dart) | XC-SCALE-005, XC-MOB-001 | covered |
| ThingWhereItLivesSheet  (lib/features/thing/sheets/thing_sheets.dart) | XC-SCALE-006 | covered |
| TrophyRoomScreen  (lib/features/moments/widgets/trophy_room_screen.dart) | XC-SCALE-003 | covered |
| WhenSheet  (lib/features/toss/when_sheet.dart) | XC-SCALE-006, XC-SCALE-007 | covered |
| WidgetGalleryScreen  (lib/features/gallery/widget_gallery_screen.dart) | XC-MOB-006 | covered |
| WithOthersScreen  (lib/features/court/with_others_screen.dart) | XC-SCALE-003 | covered |
| WorkingTimeScreen  (lib/features/you/working_time_screen.dart) | XC-SCALE-002, XC-SET-002 | covered |
| YouAreInScreen  (lib/features/start/screens/youre_in_screen.dart) | XC-SCALE-004 | covered |
| YouScreen  (lib/features/you/you_screen.dart) | GUARD-022, PROF-001, PROF-002, PROF-005, PROF-006, PROF-008 (+13 more) | covered |

## 5. SQL functions and RPCs (public, katalist_priv; final migration state)

| Item | Catalogue IDs covering it | Status |
|---|---|---|
| katalist_priv.active_context | SET-010, LIST-021, CTX-001, CTX-002 | covered |
| katalist_priv.actor_is_external | XC-SQL-015 | covered |
| katalist_priv.advance_chain | XC-SQL-006 | covered |
| katalist_priv.are_connected | XC-SQL-014, XC-SQL-015 | covered |
| katalist_priv.assert_forward_status | XC-SQL-016 | covered |
| katalist_priv.block_private_list_link (trigger fn) | XC-SQL-005 | covered |
| katalist_priv.bridge_session_grant | XC-SQL-016 | covered |
| katalist_priv.bump_calendar_on_timezone (trigger fn) | XC-SQL-007 | covered |
| katalist_priv.bump_calendar_revision (trigger fn) | XC-SQL-007 | covered |
| katalist_priv.bump_schedule_revision (trigger fn) | XC-SQL-007 | covered |
| katalist_priv.can_create_thing_in_list | RPC-002 | covered |
| katalist_priv.can_manage_designs | XC-SQL-011 | covered |
| katalist_priv.can_manage_qa | XC-SQL-012 | covered |
| katalist_priv.can_send | ESC-004, BRIEF-006, RPC-074 | covered |
| katalist_priv.can_signal | RLS-110 | covered |
| katalist_priv.can_view_list | CHAT-029, HUB-014, HUB-030, RLS-020 | covered |
| katalist_priv.can_view_thing | SQL-001, RLS-060, RLS-146, UPL-THING-013 | covered |
| katalist_priv.check_list_message_reply (trigger fn) | SEC-009, RLS-105 | covered |
| katalist_priv.claim_external_for_profile | XC-SQL-016 | covered |
| katalist_priv.clear_personal_court_placement (trigger fn) | SEC-009 | covered |
| katalist_priv.code_activity_enabled_for | RLS-120 | covered |
| katalist_priv.code_activity_flag | XC-SQL-013 | covered |
| katalist_priv.code_activity_flags_ok_for | XC-SQL-013 | covered |
| katalist_priv.code_activity_require_delivery_lease | XC-SQL-013 | covered |
| katalist_priv.coey_scheduler_tick | JOB-021, RPC-105, CONTRACT-007 | covered |
| katalist_priv.config_int | XC-SQL-015 | covered |
| katalist_priv.current_actor_id | XC-SQL-016 | covered |
| katalist_priv.design_cover_list | XC-SQL-011 | covered |
| katalist_priv.design_cover_parts | XC-SQL-011 | covered |
| katalist_priv.design_cover_target_active | XC-SQL-011 | covered |
| katalist_priv.design_favorites_guard (trigger fn) | XC-SQL-011 | covered |
| katalist_priv.design_folders_guard (trigger fn) | XC-SQL-011 | covered |
| katalist_priv.design_links_on_thing_list_change (trigger fn) | XC-SQL-011 | covered |
| katalist_priv.design_resources_guard (trigger fn) | XC-SQL-011 | covered |
| katalist_priv.design_thing_links_guard (trigger fn) | XC-SQL-011 | covered |
| katalist_priv.enforce_connected_assignment (trigger fn) | RPC-003 | covered |
| katalist_priv.enforce_connected_conversation (trigger fn) | RLS-028, B-01 | covered |
| katalist_priv.enforce_connected_message (trigger fn) | RLS-107 | covered |
| katalist_priv.fanout_notification_deliveries (trigger fn) | XC-SQL-008 | covered |
| katalist_priv.figma_query_param | XC-SQL-011 | covered |
| katalist_priv.hash_token | XC-SQL-016 | covered |
| katalist_priv.in_call_room | CALL-023, CALL-024, RLS-111 | covered |
| katalist_priv.in_holder_window | ESC-018 | covered |
| katalist_priv.in_quiet_hours | QUIET-002, QUIET-003, RPC-074 | covered |
| katalist_priv.is_blocked_between | XC-SQL-014, XC-SQL-015 | covered |
| katalist_priv.is_bucket_owner | RLS-041 | covered |
| katalist_priv.is_conversation_party | XC-SQL-016 | covered |
| katalist_priv.is_current_assignee | XC-SQL-016 | covered |
| katalist_priv.is_list_member | XC-SQL-016 | covered |
| katalist_priv.is_list_owner | XC-SQL-016 | covered |
| katalist_priv.is_list_participant | XC-SQL-016 | covered |
| katalist_priv.is_shredded | XC-SQL-016 | covered |
| katalist_priv.is_thing_owner | XC-SQL-016 | covered |
| katalist_priv.keep_thing_reference_number (trigger fn) | XC-EDIT-013, XC-SQL-002 | covered |
| katalist_priv.list_context | XC-SQL-015 | covered |
| katalist_priv.list_stale_pending_attachments | SEC-004, UPL-THING-008 | covered |
| katalist_priv.lock_schedule | XC-SQL-006 | covered |
| katalist_priv.log_activity | XC-SQL-016 | covered |
| katalist_priv.log_private | XC-SQL-016 | covered |
| katalist_priv.log_transition | XC-SQL-016 | covered |
| katalist_priv.may_call | CALL-009 | covered |
| katalist_priv.mint_bridge_grant | XC-SQL-016 | covered |
| katalist_priv.move_assignment | XC-SQL-016 | covered |
| katalist_priv.new_connect_handle | XC-SQL-016 | covered |
| katalist_priv.new_token | B-22 | covered |
| katalist_priv.next_occurrence_date | XC-SQL-006 | covered |
| katalist_priv.normalize_design_tags | XC-SQL-011 | covered |
| katalist_priv.notify_actor | FEED-029 | covered |
| katalist_priv.notify_list_participants | XC-SQL-014 | covered |
| katalist_priv.notify_profile | FEED-033 | covered |
| katalist_priv.parse_figma_url | DES-002 | covered |
| katalist_priv.profile_of_actor | XC-SQL-016 | covered |
| katalist_priv.prune_call_signals (trigger fn) | XC-SQL-004 | covered |
| katalist_priv.qa_account_can | XC-SQL-012 | covered |
| katalist_priv.qa_clean_steps | XC-SQL-012 | covered |
| katalist_priv.qa_immutable_guard (trigger fn) | XC-SQL-012 | covered |
| katalist_priv.qa_is_participant | XC-SQL-012 | covered |
| katalist_priv.qa_my_role | XC-SQL-012 | covered |
| katalist_priv.qa_require_manage | XC-SQL-012 | covered |
| katalist_priv.qa_runs_build_guard (trigger fn) | XC-SQL-012 | covered |
| katalist_priv.qa_runs_guard (trigger fn) | XC-SQL-012 | covered |
| katalist_priv.qa_save_case_internal | XC-SQL-012 | covered |
| katalist_priv.qa_thing_links_guard (trigger fn) | XC-SQL-012 | covered |
| katalist_priv.resolve_mention_profiles | CONTRACT-001 | covered |
| katalist_priv.resolve_morning_brief_timezone | XC-TIME-011 | covered |
| katalist_priv.resolve_profile_id | XC-SQL-015 | covered |
| katalist_priv.revoke_bridge_for_assignment | XC-SQL-016 | covered |
| katalist_priv.run_backend_tests | SEC-010, BUILD-017 | covered |
| katalist_priv.schedule_snapshot | XC-SQL-006 | covered |
| katalist_priv.set_list_message_reaction_list (trigger fn) | SEC-009 | covered |
| katalist_priv.spawn_next_occurrence | XC-SQL-006 | covered |
| katalist_priv.spawn_on_sort (trigger fn) | XC-SQL-006 | covered |
| katalist_priv.sync_schedule_from_comment (trigger fn) | XC-SQL-007 | covered |
| katalist_priv.sync_schedule_from_snooze (trigger fn) | XC-SQL-007 | covered |
| katalist_priv.sync_schedule_from_thing (trigger fn) | XC-SQL-007 | covered |
| katalist_priv.test_bridge_cleanup | SEC-010 | covered |
| katalist_priv.test_bridge_fixture | SEC-010 | covered |
| katalist_priv.test_bridge_owner | SEC-010, XC-SQL-019 | covered |
| katalist_priv.test_bridge_state | SEC-010, XC-SQL-019 | covered |
| katalist_priv.test_seed_user | SEC-010 | covered |
| katalist_priv.user_actor_of | XC-SQL-016 | covered |
| katalist_priv.valid_anchor | XC-SQL-016 | covered |
| katalist_priv.valid_description_node | XC-SQL-016 | covered |
| katalist_priv.valid_design_tags | XC-SQL-011 | covered |
| katalist_priv.validate_thing_reference_ids (trigger fn) | XC-SQL-009 | covered |
| katalist_priv.visible_profile_ids | B-01 | covered |
| public.abandon_pending_attachment | FILE-006, RPC-018, CONTRACT-007, UPL-THING-008 | covered |
| public.accept_list_invitation_server | MEM-020, SEC-004, RPC-048 | covered |
| public.accept_team_invitation_server | SEC-004, XC-SQL-014 | covered |
| public.accept_team_request | XC-SQL-014 | covered |
| public.add_connected_list_member | MEM-009, DM-015, RPC-032, B-01 | covered |
| public.add_design_resource | DES-001, DES-002 | covered |
| public.add_list_member | MEM-005, MEM-009, DM-015, RPC-030, RPC-031, B-01 | covered |
| public.add_thing_references | REF-005, RPC-014 | covered |
| public.add_to_bucket | LANE-011, TOSS-019, ACT-010, BUCKET-020, BUCKET-026, ACT-012 (+1 more) | covered |
| public.assign_outside_katalist | SEC-004 | covered |
| public.assign_thing | ASSIGN-010, RPC-022 | covered |
| public.block_contact | TEAM-020, HUB-040, RPC-039 | covered |
| public.bridge_act | SEC-004, RPC-112 | covered |
| public.bridge_comment | SEC-004, RPC-113 | covered |
| public.bridge_get_thing | SEC-004 | covered |
| public.bridge_redeem_token | BRDG-004, SEC-004, RPC-111 | covered |
| public.call_ring_recipients | SEC-004 | covered |
| public.can_receive_call | RPC-083 | covered |
| public.cancel_contact_request | HUB-037, RPC-039 | covered |
| public.cancel_list_meeting | MEET-005, RPC-080 | covered |
| public.cancel_thing | CATCH-011, ACT-001, ACT-003, INBOX-006, RPC-004, B-04 | covered |
| public.catch_and_start | DECK-004, CATCH-001, CATCH-003, CATCH-004, SQL-007, ACT-027 (+2 more) | covered |
| public.catch_thing | CATCH-003, CATCH-005, CATCH-009, ACT-009, ACT-027, ACT-028 (+2 more) | covered |
| public.change_list_role | MEM-011, MEM-013, RPC-031 | covered |
| public.claim_coey_pushes | PRIV-015, ESC-022, SEC-004, RPC-106 | covered |
| public.claim_external_identity | PEOP-006, RPC-052, B-10 | covered |
| public.claim_list_message_push | CHAT-042, HUB-045, SEC-004, RPC-077, API-100 | covered |
| public.claim_morning_brief | BRIEF-012, BRIEF-033, RPC-070 | covered |
| public.claim_notification_deliveries | SEC-004, SEC-005 | covered |
| public.clear_design_cover | XC-SQL-011 | covered |
| public.code_activity_assignee_candidates | CODE-008 | covered |
| public.code_activity_begin_refresh | CODE-004 | covered |
| public.code_activity_change_for_read | CODE-003 | covered |
| public.code_activity_connect | CODE-002 | covered |
| public.code_activity_connection_status | CODE-022 | covered |
| public.code_activity_disconnect | CODE-002 | covered |
| public.code_activity_feed | CODE-003 | covered |
| public.code_activity_is_enabled | XC-SQL-013 | covered |
| public.code_activity_list_selection_proofs | XC-SQL-013 | covered |
| public.code_activity_server_apply_installation_event | SEC-004, CODE-007, XC-SQL-013 | covered |
| public.code_activity_server_apply_items | SEC-004, XC-SQL-013 | covered |
| public.code_activity_server_begin_reconcile | SEC-004, XC-SQL-013 | covered |
| public.code_activity_server_block_installation | SEC-004, XC-SQL-013 | covered |
| public.code_activity_server_claim_deliveries | SEC-004, XC-SQL-013 | covered |
| public.code_activity_server_connection_for_provider | SEC-004, XC-SQL-013 | covered |
| public.code_activity_server_connections_for_event | SEC-004, XC-SQL-013 | covered |
| public.code_activity_server_consume_auth_state | SEC-004, XC-SQL-013 | covered |
| public.code_activity_server_finish_delivery | SEC-004, XC-SQL-013 | covered |
| public.code_activity_server_finish_refresh | SEC-004, XC-SQL-013 | covered |
| public.code_activity_server_get_proof | SEC-004, XC-SQL-013 | covered |
| public.code_activity_server_mark_proof_verified | SEC-004, XC-SQL-013 | covered |
| public.code_activity_server_prune_deliveries | SEC-004, XC-SQL-013 | covered |
| public.code_activity_server_queue_health | SEC-004, XC-SQL-013 | covered |
| public.code_activity_server_record_delivery | SEC-004, XC-SQL-013 | covered |
| public.code_activity_server_record_removal | SEC-004, XC-SQL-013 | covered |
| public.code_activity_server_record_workspace_source | SEC-004, XC-SQL-013 | covered |
| public.code_activity_server_set_check_state | SEC-004, XC-SQL-013 | covered |
| public.code_activity_server_take_budget | SEC-004, CODE-006, XC-SQL-013 | covered |
| public.code_activity_server_write_selection_proofs | SEC-004, XC-SQL-013 | covered |
| public.code_activity_start_authorization | CODE-001 | covered |
| public.coey_apply_followups | PRIV-015, ESC-013, QUIET-007, JOB-018, SEC-004, SEC-005 (+1 more) | covered |
| public.coey_create_things | TOSS-001, THOUGHT-008, RPC-100, CONTRACT-007 | covered |
| public.coey_flag_blocker | ACT-015, RPC-101, CONTRACT-007 | covered |
| public.coey_promise | ACT-015, ACT-028, RPC-101, CONTRACT-007 | covered |
| public.coey_resolve_holder | INBOX-002, RPC-101, CONTRACT-007 | covered |
| public.coey_save_conversation | RPC-104, CONTRACT-007 | covered |
| public.coey_serve_back | ACT-015, RPC-101, CONTRACT-007 | covered |
| public.coey_set_pace | LANE-014, ACT-030, RPC-101, CONTRACT-007 | covered |
| public.coey_unblock | ACT-015, INBOX-005, RPC-101, CONTRACT-007 | covered |
| public.coey_wrong_person | ACT-015, RPC-101, CONTRACT-007 | covered |
| public.complete_thing_attachment | FILE-004, RPC-017 | covered |
| public.confirm_code_activity_workspace_thing | CODE-005, XC-API-002 | covered |
| public.consume_magic_box_ai_budget | SEC-004 | covered |
| public.consume_uat_auth_rate_limit | SEC-004 | covered |
| public.create_bucket | BUCKET-005, BUCKET-007, RPC-060, XC-TEXT-002 | covered |
| public.create_design_folder | DES-001, XC-SQL-011 | covered |
| public.create_external_actor | RPC-053, B-10 | covered |
| public.create_group | CTX-004, DM-016, HUB-020, HUB-021, RPC-046 | covered |
| public.create_invitation | TEAM-024, HUB-034, RPC-047 | covered |
| public.create_list | LIST-020, LIST-021, CTX-004, RLS-023, RPC-033, UPL-LCOV-009 (+3 more) | covered |
| public.create_list_invitation_server | MEM-020, SEC-004 | covered |
| public.create_list_meeting | MEET-001, RPC-080 | covered |
| public.create_list_v2 | XC-TEXT-003, XC-SQL-018 | covered |
| public.create_team_invitation_server | SEC-004, XC-SQL-014 | covered |
| public.create_thing | AUTH-098, TOSS-032, RPC-001, RPC-002, RPC-003, XC-TEXT-001 (+2 more) | covered |
| public.delete_bucket | BUCKET-010, BUCKET-026, RPC-060 | covered |
| public.delete_design_folder | XC-SQL-011 | covered |
| public.disconnect_contact | RPC-039 | covered |
| public.dismiss_breakthrough | DOOR-006, RPC-021 | covered |
| public.dismiss_morning_brief | BRIEF-015, BRIEF-032, RPC-071 | covered |
| public.doorman_mark_presented | DOOR-001, DOOR-006, RPC-021 | covered |
| public.enforce_actor_immutability (trigger fn) | XC-SQL-001 | covered |
| public.enforce_assignment_immutability (trigger fn) | XC-SQL-001 | covered |
| public.enforce_bucket_immutability (trigger fn) | XC-SQL-001 | covered |
| public.enforce_device_limit | AUTH-101, AUTH-102, GUARD-034, GUARD-035, RPC-051 | covered |
| public.enforce_list_immutability (trigger fn) | XC-EDIT-018, XC-SQL-001 | covered |
| public.enforce_list_message_immutability (trigger fn) | XC-SQL-001 | covered |
| public.enforce_notification_immutability (trigger fn) | XC-SQL-001 | covered |
| public.enforce_thing_comment_immutability (trigger fn) | XC-EDIT-007, XC-SQL-001 | covered |
| public.enforce_thing_immutability (trigger fn) | XC-SQL-001 | covered |
| public.find_person_for_connect | CONN-002, CONN-008, TEAM-017, HUB-041, RPC-040, RPC-041 (+2 more) | covered |
| public.finish_coey_push | PRIV-015, ESC-023, JOB-019, SEC-004, RPC-106 | covered |
| public.finish_notification_delivery | SEC-004 | covered |
| public.forbid_history_mutation (trigger fn) | XC-EDIT-014, XC-SQL-002 | covered |
| public.forbid_owner_membership (trigger fn) | XC-SQL-003 | covered |
| public.get_bucket_progress | BUCKET-028, RPC-063, A11Y-022 | covered |
| public.get_calendars | SET-020, RPC-102 | covered |
| public.get_hub_conversation_page | DM-004, DM-005, HUB-005, RPC-081 | covered |
| public.get_hub_unread_counts | HUB-007, RPC-081 | covered |
| public.get_list_overview_counts | LIST-055, RPC-036, A11Y-022 | covered |
| public.get_my_upcoming_meetings | MEET-009, RPC-080 | covered |
| public.get_or_create_dm | COURT-055, TOSS-027, CTX-004, TEAM-006, DM-001, DM-003 (+3 more) | covered |
| public.get_thing_designs | XC-SQL-011 | covered |
| public.get_thing_list_label | XC-SQL-017 | covered |
| public.get_thing_overview_stats | RPC-019, A11Y-022 | covered |
| public.get_thing_references | REF-007, RPC-015 | covered |
| public.get_trophy_activity_stats | RPC-020 | covered |
| public.handle_new_user (trigger fn) | AUTH-023, AUTH-024, RLS-012 | covered |
| public.issue_bridge_grant | RPC-110 | covered |
| public.link_design_thing | DES-001 | covered |
| public.list_assignable_people | ASSIGN-003, ASSIGN-006, MEM-010, ACT-011, CONTRACT-004, B-34 | covered |
| public.list_bridge_grants | RPC-110 | covered |
| public.list_catchup_moments | CUP-001, CUP-002, BRIEF-023, RPC-068 | covered |
| public.list_list_roster | MEM-021, RPC-035 | covered |
| public.list_my_blocks | SET-051, CONTRACT-010 | covered |
| public.list_my_sessions | DEV-001, DEV-005, DEV-007, RPC-050, XC-ACCT-004, XC-SET-007 | covered |
| public.list_nudgeable_things | ACT-013, PRIV-010, PRIV-015, NUDGE-011, RPC-073 | covered |
| public.list_pending_list_invitations | MEM-020 | covered |
| public.list_stale_pending_attachments | SEC-004, UPL-THING-008 | covered |
| public.list_team_directory | TEAM-029, RPC-044, B-09 | covered |
| public.list_team_invitations | XC-SQL-014 | covered |
| public.list_team_requests | XC-SQL-014 | covered |
| public.list_thing_attachments | XC-SQL-017 | covered |
| public.list_visible_identities | PEOP-002, MEM-010, TEAM-028, INBOX-008, SEC-012, RPC-042 (+2 more) | covered |
| public.list_visible_profile_identities | RPC-043, B-09 | covered |
| public.log_thing_comment_activity (trigger fn) | XC-SQL-008 | covered |
| public.mark_all_notifications_read | FEED-005, RPC-076 | covered |
| public.mark_list_read | CHAT-037, CHAT-038, HUB-012, HUB-014, RPC-037, CONTRACT-010 | covered |
| public.mark_notification_read | FEED-006, RPC-076 | covered |
| public.my_connect_handle | CONN-010, RPC-049 | covered |
| public.my_list_read_state | LIST-015, HUB-011 | covered |
| public.notification_delivery_status | XC-SQL-017 | covered |
| public.notify_on_list_message (trigger fn) | XC-INJ-009, XC-SQL-008 | covered |
| public.notify_on_thing_activity (trigger fn) | NUDGE-010, FEED-030 | covered |
| public.notify_on_thing_comment (trigger fn) | RPC-078 | covered |
| public.notify_on_thing_comment_mentions (trigger fn) | XC-SQL-008 | covered |
| public.nudge_thing | ACT-009, ACT-020, PRIV-015, NUDGE-001, NUDGE-002, NUDGE-003 (+9 more) | covered |
| public.phone_login_attempt | AUTH-010, AUTH-013, AUTH-014, SEC-004 | covered |
| public.pin_list_message | CHAT-023, RLS-103, RPC-079, CONTRACT-007, B-07 | covered |
| public.promote_thing_person_to_list | MEM-025, RPC-054 | covered |
| public.qa_abort_evidence | XC-SQL-012 | covered |
| public.qa_account_access | QA-002, QA-021 | covered |
| public.qa_archive_account | QA-010 | covered |
| public.qa_archive_case | QA-010 | covered |
| public.qa_begin_evidence | QA-007 | covered |
| public.qa_bulk_update_cases | QA-008 | covered |
| public.qa_complete_run | QA-006 | covered |
| public.qa_create_retest_run | QA-004 | covered |
| public.qa_create_run | QA-004 | covered |
| public.qa_delete_view | QA-010 | covered |
| public.qa_finalize_evidence | SEC-004 | covered |
| public.qa_import_cases | QA-008 | covered |
| public.qa_link_thing | QA-009 | covered |
| public.qa_list_account_access | XC-SQL-012 | covered |
| public.qa_record_attempt | QA-005 | covered |
| public.qa_register_build | QA-003 | covered |
| public.qa_run_totals | XC-SQL-012 | covered |
| public.qa_save_account | QA-001 | covered |
| public.qa_save_case | XC-SQL-012 | covered |
| public.qa_save_view | XC-SQL-012 | covered |
| public.qa_stale_pending_evidence | SEC-004 | covered |
| public.qa_unlink_thing | QA-010 | covered |
| public.qa_upsert_application | XC-SQL-012 | covered |
| public.qa_upsert_environment | XC-SQL-012 | covered |
| public.qa_upsert_resource | XC-SQL-012 | covered |
| public.reassign_thing | ASSIGN-001, ASSIGN-004, RPC-010, RPC-022 | covered |
| public.record_check_dismissal | TOSS-012, RPC-103, XC-SQL-020 | covered |
| public.register_push_subscription | SEC-004 | covered |
| public.remove_from_bucket | ACT-010, BUCKET-022, RPC-062 | covered |
| public.remove_list_member | LIST-034, MEM-014, RPC-031 | covered |
| public.remove_team_connection | XC-SQL-014 | covered |
| public.rename_bucket | BUCKET-009, BUCKET-026, RPC-060, CONTRACT-007 | covered |
| public.rename_design_folder | XC-SQL-011 | covered |
| public.reopen_thing | ACT-006, INBOX-006, RPC-004, RPC-011, B-04, B-11 | covered |
| public.replace_list_invitation_server | MEM-020, SEC-004 | covered |
| public.request_team_connection | XC-SQL-014 | covered |
| public.reserve_thing_attachment | FILE-001, RPC-016, CONTRACT-007, UPL-THING-001, UPL-THING-003 | covered |
| public.resolve_actor_identities | ACTV-005, RPC-043, B-09 | covered |
| public.resolve_list_names | RPC-035 | covered |
| public.resolve_profile_identities | RPC-043, B-09 | covered |
| public.respond_contact_request | CONN-004, TEAM-018, HUB-037, HUB-039, RPC-039 | covered |
| public.restore_for_me | PROF-016, UNDO-006, ACT-008, RPC-064 | covered |
| public.revoke_bridge_grant | RPC-110 | covered |
| public.revoke_invitation | TEAM-024, HUB-042, RPC-047 | covered |
| public.revoke_list_invitation | MEM-020 | covered |
| public.revoke_my_session | DEV-002, DEV-003, DEV-008, RPC-050, XC-SET-007 | covered |
| public.revoke_push_subscription | SEC-004 | covered |
| public.ring_call | CALL-009, CALL-011, RPC-082 | covered |
| public.rls_auto_enable | XC-SQL-019 | covered |
| public.rotate_connect_handle | CONN-010, RPC-049 | covered |
| public.run_backend_tests | SEC-010, BUILD-017 | covered |
| public.run_daily_maintenance | PRIV-015, BRIEF-001, BRIEF-006, JOB-007, JOB-008, SEC-004 (+1 more) | covered |
| public.run_nudge_escalation | PRIV-015, ESC-006, JOB-009, SEC-004, RPC-074 | covered |
| public.send_contact_request | CONN-003, TOSS-012, TEAM-018, HUB-038, RPC-038 | covered |
| public.set_bucket_pinned | BUCKET-012, RPC-060 | covered |
| public.set_design_cover | DES-003, UPL-DCOV-001 | covered |
| public.set_design_favorite | DES-005 | covered |
| public.set_design_resource_archived | DES-001 | covered |
| public.set_due | DUE-001, DUE-005, DUE-011, COEY-078, ACT-005, RPC-004 (+1 more) | covered |
| public.set_list_cover | LIST-025, LIST-026, LIST-030, STOR-003, RPC-034, UPL-LCOV-001 (+4 more) | covered |
| public.set_list_description | LIST-028, LIST-030, RPC-034, CONTRACT-007 | covered |
| public.set_my_calendar | SET-020, RLS-011, RPC-102 | covered |
| public.set_my_court_lane | LANE-001, LANE-005, LANE-007, LANE-008, LANE-009, ACT-029 (+2 more) | covered |
| public.set_owner_importance | LANE-014, LANE-015, RPC-004, CONTRACT-007, B-04 | covered |
| public.set_personal_pace | LANE-014, LANE-015, RPC-004, RPC-009, B-04 | covered |
| public.set_thing_description | DESC-001, THOUGHT-009, RPC-012 | covered |
| public.set_updated_at (trigger fn) | XC-EDIT-015, XC-SQL-010 | covered |
| public.set_work_status | CATCH-003, CATCH-004, CATCH-009, CATCH-011, ACT-027, RPC-004 (+3 more) | covered |
| public.shred_for_me | ACT-008, RPC-064, CONTRACT-007 | covered |
| public.snooze_breakthrough | DOOR-003, DOOR-006, COURT-046, SNOOZE-016, RPC-067 | covered |
| public.snooze_thing | SNOOZE-001, SNOOZE-003, SNOOZE-011, SNOOZE-017, ACT-010, RPC-065 | covered |
| public.sort_thing | DECK-002, CATCH-008, CATCH-010, CATCH-011, COEY-078, ACT-009 (+3 more) | covered |
| public.surface_catchup_moment | CUP-002, CUP-003, CUP-008, BRIEF-026, BRIEF-028, BRIEF-035 (+1 more) | covered |
| public.test_bridge_cleanup | SEC-010 | covered |
| public.test_bridge_fixture | SEC-010 | covered |
| public.test_bridge_owner | SEC-010, XC-SQL-019 | covered |
| public.test_bridge_state | SEC-010, XC-SQL-019 | covered |
| public.unblock_contact | SET-051, RPC-039 | covered |
| public.unlink_design_thing | DES-001 | covered |
| public.unread_notification_count | FEED-003, FEED-004, RPC-076, CONTRACT-007 | covered |
| public.unsnooze_thing | SNOOZE-005, SNOOZE-008, UNDO-004, RPC-066 | covered |
| public.update_design_resource | DES-001 | covered |
| public.update_list_metadata | LIST-031, XC-EDIT-018 | covered |
| public.validate_list_message_mentions (trigger fn) | RLS-104 | covered |
| public.validate_thing_transition (trigger fn) | CATCH-012, RLS-062, B-11, XC-SQL-011 | covered |

## 6. Tables and views (public, katalist_priv; final migration state)

| Item | Catalogue IDs covering it | Status |
|---|---|---|
| katalist_priv.coey_followup_log | SEC-008, CONTRACT-007 | covered |
| katalist_priv.coey_submissions | SEC-008, CONTRACT-007 | covered |
| katalist_priv.connection_blocks | SEC-008 | covered |
| katalist_priv.list_invitations | SEC-007 | covered |
| katalist_priv.magic_box_ai_rate_limits | SEC-008 | covered |
| katalist_priv.notification_deliveries | RLS-086 | covered |
| katalist_priv.phone_login_attempts | SEC-008 | covered |
| katalist_priv.push_subscriptions | RLS-086 | covered |
| katalist_priv.team_connections | HUB-039, SEC-007 | covered |
| katalist_priv.team_invitations | SEC-007 | covered |
| katalist_priv.team_requests | SEC-007 | covered |
| katalist_priv.uat_auth_rate_limits | SEC-008 | covered |
| public.actors | AUTH-023, ASSIGN-006, FEED-029, RLS-007, XC-ACCT-001 | covered |
| public.app_config | NUDGE-006, NUDGE-024, JOB-021, RLS-010, RPC-072 | covered |
| public.bridge_grants | RLS-128 | covered |
| public.bridge_sessions | RLS-128 | covered |
| public.bucket_items | BUCKET-004, BUCKET-026, BUCKET-031, SEC-013, RLS-041 | covered |
| public.bucket_note_attachments | RT-011, B-15, UPL-NOTE-001 | covered |
| public.bucket_note_links | RT-011, RLS-044, CONTRACT-005, B-16 | covered |
| public.bucket_notes | BUCKET-026, NOTE-002, NOTE-014, RT-009, SEC-013, RLS-042 (+1 more) | covered |
| public.buckets | LIST-001, LIST-018, LIST-036, CTX-006, MEM-016, CHAT-001 (+39 more) | covered |
| public.call_rings | CALL-012, RT-009, HUB-040, SEC-013, RLS-109 | covered |
| public.call_signals | CALL-022, RT-009, SEC-013, RLS-110 | covered |
| public.catchup_receipts | RLS-081 | covered |
| public.code_activity_auth_states | XC-SQL-013 | covered |
| public.code_activity_budget | XC-SQL-013 | covered |
| public.code_activity_changes | XC-SQL-013 | covered |
| public.code_activity_confirmations | XC-SQL-013 | covered |
| public.code_activity_connections | RLS-120 | covered |
| public.code_activity_deliveries | XC-SQL-013 | covered |
| public.code_activity_list_allowlist | XC-SQL-013 | covered |
| public.code_activity_selection_proofs | XC-SQL-013 | covered |
| public.code_activity_settings | RLS-121 | covered |
| public.code_activity_workspace_sources | XC-SQL-013 | covered |
| public.coey_check_dismissals | CONTRACT-007, XC-SQL-020 | covered |
| public.coey_conversations | PRIV-012, RLS-072, CONTRACT-007 | covered |
| public.contact_requests | TEAM-027, RT-011, HUB-047, RLS-026 | covered |
| public.contacts | ONB-041, MEM-004, MEM-010, TEAM-017, TEAM-022, TEAM-025 (+3 more) | covered |
| public.design_favorites | XC-SQL-011 | covered |
| public.design_folders | XC-SQL-011 | covered |
| public.design_resources | XC-SQL-011 | covered |
| public.design_thing_links | XC-SQL-011 | covered |
| public.device_tokens | ONB-039, GUARD-020, DEV-009, PUSH-002, PUSH-003, PUSH-006 (+5 more) | covered |
| public.doorman_state | DOOR-001, DOOR-005, RLS-048 | covered |
| public.external_identities | RLS-008, B-10 | covered |
| public.hub_files | DM-012, RT-011, HUB-025, HUB-030, HUB-047, RLS-100 (+5 more) | covered |
| public.invitations | TEAM-024, TEAM-027, RT-011, RLS-027, XC-SQL-014 | covered |
| public.list_meetings | MEET-008, SEC-013, RLS-100 | covered |
| public.list_members | LIST-040, LIST-053, LIST-057, MEM-006, RT-004, RT-010 (+6 more) | covered |
| public.list_message_reactions | CHAT-036, RT-001, RT-009, RT-010, SEC-013, RLS-100 | covered |
| public.list_messages | CHAT-005, CHAT-031, CHAT-035, CHAT-039, DM-019, RT-002 (+9 more) | covered |
| public.list_read_state | CHAT-038, RLS-025 | covered |
| public.lists | ONB-041, GUARD-002, DEV-001, PROF-016, PROF-017, SET-041 (+131 more) | covered |
| public.message_push_claims | RLS-086 | covered |
| public.morning_brief_presentations | RLS-081 | covered |
| public.notification_log | ESC-025, BRIEF-001, RLS-081 | covered |
| public.notification_prefs | NOTIF-010, NOTIF-013, NOTIF-016, CUP-017, NUDGE-021, QUIET-004 (+2 more) | covered |
| public.notifications | GUARD-024, NOTIF-001, NOTIF-002, NOTIF-003, NOTIF-004, NOTIF-005 (+60 more) | covered |
| public.nudges | NOTIF-015, COURT-040, ACT-009, CUP-001, PRIV-014, VOICE-025 (+60 more) | covered |
| public.private_activity | RLS-047, XC-EDIT-014 | covered |
| public.profile_calendars | RLS-011 | covered |
| public.profile_object_state | ACT-008, LIST-035, SEC-013, RLS-048 | covered |
| public.profiles | AUTH-021, AUTH-022, AUTH-023, ONB-005, ONB-008, ONB-012 (+27 more) | covered |
| public.public_identities (view) | PROF-020, PEOP-001, TEAM-029, SEC-011, SEC-012 | covered |
| public.qa_account_grants | XC-SQL-012 | covered |
| public.qa_account_secrets | RLS-123 | covered |
| public.qa_accounts | XC-SQL-012 | covered |
| public.qa_applications | XC-SQL-012 | covered |
| public.qa_attempt_evidence | RLS-124 | covered |
| public.qa_attempts | XC-SQL-012 | covered |
| public.qa_audit_events | RLS-125 | covered |
| public.qa_builds | XC-SQL-012 | covered |
| public.qa_case_current (view) | XC-SQL-012 | covered |
| public.qa_case_versions | XC-SQL-012 | covered |
| public.qa_cases | XC-SQL-012 | covered |
| public.qa_environments | XC-SQL-012 | covered |
| public.qa_history (view) | XC-SQL-012 | covered |
| public.qa_list_counters | RLS-123 | covered |
| public.qa_resources | XC-SQL-012 | covered |
| public.qa_run_case_status (view) | XC-SQL-012 | covered |
| public.qa_run_cases | XC-SQL-012 | covered |
| public.qa_runs | XC-SQL-012 | covered |
| public.qa_saved_views | XC-SQL-012 | covered |
| public.qa_thing_links | XC-SQL-012 | covered |
| public.thing_activity | ACTV-004, ACTV-006, SEC-013, RLS-065, XC-EDIT-014 | covered |
| public.thing_assignments | SEC-013, RLS-064 | covered |
| public.thing_attachments | SEC-013, RLS-069 | covered |
| public.thing_comments | CMT-015, ACT-031, SEC-013, RLS-066, CONTRACT-001, B-08 (+3 more) | covered |
| public.thing_court_placement | BUCKET-031, RT-009, SEC-013, RLS-070 | covered |
| public.thing_list_label (view) | XC-SQL-020 | covered |
| public.thing_nudge_state | ESC-025, RLS-080 | covered |
| public.thing_references | RLS-073 | covered |
| public.thing_schedules | JOB-016, RLS-071 | covered |
| public.thing_snooze | SNOOZE-001, SNOOZE-004, SNOOZE-014, PRIV-013, RLS-081 | covered |
| public.thing_transitions | XC-SQL-020 | covered |
| public.things | PROF-017, SNOOZE-003, THING-010, DESC-008, ACT-005, ACT-006 (+43 more) | covered |

## 7. Triggers (final migration state)

| Item | Catalogue IDs covering it | Status |
|---|---|---|
| on_auth_user_created on auth.users → handle_new_user | AUTH-023, AUTH-024, RLS-012 | covered |
| notification_deliveries_set_updated_at on katalist_priv.notification_deliveries → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| push_subscriptions_set_updated_at on katalist_priv.push_subscriptions → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_actors_immutable on public.actors → enforce_actor_immutability | XC-SQL-001 | covered |
| trg_actors_updated_at on public.actors → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_app_config_updated_at on public.app_config → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_buckets_immutable on public.buckets → enforce_bucket_immutability | XC-SQL-001 | covered |
| trg_buckets_updated_at on public.buckets → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_call_signals_prune on public.call_signals → prune_call_signals | XC-SQL-004 | covered |
| trg_contacts_updated_at on public.contacts → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_design_favorites_guard on public.design_favorites → design_favorites_guard | XC-SQL-011 | covered |
| trg_design_folders_guard on public.design_folders → design_folders_guard | XC-SQL-011 | covered |
| trg_design_folders_updated_at on public.design_folders → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_design_resources_guard on public.design_resources → design_resources_guard | XC-SQL-011 | covered |
| trg_design_resources_updated_at on public.design_resources → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_design_thing_links_guard on public.design_thing_links → design_thing_links_guard | XC-SQL-011 | covered |
| trg_device_tokens_updated_at on public.device_tokens → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_doorman_state_updated_at on public.doorman_state → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_external_identities_updated_at on public.external_identities → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_hub_files_updated_at on public.hub_files → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_list_meetings_updated_at on public.list_meetings → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_conversation_members_require_connection on public.list_members → enforce_connected_conversation | RLS-028, B-01 | covered |
| trg_list_members_no_owner on public.list_members → forbid_owner_membership | RLS-029, XC-SQL-003 | covered |
| trg_list_members_updated_at on public.list_members → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_list_message_reactions_list on public.list_message_reactions → set_list_message_reaction_list | SEC-009 | covered |
| list_messages_notify on public.list_messages → notify_on_list_message | XC-INJ-009, XC-SQL-008 | covered |
| trg_list_message_mentions_member on public.list_messages → validate_list_message_mentions | RLS-104 | covered |
| trg_list_messages_immutable on public.list_messages → enforce_list_message_immutability | XC-SQL-001 | covered |
| trg_list_messages_reply_same_list on public.list_messages → check_list_message_reply | SEC-009, RLS-105 | covered |
| trg_list_messages_thing_references on public.list_messages → validate_thing_reference_ids | XC-SQL-009 | covered |
| trg_list_messages_updated_at on public.list_messages → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_messages_require_connection on public.list_messages → enforce_connected_message | RLS-107 | covered |
| trg_lists_immutable on public.lists → enforce_list_immutability | RLS-022, XC-EDIT-018, XC-SQL-001 | covered |
| trg_lists_updated_at on public.lists → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| notifications_fanout_push on public.notifications → fanout_notification_deliveries | XC-SQL-008 | covered |
| notifications_immutable on public.notifications → enforce_notification_immutability | RLS-083, XC-SQL-001 | covered |
| notifications_set_updated_at on public.notifications → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_nudges_append_only on public.nudges → forbid_history_mutation | XC-EDIT-014, XC-SQL-002 | covered |
| trg_private_activity_append_only on public.private_activity → forbid_history_mutation | XC-EDIT-014, XC-SQL-002 | covered |
| trg_calendars_bump_revision on public.profile_calendars → bump_calendar_revision | XC-SQL-007 | covered |
| trg_profile_object_state_updated_at on public.profile_object_state → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_profiles_timezone_calendar on public.profiles → bump_calendar_on_timezone | XC-TIME-014, XC-SQL-007 | covered |
| trg_profiles_updated_at on public.profiles → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_qa_accounts_updated on public.qa_accounts → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_qa_applications_updated on public.qa_applications → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_qa_attempts_immutable on public.qa_attempts → qa_immutable_guard | XC-SQL-012 | covered |
| trg_qa_builds_immutable on public.qa_builds → qa_immutable_guard | XC-SQL-012 | covered |
| trg_qa_case_versions_immutable on public.qa_case_versions → qa_immutable_guard | XC-SQL-012 | covered |
| trg_qa_cases_updated on public.qa_cases → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_qa_environments_updated on public.qa_environments → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_qa_resources_updated on public.qa_resources → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_qa_runs_build_guard on public.qa_runs → qa_runs_build_guard | XC-SQL-012 | covered |
| trg_qa_runs_guard on public.qa_runs → qa_runs_guard | XC-SQL-012 | covered |
| trg_qa_saved_views_updated on public.qa_saved_views → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_qa_thing_links_guard on public.qa_thing_links → qa_thing_links_guard | XC-SQL-012 | covered |
| thing_activity_notify on public.thing_activity → notify_on_thing_activity | NUDGE-010, FEED-030 | covered |
| trg_thing_activity_append_only on public.thing_activity → forbid_history_mutation | XC-EDIT-014, XC-SQL-002 | covered |
| trg_assignments_require_connection on public.thing_assignments → enforce_connected_assignment | RPC-003 | covered |
| trg_thing_assignments_immutable on public.thing_assignments → enforce_assignment_immutability | XC-SQL-001 | covered |
| thing_comments_notify on public.thing_comments → notify_on_thing_comment | RPC-078 | covered |
| trg_comments_sync_schedule on public.thing_comments → sync_schedule_from_comment | XC-SQL-007 | covered |
| trg_thing_comments_immutable on public.thing_comments → enforce_thing_comment_immutability | XC-EDIT-007, XC-SQL-001 | covered |
| trg_thing_comments_log_activity on public.thing_comments → log_thing_comment_activity | XC-SQL-008 | covered |
| trg_thing_comments_mentions on public.thing_comments → notify_on_thing_comment_mentions | XC-SQL-008 | covered |
| trg_thing_comments_thing_references on public.thing_comments → validate_thing_reference_ids | XC-SQL-009 | covered |
| trg_thing_comments_updated_at on public.thing_comments → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_thing_nudge_state_updated_at on public.thing_nudge_state → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_schedules_bump_revision on public.thing_schedules → bump_schedule_revision | XC-SQL-007 | covered |
| trg_snooze_sync_schedule on public.thing_snooze → sync_schedule_from_snooze | XC-SQL-007 | covered |
| trg_thing_snooze_updated_at on public.thing_snooze → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| clear_personal_court_placement on public.things → clear_personal_court_placement | SEC-009 | covered |
| keep_thing_reference_number on public.things → keep_thing_reference_number | XC-EDIT-013, XC-SQL-002 | covered |
| trg_things_block_private_list on public.things → block_private_list_link | XC-SQL-005 | covered |
| trg_things_design_links_list_change on public.things → design_links_on_thing_list_change | XC-SQL-011 | covered |
| trg_things_immutable on public.things → enforce_thing_immutability | RLS-063, XC-SQL-001 | covered |
| trg_things_spawn_occurrence on public.things → spawn_on_sort | XC-SQL-006 | covered |
| trg_things_sync_schedule on public.things → sync_schedule_from_thing | XC-SQL-007 | covered |
| trg_things_updated_at on public.things → set_updated_at | XC-EDIT-015, XC-SQL-010 | covered |
| trg_things_validate_transition on public.things → validate_thing_transition | CATCH-012, RLS-062, B-11, XC-SQL-011 | covered |

## 8. Storage buckets and storage policies (final migration state)

| Item | Catalogue IDs covering it | Status |
|---|---|---|
| storage.objects: "avatars own delete" (DELETE) | XC-STO-001 | covered |
| storage.objects: "avatars own update" (UPDATE) | XC-STO-001 | covered |
| storage.objects: "avatars own write" (INSERT) | PROF-009, RLS-141, UPL-ALL-001, UPL-ALL-002, UPL-ALL-003, UPL-ALL-004 (+1 more) | covered |
| storage.objects: "avatars public read" (SELECT) | RLS-141, UPL-ALL-002 | covered |
| storage.objects: "bucket note files owner delete" (DELETE) | NOTE-013, STOR-007 | covered |
| storage.objects: "bucket note files owner insert" (INSERT) | STOR-007, UPL-ALL-001, UPL-ALL-003, UPL-ALL-009 | covered |
| storage.objects: "bucket note files owner read" (SELECT) | NOTE-013, STOR-007, RLS-147 | covered |
| storage.objects: "design covers deletable by list managers" (DELETE) | XC-STO-002 | covered |
| storage.objects: "design covers insertable by list managers" (INSERT) | RLS-148, UPL-ALL-001, UPL-ALL-004 | covered |
| storage.objects: "design covers readable by list viewers" (SELECT) | RLS-148 | covered |
| storage.objects: "hub files deletable by owner" (DELETE) | RLS-150 | covered |
| storage.objects: "hub files insertable by owner" (INSERT) | STOR-006, HUB-031, RLS-150, B-03, UPL-ALL-001, UPL-ALL-003 (+1 more) | covered |
| storage.objects: "hub files readable by authenticated" (SELECT) | STOR-006, HUB-031, RLS-143, B-03 | covered |
| storage.objects: "hub files updatable by owner" (UPDATE) | XC-STO-001 | covered |
| storage.objects: "list chat deletable by uploader" (DELETE) | MEM-016, CHAT-014, UPL-CHAT-020 | covered |
| storage.objects: "list chat insertable by uploader" (INSERT) | CHAT-014, CALL-035, STOR-006, HUB-031, B-03, UPL-ALL-001 (+2 more) | covered |
| storage.objects: "list chat readable by authenticated" (SELECT) | MEM-016, CALL-035, STOR-006, HUB-031, RLS-142, B-03 | covered |
| storage.objects: "list chat updatable by uploader" (UPDATE) | XC-STO-001 | covered |
| storage.objects: "list covers deletable by owner" (DELETE) | MEM-016 | covered |
| storage.objects: "list covers insertable by owner" (INSERT) | LIST-025, B-03, UPL-ALL-001, UPL-ALL-004, UPL-ALL-009 | covered |
| storage.objects: "list covers readable by authenticated" (SELECT) | MEM-016, RLS-144, BUILD-011, B-03 | covered |
| storage.objects: "list covers updatable by owner" (UPDATE) | XC-STO-001 | covered |
| storage.objects: "profile covers own delete" (DELETE) | PROF-013 | covered |
| storage.objects: "profile covers own insert" (INSERT) | PROF-012, PROF-013, RLS-141, UPL-ALL-001, UPL-ALL-002, UPL-ALL-004 | covered |
| storage.objects: "profile covers own update" (UPDATE) | PROF-013 | covered |
| storage.objects: "profile covers public read" (SELECT) | PROF-013, RLS-141, UPL-ALL-002 | covered |
| storage.objects: "thing-attachments staging delete" (DELETE) | XC-STO-003 | covered |
| storage.objects: "thing-attachments staging insert" (INSERT) | RLS-146, UPL-ALL-001, UPL-ALL-009 | covered |
| storage.objects: "thing-attachments staging select" (SELECT) | RLS-146, BUILD-011 | covered |
| storage.objects: "thing-attachments staging update" (UPDATE) | XC-STO-003 | covered |
| storage bucket `avatars` (public=True) | PROF-009, RLS-141, UPL-ALL-001, UPL-ALL-002, UPL-ALL-003, UPL-ALL-004 (+1 more) | covered |
| storage bucket `bucket-note-files` (public=False) | NOTE-013, STOR-007, RLS-147, UPL-ALL-001, UPL-ALL-003, UPL-ALL-009 | covered |
| storage bucket `design-covers` (public=False) | RLS-148, UPL-ALL-001, UPL-ALL-004 | covered |
| storage bucket `hub-files` (public=False) | STOR-006, HUB-031, RLS-143, RLS-150, B-03, UPL-ALL-001 (+2 more) | covered |
| storage bucket `list-chat` (public=False) | MEM-016, CHAT-012, CHAT-014, CALL-035, STOR-006, HUB-031 (+6 more) | covered |
| storage bucket `profile-covers` (public=True) | PROF-012, PROF-013, RLS-141, UPL-ALL-001, UPL-ALL-002, UPL-ALL-004 | covered |
| storage bucket `qa-evidence` (public=False) | RLS-149, UPL-ALL-001, UPL-ALL-009, UPL-QA-007 | covered |

## 9. Web dialogs and modals

| Item | Catalogue IDs covering it | Status |
|---|---|---|
| src/features/buckets/AddToBucketDialog.tsx  [AddToBucketDialog] | XC-DBL-005, XC-DLG-001 | covered |
| src/features/buckets/BucketNotesWorkspace.tsx  [NoteEditor] | XC-SCALE-005, XC-DLG-002 | covered |
| src/features/calls/ListCallPanel.tsx  [ListCallPanel] | UPL-CHAT-002, XC-DLG-004 | covered |
| src/features/calls/StartCallDialog.tsx  [StartCallDialog] | XC-DBL-005, XC-DLG-001 | covered |
| src/features/catchup/CatchUpOverlay.tsx  [CatchUpOverlay] | XC-DLG-001 | covered |
| src/features/code-activity/ActivityView.tsx  [ChangeOverlay] | XC-DLG-004 | covered |
| src/features/code-activity/ConnectionPanels.tsx  [ConnectedPanel, ManageDialog, NoRepositoriesPanel, ReverifyPanel, UnconnectedPanel] | XC-SET-009, XC-DLG-001 | covered |
| src/features/code-activity/workspace/CreateFromChangeDialog.tsx  [CreateFromChangeDialog] | XC-DBL-005, XC-DLG-001, XC-DLG-002 | covered |
| src/features/code-activity/workspace/DiffView.tsx  [FileDiffPanel] | XC-DLG-004 | covered |
| src/features/court/CourtBucketsSidePanel.tsx  [CourtBucketsSidePanel] | XC-DLG-004 | covered |
| src/features/court/MagicBox.tsx | XC-DLG-004 | covered |
| src/features/designs/DesignFormDialog.tsx  [DesignFormDialog] | XC-DBL-005, XC-DLG-001, XC-DLG-002 | covered |
| src/features/designs/FolderDialogs.tsx  [DeleteFolderDialog, FolderNameDialog] | XC-DBL-005, XC-DLG-001, XC-DLG-002, XC-DLG-003 | covered |
| src/features/hub/components/ContactsDialog.tsx  [ContactsDialog] | HUB-002, XC-DLG-001 | covered |
| src/features/hub/components/ConversationWorkspace.tsx | XC-DLG-004 | covered |
| src/features/hub/components/HubFilesPanel.tsx  [HubFilesPanel] | XC-DLG-004 | covered |
| src/features/hub/components/NewGroupDialog.tsx  [NewGroupDialog] | XC-DBL-005, XC-DLG-001, XC-DLG-002 | covered |
| src/features/lists/ScheduleMeetingDialog.tsx  [ScheduleMeetingDialog] | XC-DBL-005, XC-DLG-001, XC-DLG-002 | covered |
| src/features/lists/components/ListInviteDialog.tsx  [ListInviteDialog] | XC-DBL-005, XC-DLG-001, XC-DLG-002 | covered |
| src/features/me/SolvedThingsDialog.tsx  [SolvedThingsDialog] | XC-DLG-001 | covered |
| src/features/me/TourSettings.tsx | XC-DLG-004 | covered |
| src/features/me/devices/LoggedInDevices.tsx | XC-DLG-003 | covered |
| src/features/notifications/AssignedThingAlerts.tsx | XC-DLG-001 | covered |
| src/features/notifications/NotificationPanel.tsx | XC-DLG-001 | covered |
| src/features/qa/access/CredentialFormPanel.tsx  [CredentialFormPanel] | XC-DLG-001, XC-DLG-002 | covered |
| src/features/qa/access/ResourceEditor.tsx  [ResourceEditor] | XC-DLG-001, XC-DLG-002 | covered |
| src/features/qa/library/ImportReview.tsx  [ImportReview] | XC-DLG-001 | covered |
| src/features/qa/library/TestLibrary.tsx | XC-DLG-004 | covered |
| src/features/qa/runs/RunDialogs.tsx  [CompleteRunDialog, RetestDialog] | XC-DBL-005, XC-DLG-001 | covered |
| src/features/things/InlineThingDetailWorkspace.tsx | XC-DLG-001 | covered |
| src/features/tour/TourOverlay.tsx  [TourOverlay] | XC-DLG-001 | covered |
| src/features/tour/TourProvider.tsx | XC-DLG-001 | covered |
| src/routes/buckets.$bucketId.tsx | XC-DLG-003 | covered |
| src/routes/me.tsx | UPL-AVA-004, XC-DLG-003 | covered |
| src/routes/nudges.tsx | XC-DLG-003 | covered |

## 10. User-facing settings and toggles

| Item | Catalogue IDs covering it | Status |
|---|---|---|
| web Me → Work / Home Context (default context) | XC-SET-001 | covered |
| web Me → Working time (days, hours, holidays, leave) | SET-001, SET-020, SET-021, SET-022, XC-SESS-004, XC-SET-002 | covered |
| web Me → Coey presence | PROF-020, SET-002, SET-030, SET-031, QUIET-009, XC-SESS-004 (+1 more) | covered |
| web Me → Doorman toggle (localStorage katalist.doorman_enabled) | SET-011, SET-012, DOOR-001, COURT-046, SNOOZE-016, CUP-001 (+3 more) | covered |
| web Me → Browser push delivery (enable / test) | NOTIF-005, PUSH-018, PUSH-019, API-102, XC-SET-005 | covered |
| web Me → Quiet hours switch and window | NOTIF-010, NOTIF-011, NOTIF-012, NOTIF-013, NOTIF-015, CUP-016 (+15 more) | covered |
| web Me → App font (radio group app-font) | SET-040, XC-SCALE-010, XC-SET-007 | covered |
| web Me → Reduced motion switch | SET-042, SET-061, DECK-014, TEAM-033, HUB-051, CODE-049 (+4 more) | covered |
| web Me → Privacy → Blocked people | SET-050, SET-051, TEAM-021, XC-SET-005, XC-SET-009 | covered |
| web Me → Connected integrations (GitHub available, others Coming Soon) | XC-SET-010 | covered |
| web Me → Logged-in devices (sign out other devices) | GUARD-032, SET-001, XC-SET-007, XC-SET-011, XC-DLG-003 | covered |
| web Me → Help & tours replay | SET-001, TOUR-004, TOUR-007, XC-DLG-004 | covered |
| web Me → Recently Shredded / Solved Things dialog | PROF-016, XC-DLG-001, XC-DLG-003 | covered |
| web Me → Profile photo and cover photo | PROF-010, PROF-012, PROF-013, RLS-140, RLS-141, UPL-ALL-001 (+4 more) | covered |
| web Me → Sign out | GUARD-020, GUARD-022, GUARD-023, DEV-004, ACT-011, XC-SET-007 | covered |
| web Code Activity → consent switch | XC-SET-009, XC-API-003 | covered |
| mobile You → Settings → Context | XC-SCALE-002, XC-SET-001 | covered |
| mobile You → Settings → Working time | XC-SCALE-002, XC-SET-002 | covered |
| mobile You → Settings → Coey presence | XC-SCALE-002, XC-SET-003 | covered |
| mobile You → Settings → Appearance (reduce motion, text) | XC-SCALE-002, XC-SET-004 | covered |
| mobile You → Settings → Privacy (blocked people) | XC-SCALE-002, XC-SET-005 | covered |
| mobile You → Settings → Integrations | XC-SCALE-002, XC-SET-006 | covered |
| mobile You → Settings → Devices | XC-SCALE-002, XC-SET-007 | covered |
| mobile You → Settings → Notifications (categories, quiet hours, brief) | XC-SCALE-002, XC-SET-008 | covered |
| mobile Reduce motion (KtReduceMotionScope, youPrefs.reduceMotion) | A11Y-008, XC-SET-004 | covered |
| theme / dark mode (web .dark tokens unused; mobile ThemeMode.light fixed) | XC-THEME-001, XC-SET-011 | covered |
| account deletion | XC-ACCT-001, XC-ACCT-003, XC-ACCT-004, XC-SET-011 | covered |
| data export | XC-ACCT-002, XC-SET-011 | covered |
