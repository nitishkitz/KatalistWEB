# 01 · Auth and identity — manual device checklist

These cases come from `../catalogue/01-auth-identity.md`. Each one needs one of the following:

- a real SMS;
- a real phone's OS permission dialog or back gesture;
- real FCM push delivery;
- two real signed-in devices.

Rules for every run:

- Use test accounts on **Katalist_uat** only, never production.
- Do not run the web reset-demo on UAT.
- Record each run with:
  - the date;
  - the device and OS;
  - the app build or deployment URL;
  - the result (pass, fail or blocked);
  - a note with the exact text shown.

Before you start:

- **Accounts.** Two test accounts, A and B, with real phone numbers that can receive SMS. They must be accepted mutual connections. A third account, C, shares no List, Thing or connection with A.
- **Web.** Desktop Chrome signed in as A, with notifications allowed for the site. A second Chrome profile is used for B.
- **Phone.**
  - An Android 13+ phone with the debug build (`com.empover.katalist.dev`).
  - An iPhone build for the iOS steps.
  - Notifications start in the "not yet asked" state: reinstall the app, or clear its data.
- **Deployment.** A preview or UAT deployment with Firebase configured.
- **SMS mode.** SMS is enabled on the auth project. It must not be in test-OTP mode; that is required for M-AUTH-01.

