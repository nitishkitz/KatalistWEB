# Catalogue 01 — Auth and identity: failing tests and untestable cases

This file was generated on 7 Dec 2026 from the Phase 2 test run for `docs/testing/catalogue/01-auth-identity.md`.

Every test below asserts the intended behaviour from its catalogue row. Each one is kept exactly as written: none is skipped, marked as a todo or weakened. The "likely cause" column is an interpretation from reading the code, so please confirm it before changing anything.

Paths are relative to `KatalistWeb_dev/` unless they start with `katalist_mobile/`. Mobile paths under `lib/` are relative to `katalist_mobile/`. "B-nn" refers to the Suspected bugs list in the catalogue.

## 1. Tests that fail because of the product

### Web unit (`tests/unit/`)

| ID | Test file : test name | What fails | Likely cause file:line |
| --- | --- | --- | --- |
| AUTH-019 | auth-identity-server-catalogue01.test.mjs : AUTH-019: an existing Auth user with no email (created by real SMS) is the account the static login signs into | For a found Auth user with no email, the static login generates its magic link for the placeholder email, which does not belong to that user (B-14). | `server/lib/phone-auth.ts:135` |
| AUTH-022 | auth-identity-server-catalogue01.test.mjs : AUTH-022: a number written into someone else's profiles.phone_e164 does not capture the real owner's sign-in | The sign-in resolves the number through `profiles.phone_e164` first, so the account that wrote the number captures the real owner's sign-in (B-01). | `server/lib/find-phone-user.ts:12-28`; `supabase/migrations/20260818125511_227d6c8d-6d25-4f2f-acd4-d468a0f21d2b.sql:90-92` (phone writable) |
| PUSH-019 | auth-identity-server-catalogue01.test.mjs : PUSH-019: the test-push copy is device-neutral (the mobile app shows it too), so it never names Chrome | The 409 says "This Chrome device is not registered…" (B-28). | `src/routes/api/push/test.ts:37-39` |
| PUSH-022 | auth-identity-fcm-catalogue01.test.mjs : PUSH-022: tokens that FCM reports as unregistered are deleted from device_tokens; healthy tokens stay | Unregistered tokens are not pruned (B-17). | `src/lib/fcm.server.ts:92-96` |
| PUSH-004 | auth-identity-push-web-catalogue01.test.mjs : PUSH-004: a registration superseded by sign-out (disposePushForUser) before the token arrives never writes a token for the old account | The stale registration still upserts the old account's token (B-04). | `src/features/push/push-registration.ts:97-106` |
| ONB-005 | auth-gate-flow-catalogue01.test.mjs : ONB-005: valid details upsert {id, display_name, phone_e164, email} on id and unlock the gate | The prefilled Auth phone "919876543210" (Supabase omits the "+") is saved as "+91919876543210" (new bug B-33). | `src/features/auth/use-otp-sign-in.ts:446` (`normalizedPhone` prefixes the dial code) with `:196` (fallback to `user.phone`) |
| ONB-008 | auth-gate-flow-catalogue01.test.mjs : ONB-008: a number that already belongs to another profile gets a readable message, not the raw constraint text | The raw "duplicate key value violates unique constraint" text is shown (B-24). | `src/features/auth/use-otp-sign-in.ts:484` (`saveProfile` shows `authErrorCopy(err, …)`, which passes the raw message through; copy function at `:65`) |
| GUARD-002 | auth-session-guards-catalogue01.test.mjs : GUARD-002: a signed-out deep link keeps its destination: /lists/abc?tab=chat goes to /auth?redirect=/lists/abc?tab=chat | The redirect goes to `/auth` without `redirect` (B-10). | `src/components/layout/AppShell.tsx:63` |
| ONB-027 | auth-session-guards-catalogue01.test.mjs : ONB-027: signed in below 1024 px, /onboarding still leads somewhere usable instead of a logo-only page | Below 1024 px the page shows only the logo; the tour declines with a toast and nothing else is offered (B-09). | `src/routes/onboarding.tsx:30-33`; `src/features/tour/TourProvider.tsx:171-174` |
| SET-031 | auth-me-settings-catalogue01.test.mjs : SET-031: in a demo (preview) session choosing a presence never attempts a live profiles write | A demo session still sends the `profiles` update (B-25). | `src/features/me/use-coey-presence.ts` (update mutation not gated by `live`) |
| NOTIF-014 | auth-me-settings-catalogue01.test.mjs : NOTIF-014: a failed quiet-hours read (not a missing table) shows an error instead of an 'off' switch the person could overwrite | A read error is shown as "off" (B-26). | `src/features/me/QuietHoursSettings.tsx` (query error ignored) |
| PROF-002 | auth-me-page-catalogue01.test.mjs : PROF-002: a failed profile read shows an error with Retry instead of a skeleton or an empty profile | A failed profile read renders the page with fallback values; there is no error message and no Retry (new bug B-37). | `src/routes/me.tsx:209` (only `isLoading` is read from `useProfile()`; `isError` and `refetch` are ignored) |
| PROF-003 | auth-me-page-catalogue01.test.mjs : PROF-003: the 'Verified' badge shows for a confirmed phone and is absent when the phone was never verified (static mode) | "Verified" is always shown (B-13). | `src/routes/me.tsx:753` |
| PROF-007 | auth-me-page-catalogue01.test.mjs : PROF-007: Edit profile refuses a name over 100 characters, as first sign-in and mobile do | A 101-character name is saved (new bug B-35). | `src/routes/me.tsx` `saveEdit` (from line 424) |
| SET-061 | auth-me-page-catalogue01.test.mjs : SET-061: the Appearance row only promises settings the panel actually has (no 'Theme' without a theme option) | The row still says "Theme, reduced motion, and display preferences". | `src/routes/me.tsx:176` |
| BRDG-011 | auth-bridge-catalogue01.test.mjs : BRDG-011: after Sort the comment box is hidden or explains that the link is finished | The comment box stays active after Sort (B-23). | `src/routes/bridge.$token.tsx:212-238` |
| BRDG-012 | auth-bridge-catalogue01.test.mjs : BRDG-012: sending the same text twice shows two log lines without a duplicate-key warning | The log is keyed by text, so React warns about a duplicate key (B-23). | `src/routes/bridge.$token.tsx:212-238` |
| DOOR-008 | auth-doorman-presence-catalogue01.test.mjs : DOOR-008: the Ghost Card is announced to assistive technology and both actions are keyboard buttons | The card is an unlabelled `<aside>` with no live region (new bug B-34). | `src/features/doorman/GhostCard.tsx:14` |

