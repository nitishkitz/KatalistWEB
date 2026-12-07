# Katalist mobile and web parity handoff

Planning snapshot from the conversation, repository inspection and the mobile progress ledger. Application code is unchanged in this pass. Ticket keys below are proposed labels. Verify the current branches and installed build before relying on historical evidence.

## Source material and operating boundaries

- [Master plan and 33 Figma references](2026-11-04-katalist-flutter-master-implementation-plan.md)
- Mobile evidence ledger at `katalist_mobile/docs/PLAN_PROGRESS.md`, relative to the parent directory containing both repositories.
- Use the existing UAT project and existing sign-in. The target Android package is `com.empover.katalist.dev`. Keep signed-in data on the Pixel 8 Pro. Verify that package is foreground and no system overlay is visible before each input or capture. Stop device actions when that condition changes and continue independent work.
- Keep schema changes, new backend endpoints, and production deployment outside this pass. Separate Add Things import, Commenter, List access, Bucket cover/description persistence and server-side Thing-create idempotency as deferred unless a compatible deployed contract is demonstrated.
- Keep four independent evidence columns per ticket: implemented, automated, Pixel, web UI. A fixture, successful build, REST response, or screenshot does not substitute for a live end-to-end result. Use N/A with reason where there is no meaningful counterpart.

## Feature matrix

| Surface | Mobile evidence | Web baseline and remaining gap |
| --- | --- | --- |
| Splash, onboarding, sign-in | New artwork and a device build were reported. Coverage across screens, keyboard and cold launch is open. | Compare entry flow and account/context behavior. Correct the cropped mobile background and check all viewport states. |
| Court | Catch, Snooze/Undo, attachment and Sort exercised on one UAT Thing. Slow swipes advanced one card at a time. Draft race and action identity fixes have regression coverage. | Match eligible actions, dates and statuses. Mobile depth motion, preview and navigation from membership chips, comment counts and visual parity remain open. Web UI check for the UAT Thing and files remains open. |
| With Others | Present as a screen. Requested stack lanes and chrome behavior remain open. | Compare source, ordering, eligibility and Work/Home semantics. Validate the Voyager/Magic Box/Nimbus examples against the reference or UAT before changing filters. |
| Mentions and Nudges | Nudges composer exists. Requested Mentions layout and cooldown feedback need verification. | Inventory inbox/read state, navigation to originating Thing or thread, nudge actions, cooldown and notification behavior. |
| Thing details | File upload, guarded retries and native viewer implemented. Cold-start link fix has automated coverage. | Activity timeline, bottom comment composer, right-aligned own messages, cached comments/activity, inline lane selector, More alignment and star removal. Verify image/PDF/text viewer and fallback on Pixel. |
| Lists and Buckets | Screens and creation flows exist. Mobile List cover is reported missing. Add Things previously opened a notice. | Web List mapping reads `cover_storage_path` and signs objects in `list-covers`. Compare create/edit, grouping, roles, membership, permissions, search and supported moves. Separate deferred contracts. |
| People and Team | Conversations and member surfaces exist. Other users show initials on the reported mobile paths. | Compare identity resolution and authorized avatar reads. Audit team creation, DM/group membership and info, chat pagination/search, invitations and meeting affordances. |
| Chat and Shared Files | Private attachment upload/retry and Shared Files folder, breadcrumb, search, pin, rename and delete have automated evidence. | Verify both directions in UAT. Move is missing on mobile. Hide write actions from view-only users while preserving server enforcement. Compare attachment preview, download and paging. |
| Magic Box and Coey | Toss and first Ask streaming slice implemented. Stop, Retry, follow-up, clarification and citations have tests. | Validate actual Ask/Toss choice and attachments on Pixel. Proposed Thing review and confirm, actions, voice, Ask attachments, Catch Up and Doorman remain open. |
| Morning Digest | No corresponding Flutter implementation found in the inspection. | Web Catch Up/Morning Brief is the baseline. Identify deployed capability, aggregation, read state, delivery and deep links. |
| Audio and video calls | Mobile presentation/controller fixture. No real mobile media session demonstrated. | Web has WebRTC signaling and a ring endpoint. Mobile transport, permissions, inbound ringing, media lifecycle, network recovery and cross-client interoperability remain open. |
| Settings, push and links | Thing link guard is tested in the shell. Remaining settings and notifications are open in the ledger. | Compare profile settings, notification inbox/read state, system permission state, push routing, and deep links for each target. Audit Bridge public workflows and onboarding. |
| Additional web routes | No parity claim. | Audit Code Activity/GitHub, draft confirmation, public connect and Bridge links, plus feature-flagged/admin surfaces. Record deployed availability and applicable mobile behavior before assigning build scope. |