| ID | Catalogue rows | Steps | Expected |
| --- | --- | --- | --- |
| M-AUTH-01 | AUTH-081 | 1. On the iPhone, sign out. 2. Enter A's real number on the phone step and tap "Send code". 3. Wait for the SMS. 4. Repeat on the Android phone. | iPhone: the SMS arrives and iOS offers the code above the keyboard. Tapping it fills all six boxes, and verifying signs in to A's Court. Android: the SMS arrives. Automatic reading through the SMS Retriever is documented in BUILD_PLAN 07, but the code does not implement it. If the code is not read automatically, record that as the known gap, not as a fail. Typing the code by hand must still sign in. |
| M-AUTH-02 | ONB-040 | 1. On a fresh Android 13+ install, go through the start flow to screen 10 (notification priming). 2. Watch for the system prompt before you tap anything. 3. Tap "Allow taps". 4. Finish the flow, force-close the app and reopen it. 5. Repeat on the iPhone. | The OS notification prompt appears exactly once, and only after "Allow taps". It never appears on an earlier screen, and it does not appear again after a restart. "Not now" must not show the OS prompt. |
| M-AUTH-03 | GUARD-011 | 1. On the Android phone, force-close the app, then open a deep link to a Thing page from outside it (for example by tapping a push, or a Thing link shared in a chat app). The app must start cold on that page. 2. Use predictive back (swipe from the edge and hold to see the preview). 3. Repeat on the iPhone with the edge-swipe back. | Back goes to the fallback page (the Court), not out of the app and not to a blank screen. The predictive-back preview shows the Court. |
| M-AUTH-04 | DEV-009 | 1. Sign in as A on the phone and on desktop Chrome. 2. On desktop, open Me → Logged-in devices and revoke the phone's session. 3. On the phone, leave the app in the background for about an hour (one token refresh), then open it. 4. As B, send A a nudge. | The phone is signed out on its next refresh and shows the sign-in screen. It must not receive B's nudge push. Today the phone's `device_tokens` row survives revocation (B-19), so a push that still arrives is a **fail**; record it. |
| M-AUTH-05 | PUSH-010 | 1. On desktop Chrome, sign in as A and allow notifications. 2. Close every Katalist tab. 3. As B, nudge one of A's Things. 4. Click the notification. 5. Repeat with one Katalist tab open on another page. 6. Repeat with a call from B. | Exactly one notification is shown per push (two identical notifications are B-18: a **fail**). The click opens a new window on the push URL when no tab is open, and focuses and navigates the open tab when one exists. For a call, the URL carries `?call=1`. |
| M-AUTH-06 | PUSH-017 | 1. Sign in as A on the Android phone. 2. As B on web, send A a nudge three times: with the app in the foreground, in the background, and force-closed. 3. Tap each push. 4. As B, start a call to A with the app closed, and do not answer. 5. Repeat 2–4 on the iPhone. | Each nudge arrives once in every state. A tap opens the mapped screen (the Thing in the Court). In the foreground, an in-app banner replaces the system notification. The call rings at high priority (heads-up or full screen), and the ring stops after about 30 seconds without an answer. |
| M-AUTH-07 | PUSH-016 | 1. Sign out of the app on the Android phone, but keep A's push token registered (do not uninstall). 2. As B, nudge A. 3. Tap the push. 4. Enter A's number and tap "Send code". | The tap opens the sign-in flow. After "Send code" the code step is shown, and after verifying, the app opens the nudged Thing. A widget test already records that the flow returns to `/start/hi` after "Send code" (B-32, `notification_arrivals.dart:81`). If the device shows the same, record it as a **fail**. |
| M-AUTH-08 | CONN-012 | 1. As A on web, copy the connect link from Me (`/connect/<handle>`). 2. Send it to the Android phone signed in as B, and tap it there. 3. Repeat on the iPhone. | Intended (to confirm with product): the link opens the app on a connect confirmation for A. Today mobile has no `/connect/<handle>` handler, so the link opens in the browser. Record the result as a parity gap, not as a crash. |
| M-AUTH-09 | AUTH-102 | 1. Sign in as A on the Android phone. 2. Then sign in as A on three different desktop browsers (Chrome, Safari, a Chrome guest window), one after the other. 3. Wait for the next token refresh on the phone, or reopen the app after an hour. | Intended: the phone stays signed in, or the web sign-in clearly tells the user that another device will be signed out. Today the web calls `enforce_device_limit` with `p_max: 3` on each new sign-in (`src/hooks/useSession.ts`), which keeps only the current session plus the two most recently used others. Mobile never calls it. At the third browser the phone's session is the oldest, so it is deleted and the phone is signed out without warning on its next refresh. Record which sessions survive in Me → Logged-in devices. |
| M-AUTH-10 | PEOP-005 | 1. Sign in as A on desktop Chrome and as C (no shared List, Thing or connection with A) in a second Chrome profile. 2. On C's browser, open DevTools → Network → WS and select the Realtime socket. 3. Inspect the `presence:team` channel messages. | Intended: C cannot learn A's online status, because C cannot otherwise see A. Today the `presence:team` channel is public, so C's socket receives A's profile id in the presence state (B-20). If A's id appears, record it as a **fail**. The id is the only thing to note. Do not copy other people's data out of the session. |
| M-AUTH-11 | PROF-003 (mobile) | 1. On a UAT deployment in static-code sign-in mode, sign in on the Android phone with a test number (static mode never verifies the phone). 2. Open You and look at Account Credentials. 3. Repeat with an account that signed in by real SMS (M-AUTH-01). | The "Verified" badge shows only for the SMS-verified account. Today mobile shows it whenever the profile has a phone (`lib/features/you/you_screen.dart:499`, B-13), so a badge on the static-mode account is a **fail**. This row is manual-only because the app's `AuthGate` exposes no phone-confirmation field, so a widget test cannot supply an unverified Auth user. |
| M-AUTH-12 | AUTH-082 (web) | 1. On a UAT deployment in static-code sign-in mode, open `/auth` in a fresh Chrome profile and choose "Use mobile number". 2. Enter a disposable test number and submit a wrong code 11 times within 15 minutes. 3. Wait 15 minutes and try the correct code. | Attempts 1 to 10 show the wrong-code message; the 11th shows "Too many attempts. Wait a few minutes and try again." After the window the correct code signs in. This row is manual-only on web because it needs the real `phone_login_attempt` limiter behind `/api/auth/phone-login`; the e2e runs use an unreachable fixture backend. The mobile side is `katalist_mobile/integration_test/auth_identity_flow_test.dart` (analysed only). |
