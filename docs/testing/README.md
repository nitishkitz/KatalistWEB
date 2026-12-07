# Katalist test programme (web + mobile)

Started 7 December 2026 on branch `test/full-coverage-20261207` in both repositories
(`KatalistWeb_dev` and `katalist_mobile`).

## Order of work

1. **Catalogue**: every feature written as test cases with an ID, platform, layer and priority.
2. **Tests**: every case that had no test (GAP) gets one. Tests assert the intended behaviour, so a
   product bug shows up as a failing test.
3. **Failures**: each failing test is recorded with its likely cause.
4. **Fixes**: in batches, most severe first (security and data loss before UI).
5. **Re-check**: the full suites again, then the manual checklist on a real phone.

## Files

| Folder | What it holds |
| --- | --- |
| `catalogue/` | The test cases, one file per area (01 identity, 02 Court and Things, 03 Lists, Buckets, Team and Calls, 04 Coey, nudges and automation, 05 backend, security and platform, 06 file uploads across all 9 storage buckets). |
| `failures/` | Failing tests with their likely cause, one file per area. |
| `manual/` | Cases that need a real device (SMS code, push delivery, camera and microphone, gesture feel). |

## Test layers and how to run them

| Layer | Where | Command |
| --- | --- | --- |
| web-unit | `tests/unit/**/*.test.mjs` | `npm test` |
| build gates | `tests/build/**` (typecheck, lint, a production client build checked for leaked secrets; slow, 2–3 min) | `npm run test:build` |
| backend-sql | `tests/unit/backend/**` (in-memory PGLite with all migrations; no Docker, no network) | `npm test` |
| web-e2e | `tests/e2e/preview/*.spec.ts` | `KATALIST_INCLUDE_PHONE_VIEWPORT=true npx playwright test` |
| mob-widget | `katalist_mobile/test/**` | `flutter test` |
| mob-integration | `katalist_mobile/integration_test/**` | `flutter test integration_test -d emulator-5554` (Android emulator `katalist_test_api36`) |
| manual-device | `docs/testing/manual/*.md` | By hand on a phone |

## Safety rules

- Backend tests run on an in-memory database. They never touch Katalist_uat or production.
- Add-only tests against Katalist_uat are not approved yet.
- On-device tests run on the emulator. The physical phone is used only for the manual checklist.
- No real SMS, push or language-model calls in automated tests; those clients are mocked.