## Jira tickets in execution order

### P0 — PAR-01 Rotate the Court deck under the finger

Start in `features/court/court_screen.dart` and `widgets/card_stack.dart`. Keep the existing swipe identity and one-write guards. Use the same normalized drag progress to promote the next card, shrink and recede the outgoing card, and change the paint order so it visibly passes behind. Keep header, composer and navigation fixed. Align the promoted card to the final full-card geometry before settling. Reverse cleanly on swipe down or cancel. Preserve the current lane traversal rules.

Acceptance: capture at rest, midpoint and settled on the Pixel. One slow or fast committed drag advances exactly one Thing, and a partial drag or system cancel restores the same card. Verify single-card and boundary states, refresh during gesture, rapid reversal, reduced motion, keyboard, and horizontal Catch/Sort/Snooze. Horizontal action reveals use concise labels and one subtle threshold cue. Verify gesture work does not cause data writes on vertical browsing.

### P0 — PAR-02 Restore real List covers, people avatars and membership navigation

Trace the Web List read through `src/features/lists/use-lists.ts` and `map-list-rows.ts`. Compare the Flutter list query, model, provider and widget. Read the existing cover path, sign through the authorized storage session, and reuse the resolved image across list tiles and detail. Scope caches to account and resource, refresh on cover change/expiry, and clear on sign-out. Resolve people avatars through the same profile identity contract the web uses. Keep a stable initials fallback when missing or inaccessible.

Acceptance: seed a permitted UAT List with an existing cover and check it on both clients and after changing/removing it. Verify private access, expiry, no cross-account flashes, and a user with/without an avatar. On Court cards show known List/Bucket memberships as labeled tappable previews, resolve each by ID, and open its full destination. Verify back returns to the same card. Show comment count when available. Use compact image/PDF/text previews and type tiles for formats without a compatible renderer. Collapse unused description space.

### P0 — PAR-03 Stabilize navigation and loading

Render the destination shell immediately. Hide bottom tabs on pushed With Others, List detail and Bucket detail routes. Retain tabs at roots. Extend the background to the full viewport without placing expensive per-frame work behind gestures. Replace blocking route spinners with dimensionally stable skeletons on cold data and retain last usable content on refresh. Keep meaningful inline progress for actual transfers. Give empty and error states distinct layouts and a local retry.

Acceptance: on cold, cached, slow, offline and permission-denied paths verify shell, back navigation, focus, draft preservation, no blank route, no shifting chrome and no stale content across account/context changes. Measure route shell and useful-content times, duplicate requests and swipe frame times before/after with a Flutter profile build on Pixel. Capture matching traces with same network and fixtures.

### P0 — PAR-04 Make real audio and video calls interoperable

Start from web signaling, participant IDs, SDP/ICE envelopes and `/api/calls/ring`. Build a Flutter transport behind the current controller. Tie controls to actual track and device state. Clean up streams, signaling and audio focus on hang-up, timeout, account change and permission failure. Preserve layout during connect/reconnect. Transition video avatar only after the first real remote frame. Drive the audio outline from measured speech. Minimize a live call to a return pill with controls still available on re-entry.

Acceptance: use authorized UAT peers and test mobile→web and web→mobile for audio/video, ringing, accept/decline, missed/busy, mute, camera flip, speaker and Bluetooth, background/locked launch, reconnect, screen exit, group join/leave and permissions. Cover Wi‑Fi and cellular and confirm relay with diagnostics. Check deployed TURN and push readiness without logging secrets. Historical local configuration was missing those values. Keep each unavailable live scenario explicitly blocked while finishing the other work. A connecting screen or mock call is insufficient evidence.

