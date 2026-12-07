# Test-conflict decisions, 8 Dec 2026

These decisions settle places where a test and the intended behaviour disagreed. Source: user via Claude, 8 Dec 2026. Each decision names the tests it settles and the change that follows.

| ID | Decision | Tests settled | Change |
| --- | --- | --- | --- |
| T-1 | The `bucket-note-files` bucket has no UPDATE policy. The stricter rule wins. | NOTE-013, RLS-147 | `tests/unit/backend/collab-storage.test.mjs`: NOTE-013 expects `own.update === false`. |
| T-2 | `list_team_directory()` is no longer executable by `authenticated`. Only the service role may call it. | RPC-044, TEAM-029 | `tests/unit/backend/collab-people-dm.test.mjs` (TEAM-029): the first part asserts that a user call fails with a permission error. The `resolve_profile_identities` and `list_visible_identities` block assertions stay. |
| T-3 | Clients stop inserting `kind = 'system'` rows into `list_messages`. A new RPC, `post_list_system_event`, writes them. | CHAT-033, RLS-102 | Both tests pass as written. Web and mobile post call events through the RPC. |
| T-4 | `add_list_member` requires a connection between the owner and the new member. | Setup of the upload-list-keys and upload-thing-attachments suites (no single test ID) | `tests/unit/backend/upload-list-keys-sql.test.mjs` and `tests/unit/backend/upload-thing-attachments-sql.test.mjs`: connect the owner and the collaborator first, using `connect` from `_fixtures.mjs`. |
| T-5 | No CHECK constraint is added on `profiles.timezone`. Functions handle an invalid zone themselves. | QUIET-003 | No schema change. Quiet-hour and working-time functions fall back to a default zone. |
| T-6 | The nudge and follow-up copy tests change with the new copy rules (no banned words, no names in nudges). | NUDGE-021 (unit and e2e), nudges history window, mobile Court pages | `tests/unit/nudge-route-catalogue04.test.mjs`, `tests/e2e/preview/coey-nudges-catalogue04.spec.ts`, `tests/unit/nudges-history-window.test.mjs`, and mobile `test/features/court/court_pages_test.dart`. Applied in batch B7. |
