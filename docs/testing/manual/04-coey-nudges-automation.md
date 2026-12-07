# 04 · Coey, nudges and automation — manual device checklist

Cases from `../catalogue/04-coey-nudges-automation.md` that need a real microphone, a real phone, real
FCM push delivery or a real deployment with scheduled jobs. Use test accounts on **Katalist_uat** only,
never production. Do not run the web reset-demo on UAT. Record each run as date, device and OS, app
build or deployment URL, result (pass, fail or blocked), and a note with the exact text shown.

Before you start:

- Two test accounts, A (owner) and B (holder), that are accepted mutual connections. A holds a List
  with B, and B holds at least one Thing that A sent.
- Web: desktop Chrome and Safari signed in as A. Allow notifications for the site.
- Phone: an Android phone with the debug build (`com.empover.katalist.dev`) signed in as B, with
  notifications allowed. Where noted, an iPhone build.
- Deployment: a preview or UAT deployment with Firebase configured, `KATALIST_OUTBOUND_DELIVERY_ENABLED`
  and the background-jobs switch on, and `CRON_SECRET` set. Voice cases also need Sarvam enabled.
- Decisions in force: D15 (voice off), D18 (no "Overdue"), D19 (escalation retired). VOICE-025 applies
  only to a build where voice has been deliberately re-enabled; otherwise record it as blocked by D15.

| ID | Catalogue rows | Steps | Expected |
| --- | --- | --- | --- |
| M-COEY-01 | VOICE-025 | Only on a build with voice re-enabled. In Chrome, then Safari, open the Court, start voice, allow the microphone and say "what's up today". Then unplug the headset (or turn off Bluetooth audio) while the session is open. | Captions appear while speaking, the answer renders in the panel and spoken audio plays. Unplugging the headset ends the session cleanly, with no stuck "listening" state and no console error. On a build where voice is off (D15), no voice control is visible; record the case as blocked. |
| M-COEY-02 | NUDGE-041 | As A on web, nudge B's Thing from `/nudges`. On a second browser profile signed in as B with notifications allowed, tap the push. Repeat with B on the Android phone. | Web: the tap opens the Court at `/` with that Thing in view. Today the push URL is `/court` (B-04), so a NotFound page is a **fail**. Phone: the tap opens the Court at that Thing. |
| M-COEY-03 | NUDGE-042 | Force-close the app on B's phone. As A on web, nudge one of B's Things once. Wait up to two minutes. | One push titled "Nudge" (with A's name) arrives. Tapping it opens the app on that Thing's Court. A second push for the same nudge, or no push, is a **fail**. Record the delay. |
| M-COEY-04 | FEED-036 | With B's phone in the foreground, then in the background, trigger: (1) a Coey follow-up push (run `/api/jobs/coey-followups` on the deployment with a Thing past its follow-up time), (2) a morning brief push (see M-COEY-05), and (3) a chat push (A sends B a message in their DM). | Each push arrives once and opens the right screen: the follow-up opens the Court or Thing, the brief opens the Morning Brief, and the chat opens `/team/c/<id>`. In the foreground, mobile shows one in-app toast per row, not two (B-35). Record any duplicate. |
| M-COEY-05 | JOB-025 | On the deployment, set B's profile time zone and quiet hours so that 03:15 UTC falls outside quiet hours. Leave the crons to run at 03:15 and 03:30 UTC, or wait for the next scheduled run. | B's phone receives the morning brief push exactly once after the 03:30 UTC sweep. The `notifications` row for the brief has `pushed_at` set. For a user in America/New_York with the default 21:00–08:00 window, no brief arrives (B-06); record this as a known failure. |