### P1 — PAR-05 Refine Thing details on mobile and web

Remove the unused center space and Your Court heading where shown. Put Now/Next/Later inline where the selector is applicable. Align More to the trailing safe edge. Inventory Thing star controls on both clients and remove the UI action without altering saved state or unrelated pin actions. Render Activity as a chronological timeline. Anchor Comments composer above the bottom/keyboard, right-align own messages and left-align others using stable author IDs. Cache the two tabs independently by signed-in identity and Thing ID, reuse results on return, reconcile realtime and mutation events, deduplicate, preserve scroll and drafts, and invalidate only affected queries.

Acceptance: open/close repeatedly without a cold flash, post on one client and observe the other, check edited/deleted events, order, pagination, failed send and reconnect, and switch accounts without showing private history.

### P1 — PAR-06 With Others, Mentions and Nudges

Give With Others a Now/Next/Later switch backed by the applicable shared Thing state and the Court deck interaction. Check scope, lane counts, empty states and sort behavior against the web. Use a single chronological Mentions list with clear source and read state. Remove category chips such as meeting filters and tighten vertical rhythm. Deep-link rows to the source. Use anchored action feedback for Nudges, including cooldown and retry.

Acceptance: same UAT membership, lanes, mention counts and read changes on both clients. Confirm each row opens the right source and back restores scroll or card position.

### P1 — PAR-07 Finish Magic Box, Lists and Buckets

Keep the Magic Box composer as the conversation surface. Ask keeps the prompt visible while streaming. Unfold a proposed Thing for review and explicit confirmation before writes. Use an anchored receipt that names and opens the saved destination. Wire supported attachments and voice through existing authorized contracts and show actionable errors in place. On New List, preview name, cover and selected items and carry them into the created destination where persistence exists. Add per-item retry only where existing writes can be safely reconciled. Audit and finish supported List/Bucket edit, member, move and search actions. Track deferred actions separately. Use the same receipt language for reversible actions and keep Undo usable with the keyboard open.

Acceptance: rejected and cancelled proposals create zero Things. Confirmed writes reconcile once where guaranteed. Lost replies and context changes cannot silently retarget writes. Test image, camera, document, draft retention, partial failure, permission change, and visibility from the other client.

### P1 — PAR-08 Morning Digest, notifications and Profile

Trace Web Catch Up under `src/features/catchup` and inspect UAT capability before wiring Flutter. Expose Morning Digest using the existing source and context. Provide a stable cached reading surface, useful empty state, timezone-correct date and deep links into Things. Match supported Profile settings and notification preferences. Verify inbox read/unread, foreground and background behavior, opt-out, and link handoff after auth is ready. Treat Catch Up/Doorman/Bridge as separate capabilities if their contracts differ.

Acceptance: compare the same day's Digest for the same UAT account on both clients, open every target, verify cold/warm and account switching, exercise stale data and timezone changes, and confirm opt-out actually changes delivery.

### P1 — PAR-09 Complete chat and file verification

Keep private files private. Test chat attachments both directions, cancel/retry/resume, paging, signed-link renewal, revoked permissions and failed uploads. Add Shared Files move with a destination picker and keep writes hidden for read-only membership. Check folder navigation, breadcrumbs, search, rename, pin, delete and Shared in chat. Test inline previews and native viewer for image/PDF/text and fallback for office files. Preserve scroll and context on back. Exercise cold-start Thing link before marking it fixed on-device.

### P2 — PAR-10 Run the visual and remaining feature audit

Map each of the original 33 Figma IDs to route, screen state and representative fixture. Compare Pixel screenshot, reference frame and web counterpart where applicable. Record mismatches by region, spacing, type, crop, safe area and affordance. Include dark/light where supported, keyboard, font scaling, TalkBack, reduced motion and empty/error states. Verify generated splash/onboarding/login backgrounds at actual device sizes. Audit all web navigation, menus and feature flags against the feature matrix, including Code Activity and public flows. Add concrete tickets for gaps found. Mark intentionally web-only or disabled features only with evidence and a reason.