### Backend SQL (`tests/unit/backend/auth-identity-catalogue01.test.mjs`)

| ID | Test file : test name | What fails | Likely cause file:line |
| --- | --- | --- | --- |
| AUTH-015 | auth-identity-catalogue01.test.mjs : AUTH-015: when only the IP key is over its limit, retry_after_s follows the IP window (oldest IP attempt + 15 min) | The IP window frees in about 780 s, but the function returns 900 s, because it uses the phone window, or now when the phone key has no attempts (B-16, text corrected). | `supabase/migrations/20261013200000_phone_login_attempts.sql:34` |
| CONN-011 | auth-identity-catalogue01.test.mjs : CONN-011: a user cannot choose their own connect_handle through a direct profiles update | `UPDATE profiles SET connect_handle = 'vanityname'` succeeds. | `supabase/migrations/20260818125511_227d6c8d-6d25-4f2f-acd4-d468a0f21d2b.sql:90-92` ("profiles update own" has no column restriction) |
| CONN-009 | auth-identity-catalogue01.test.mjs : CONN-009: an all-digit connect handle still resolves to its owner | `find_person_for_connect('4815162342')` returns nothing (B-11). | `supabase/migrations/20261013121000_connect_discovery.sql:51` (the phone branch runs before the handle branch at `:56`) |
| DOOR-005 | auth-identity-catalogue01.test.mjs : DOOR-005: a time-sensitive Thing assigned in the other context creates a breakthrough candidate for the assignee | No `doorman_state` row is created (B-06). Assumption: "time-sensitive" means importance `now`, due within 30 minutes, created in `home` while the assignee is in `work`. | No candidate insert exists; `supabase/migrations/20260820133000_create_thing_waiting_owner_nudge.sql:53` (`create_thing` inserts the Thing only) |

### Mobile widget (`katalist_mobile/test/`)

| ID | Test file : test name | What fails | Likely cause file:line |
| --- | --- | --- | --- |
| ONB-043 (×4) | app/app_auth_identity_test.dart : ONB-043: signed out, the signed-in step $path redirects to sign-in (for youreIn, profile, notify, people) | Signed out, the signed-in start steps open instead of redirecting (B-21). | `lib/app/router.dart:46-50` |
| GUARD-031 | app/app_auth_identity_test.dart : GUARD-031: Sign in on 114 Session ended opens the sign-in screen, not Court | "Sign in" goes to the Court (B-22). | `lib/features/moments/system/system_states.dart:188`; `lib/app/router.dart:86` |
| PUSH-012 | app/app_auth_identity_test.dart : PUSH-012: signed in with notifications already allowed, launch saves this device’s token | No token is saved at launch (B-03). | `lib/features/notifications/push/push_registration.dart:103`; `register()` is called only from `notification_priming_screen.dart:40` |
| PUSH-016 | app/app_auth_identity_test.dart : PUSH-016: a push tapped while signed out opens sign-in, then its Thing after sign-in | After "Send code" the flow returns to `/start/hi` (new bug B-32). The control test that uses `go()` passes. | `lib/features/notifications/push/notification_arrivals.dart:81` (`router.push`) |
| SET-041 | app/app_auth_identity_test.dart : SET-041: choosing Inter in Appearance changes the app’s text font | The font does not change (B-08). | `lib/design/kt_theme.dart:33`; `lib/design/kt_typography.dart:58`; `lib/app/app.dart:22` |
| ONB-046 | app/app_auth_identity_test.dart : ONB-046: any API call answered 503 maintenance opens 122 with the retry time | A 503 maintenance answer is not routed to screen 122. | `lib/core/api_client.dart:163` (no router hook) |
| SET-012 | features/court/doorman_catalogue01_test.dart : SET-012: with the Doorman switch off, Court shows no Ghost Card | The Ghost Card still shows (B-07). | `lib/features/court/data/doorman_data.dart:27-29` |
| ONB-015 | features/start/start_screens_test.dart : ONB-015: each field has a visible label, and an error is attached to its field for screen readers | The error text is not attached to its field (new bug B-36). | `lib/features/start/screens/profile_screen.dart:285,308` |
| ONB-039 | features/start/start_screens_test.dart : ONB-039: after Allow taps is granted this device’s push token is saved to device_tokens | No `device_tokens` write (B-03). | `lib/features/start/screens/notify_screen.dart:35`; `lib/features/start/data/onboarding_services.dart:101-104` |
| ONB-047 | features/start/start_screens_test.dart : ONB-047: a replay interrupted after create_thing (app killed) does not create the Thing again | The Thing is created twice (B-29). | `lib/features/start/data/first_toss.dart:220-232` |
| GUARD-024 | features/you/you_auth_identity_test.dart : GUARD-024: signing out removes this device’s push token while the session can still write | Sign-out never removes the push token: only `SupabaseAuth.signOut()` runs, and `PushRegistrar.unregister()` has no caller (B-02). | `lib/features/you/data/you_providers.dart:26-29`; `lib/features/notifications/push/push_registration.dart:122` |

### Web e2e (`tests/e2e/preview/auth-identity-catalogue01.spec.ts`)

None. All nine tests pass in demo mode against the unreachable fixture Supabase URL: GUARD-001, CONN-001, GUARD-006, GUARD-026, GUARD-032 (×2), BRDG-001 and BRDG-013 (×2). GUARD-032 and the Bridge tests answer the Supabase auth/REST calls and the Bridge API inside the browser with `page.route`, so nothing leaves the machine.

## 2. Manual-only because a code seam is missing

These parts are on the manual checklist (`../manual/01-auth-identity.md`). The reason is also written in the catalogue row.

| ID | Layer | Why | Change needed |
| --- | --- | --- | --- |
| PROF-003 (mobile) | mob-widget | The You screen cannot learn whether the Auth phone is confirmed: the app does not expose `phone_confirmed_at`, so a test cannot make the badge depend on it. | Expose the Auth user's `phone_confirmed_at` (or a `phoneVerified` flag) to `lib/features/you/you_screen.dart:499`, through the auth provider that tests can fake. Manual check: M-AUTH-11. |
| PEOP-005 (backend) | backend-sql | Presence uses the public Realtime channel `presence:team` (`src/features/people/presence.ts:27`). Public channels are not authorised through `realtime.messages` RLS, so PGlite cannot show who receives whose presence. | Make the channel private (`config: { private: true }`) with a `realtime.messages` policy, or per-viewer topics, or a server-filtered presence RPC. A backend test can then probe it. Until then the case is on the manual checklist (M-AUTH-10). |

## 3. Needs a real backend

Only one case is left here. GUARD-032, BRDG-001 (e2e part) and BRDG-013 are now covered by the e2e spec, with the calls answered inside the browser.

| ID | Layer | Why |
| --- | --- | --- |
| AUTH-082 (web e2e part) | web-e2e | Needs the real `phone_login_attempt` limiter behind `/api/auth/phone-login` across 11 attempts. It is manual-only (M-AUTH-12). The mobile integration test exists and is analysed only. |

## 4. Notes for the coordinator

- **Session claim.** The harness has no option for a JWT `session_id`. The session tests set it inside the callback with `set_config('request.jwt.claims', …)` (see `asUserWithSession` in the backend file); the existing `identity-lists.test.mjs` does the same. A `session_id` option on `asUser` and `probe` would remove that workaround. The harness itself was not edited.
- **Playwright output folder.** Playwright runs that share the default `test-results/` folder with other agents can fail with trace-file `ENOENT` errors. The runs for this catalogue used `--output` in the scratchpad.