## Single-run completion checklist

1. Read the latest master plan and ledger, record both revisions and build identity, and confirm the UAT environment without exposing credentials. Baseline current tests and representative screens. Correct any stale status in this snapshot.
2. Work in ticket order and keep independent items moving when device access, live peers, deployment configuration or an existing contract blocks a row. Add targeted regression coverage for new failures and run affected checks after each ticket.
3. Run mobile `dart run melos run verify`, compile the UAT build and run the web repository's documented checks. Install only the intended dev package on the authorized Pixel without clearing data. Restore the local reverse port when the build needs it.
4. Execute the web/Pixel scenarios with the same UAT fixtures. For every ticket attach evidence, observed outcome, remaining risk and the exact dependency for any blocked check. Keep planned, implemented, verified and blocked distinct.
5. Close only the rows meeting their acceptance criteria. Report feature coverage, unresolved mismatches and deployment dependencies. Leave database and release state unchanged.

## Full conversation cross-check

These details supplement the ticket acceptance criteria. Carry the master plan's complete Figma frame matrix and verification scenarios into execution.

| Ticket | Explicit requirements and evidence from the chat |
| --- | --- |
| PAR-01 | Animate vertical browsing in both directions with only the deck moving. For horizontal swipes, reveal direction-specific artwork and labels with subtle haptics. The right swipe and primary button invoke the same eligible Catch or Sort action. Identify what the green tick represents before changing it. If meaningful, give the status a readable label. Preserve the released Thing identity through refresh, new touch, cancellation and navigation. |
| PAR-02 | List cover images and other people's profile photos are separate issues. Show List and Bucket membership previews, attachment previews and comment counts on the cards themselves. Tap the membership icon to open the full List or Bucket. Include Excel and Word in format coverage, and track real thumbnails as an open requirement where the existing backend only supports a type tile. |
| PAR-03, PAR-07 | Audit generic toasts across flows. Prefer nearby receipts that name the result and offer a relevant action. Keep the tested 10-second action window, clear the composer, and preserve Undo and screen-reader feedback. Keep the sign-in, splash and onboarding artwork as part of the full-height background review. |
| PAR-04 | Verify real audio and video separately. Include stable caller avatar during connection, actual audio-driven activity, first video frame, reconnection and return from minimized call. Record exactly which foreground, background and cross-network scenarios an authorized peer and deployed configuration allow. |
| PAR-05 | Apply the requested sheet cleanup and comment/activity behavior to both clients wherever those surfaces exist. Preserve bottom composer, draft, scroll and cached data during tab switching. Check star controls throughout the product, with unrelated pins reviewed separately. |
| PAR-06 | Resolve the spoken Voyager, Magic Box and Nimbus examples against reference data before deciding what With Others displays. Keep the same stack behavior across Now/Next/Later. Mentions uses a simple list with no meeting-category filters. |
| PAR-07 | Test the Magic Box attachment button and the focused Ask Coey/Toss chooser. Verify review and saved-destination receipt. New List needs a real item picker and visible title/cover continuity. Retry only failed items after partial import once a compatible contract is available. |
| PAR-09 | Preserve upload recovery across failed reload, account/context changes and lost reserve/upload/finalize replies. Respect the known Thing limit of five files and 20 MiB, and distinguish it from the chat client cap of 50 MB. Check cold-start link on the first attempt, plus thumbnails, viewer, camera and photo library on Pixel. |
| PAR-10 | The 33 user-supplied Figma frames are the visual reference. Compare against those frames and use web for behavior parity. Include the earlier motion and UI references the user named: Impeccable animate, Barty-Bart motion graphics, Emil Kowalski apple-design and Jakub Krehel better-ui. Apply their interaction principles where consistent with the reference designs. |

Historical verification is scoped to the build and flow. The last reported full mobile run in the continuation log passed 9 model, 63 API, 25 design-system and 264 app tests. The last reported Pixel swipe fixture was `KT-TEST swipe check 1105`, already Sorted. Two copies of its attachment reached the server and were read through REST. The corresponding web UI check is still owed. The later artwork build was reported separately, so confirm the installed dev package and revision before interpreting any on-device result.
