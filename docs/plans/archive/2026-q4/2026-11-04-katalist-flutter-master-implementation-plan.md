# Katalist Flutter implementation plan

> Engineering handoff. Use the ordered work packages and checkboxes below. Each package closes with a failing regression case or fixture where applicable, implementation, focused verification, and a reviewable change. Record live evidence against the same package.

**Goal** — Every eligible user can complete the same working Katalist web workflows on mobile, including real audio and video calls. The 33 supplied Figma references govern the mobile design, and the interaction specs below govern how the app responds between frames.

**Architecture** — Keep Flutter and Riverpod on the client. Reuse the web backend, Supabase authorization and shared data contracts. Keep HTTP, database, Realtime and storage operations behind `kt_api`, models in `kt_models`, identity-scoped persistence in `kt_cache`, and reusable visuals and motion in `kt_design_system`. Platform media and push connect through explicit adapters.

**Platforms** — Pixel 8 Pro and Android debug package `com.empover.katalist.dev` first. The release application ID is `com.empover.katalist`. The repository documents Android 8 / API 26 and iOS 15 as support floors. Verify dependency compatibility and platform-specific call behavior before merging changes. iOS gets separate physical-device acceptance.

**Status** — Implementation and release plan dated 4 November 2026 IST. The plan combines the full chat, prior Pixel passes, local source review, the supplied Figma references, and feedback/motion guidance. All new implementation tasks start open. Earlier observations remain evidence for the named build and scenario.

## Read this first

| If you are looking for | Start here |
|---|---|
| What is missing compared with the website | [Web-to-mobile scope and gap register](#web-to-mobile-scope-and-gap-register) |
| Why the current app feels unfinished | [Pixel and source interaction findings](#pixel-and-source-interaction-findings) |
| What engineering should build and in which order | [Delivery sequence](#delivery-sequence) and [Implementation work packages](#implementation-work-packages) |
| How Court, Magic Box, List creation, calls and other flows should feel | [Motion and interaction design](#motion-and-interaction-design) |
| What replaces the ugly toasts | [Snackbar and feedback migration](#snackbar-and-feedback-migration) |
| Which of the 33 Figma references to compare | [Figma acceptance matrix](#figma-acceptance-matrix) |
| How to know it works | [Verification and release gates](#verification-and-release-gates) |

## Baseline and decisions

| Evidence | What was verified | What is still open |
|---|---|---|
| 3 November, 20:39 IST · rebuilt and installed dev APK on Pixel | Thing and Profile root overlays covered the tab bar. The Files badge showed a real count and a signed image opened in Chrome. List pace tint filled its track, sampled member identity resolved, Shared Files opened from Chat and returned, and a custom-scheme Lists link worked | Native file preview, HTTPS link verification and mutation/call acceptance. A Bucket showed 10 Things in the overview and 0 of 9 sorted in detail on that build |
| 4 November, APK installed at 00:43:11 IST · running build inspected on Pixel | Slow Court drag failed where a quick flick advanced. Decorative tick and blank description space were visible. Magic Box attach did nothing, Add Things showed a snackbar, and audio/video opened the same call placeholder. The New List snackbar persisted into Lists and covered the composer | No live audio/video session, upload, List creation or message send was verified in that pass |
| Source inspection | 24 original interaction findings in total, including the 8 device findings above, plus one subsequent cross-screen snackbar finding. The latter affects 19 direct call sites in 12 files. Source addresses the invite root overlay, composite chat pagination and the history reload race. Bucket progress text uses the server total where available, while percent and bar still need the same denominator | Regressions and the remaining backend and device checks below. A source fix requires confirmation on the reviewed APK |
| Historical verification | 179 existing Flutter/package tests and workspace analysis passed before the 3 November build. Web worktree inspected at HEAD `9a49559e` with local changes. Mobile tree had no commit at review time | Record exact source snapshots and feature flags for the next build and run the full suite again |

Use these scope labels on every implementation item.

- **Web parity** — Same action, permissions, persistence, resulting state and recovery for the same user and enabled flags. Use Figma for mobile layout and native conventions for keyboard, permissions and platform call lifecycle.
- **Figma scope** — 25 screen references including variants, and eight section headings. Use the matrix below as the mobile visual contract. Explicit chat requests for compact cards, richer previews, interactive motion and new feedback extend the reference states. For screens without a supplied frame, use the established mobile components and record the new state for design review.
- **Design-led additions** — Figma-only or newer mobile requests need a real contract and tests. Examples include the separate Commenter role, new file preview formats and any voice note/reaction controls missing from the enabled web baseline. The user asked to carry the Figma affordances through to a working experience. Give unsupported options a dependency and delivery task rather than a decorative state.
- **Gated** — Designs, QA and Code Activity are tracked under the web’s paused List secondary-section gate. The release ledger uses the flags in the target web deployment. Include these workspaces in parity as soon as the corresponding web features are enabled.
- **Release assumptions** — Pixel is the first acceptance device. An iPhone, staging users, configured push, verified app links and TURN relay are implementation prerequisites. Verify their availability early. Use existing test or seeded data for writes and calls. Keep the current phone session intact during exploratory checks.

## Delivery sequence

The columns below define the order and what must be demonstrable at each checkpoint. Calls start early because media, staging and platform setup can be validated independently of the Court UI.

| Checkpoint | Work packages | Demo and exit condition |
|---|---|---|
| A · Pin a comparable build | WP01 | Capture build IDs, web flags, accounts and role fixtures. Establish baseline screenshots for every supplied screen and confirm staging API, Realtime, storage and call credentials |
| B · Fix the everyday feel | WP02, WP03, WP10 | Court passes slow/fast and reversible gestures, card layout compacts to content, previews and counts read real data, and route-scoped feedback clears correctly. New List no longer shows the migrating snackbar |
| C · Restore web collaboration | WP04, WP05, WP06 | Demonstrate one end-to-end path for Coey → saved Thing, List creation/import with partial retry, Bucket progress parity, and chat/media in both directions |
| D · Make calling real | WP07, then the push and settings work in WP08 | Foreground web↔mobile voice and video first. Then incoming/background rings, real device controls, recovery, history, meetings, screen share and other call collaboration |
| E · Close account and release flows | WP08, WP09 | Profile, notifications, links and guest flows use the correct account and persist. Match the enabled web flag set and sign off Figma, accessibility, regression and cross-client evidence |

**Start here** — WP01 establishes the build. Then prototype the WP02 stack, validate a real WP07 media call with staging users, and fix route-owned feedback in WP10. Finish the New List picker and save handoff together in WP05 and WP10. Shared preview code from WP03 enables several later surfaces.

## Review focus

- A request can save successfully and lose its response. Retrying uses the same operation identity or resumes the failed sub-step. Verify with WP03–WP07 and WP10.
- A user can switch workspaces, accounts or routes while work is in flight. Late results update only their owning operation, account and destination. Verify with WP01, WP04, WP06, WP08 and WP10.
- A Thing can belong to both a linked List and the same Bucket directly. Progress deduplicates eligible Things and uses one count pair in every surface. Verify with WP05.
- A device can ring over push and Realtime, or accept as the caller cancels. Resolve one session outcome, clean up media, and close stale invitations. Verify with WP07.
- Gestures, file previews and inline feedback must work with reduced motion, large text, keyboard open and screen-reader focus. Verify with WP02, WP03, WP09 and WP10.

## Web-to-mobile scope and gap register

| Surface | Flutter baseline and gap | Work packages |
|---|---|---|
| Welcome, auth and onboarding | Sign-in and authenticated routing exist. Welcome/onboarding flow, first-run completion and return-to-target need verification against web | WP01 |
| Shell and personal workspace | Core tabs, Work/Home context plumbing, connectivity and presence exist. Match context visibility/defaults and routing. Add notification entry, global capture and shared link actions | WP01, WP04, WP08 |
| Court | Lanes, private placement, snooze and baseline stack exist. Vertical motion, descriptive swipe feedback, card metadata/preview, wired overflow, Bucket placement, receipt/undo and action consistency are incomplete | WP02, WP03 |
| With Others | A list and Waiting/Moving/Attention grouping exist. Align default Figma view, assignee/status grouping, counts, membership metadata, permitted actions and return position | WP02, WP03 |
| Thing | Tabs for details/files/comments/activity exist. Fill in structured description, title/date/importance edits, reassign/cancel/reopen, permission-based controls, real overflow, star, references, comment mentions/attachments, link preview and in-app files | WP03 |
| Magic Box and Coey | Direct capture and a low-level assistant stream client exist. Missing user-facing conversational mode, persisted turns/drafts, context/results, review/confirm, attachments, voice and end-to-end feedback | WP04 |
| Catch Up, Morning Brief and Doorman | No corresponding Flutter feature entry points found. Web has Catch Up, brief scheduling/receipts and Doorman ghost/history controls under their respective settings and flags | WP04, WP08 |
| Nudges | Native queue and Thing entry exist. Verify parity for individual/batch actions, reason, cooldown, eligibility, reminder delivery, history and Coey escalation paths exposed by web | WP04 |
| Lists | Index, Things/Chat/Team and create exist. Partial filtering and search. Missing or incomplete creation access, Add Things/import, header actions, cover/description, share and member-role management. Invite root overlay is fixed in current source | WP05 |
| Buckets | Index, create and detail are present. Progress text now prefers server totals in current source. Bar and percent still divide by direct Things. Cover/description are local. Complete notes, pin, rename, add/remove/share where exposed, sorting and private access | WP05 |
| Team and contacts | Team index and basic conversation surfaces exist. Reconcile web Contacts directory, connection requests, accept/decline, block rules, connect links and new DM/group creation or management action by action | WP06 |
| Chat | Basic text/history exists. Complete server search, pins, mentions, Thing references, media uploads/opening and list/team consistency. Current source has composite pagination. Verify delivery failures and user-level read behavior | WP06 |
| Shared files | Route and file list exist. Upload, folder navigation/creation, download/open, pin, rename and deletion incomplete. Combine managed files and chat attachment history as web does | WP03, WP06 |
| Calls and meetings | Mobile screen stays Connecting. Mute and speaker change local UI only. Build real voice/video for DM, Group and List, ringing, history and scheduled meetings, then presentation and collaboration tools | WP07 |
| Profile, preferences and activity | Profile shell exists. Close web gaps for avatar/profile/cover editing, activity/Trophy and Solved Things, working hours/holidays, Coey presence, notification controls, theme/reduced motion, privacy, integrations and logged-in devices. Match web persistence for each preference | WP08 |
| Notifications | API plumbing exists. Complete inbox, assignment alerts, badge/read state, registration and notification tap routing | WP08 |
| Deep links, Connect and Bridge | Custom scheme worked on Pixel. HTTPS app-link host was unverified, Connect routes to Team, and Bridge launches browser. Implement authenticated return routing and a native Bridge using token-scoped view/actions and comments | WP01, WP06, WP08 |
| Paused List sections | Designs, QA and Code Activity have web implementations behind an off gate. Track Designs library/folders/viewer and Thing links, QA cases/import/runs/results/defects/evidence/access/history, Code Activity GitHub connection/feed/diffs/checks/deployments/draft review for gate-aligned rollout | WP09 |
| Figma-only or unproven | Commenter capability, arbitrary email invite entry in the List flow, standalone mobile profile rows like Plan & Billing, chat voice notes/reactions and inactive group settings need separate coverage where web lacks or hides the equivalent. Distinguish account-level invitations from invitations to a particular List | WP05, WP06, WP08, WP09 |

The earlier history refresh race and chat timestamp tie are addressed in current source. Include regression coverage at sign-off. Card and sheet badge freshness still needs a shared invalidation path.

## Pixel and source interaction findings

| ID | Surface | Evidence | What breaks the interaction |
|---|---|---|---|
| 01 | Court | Pixel | A slow upward drag did nothing. A quick flick advanced from card 1 to card 2. The gesture tracks vertical release velocity rather than the displacement and positions of the stacked cards. |
| 02 | Court | Pixel | The green task check appeared next to “Waiting for catch.” It reads like completion even when the card is still open. |
| 03 | Court | Pixel | A title-only card left a blank area above its status and actions. The card still reserves the description height. |
| 04 | Court | Source | Right swipe always invokes Sort while the visible button can say Catch. The reveal uses a generic check instead of explaining which action will fire. |
| 05 | Court | Source | Front cards lack a comment count, file preview and Bucket membership. List metadata exists where supplied, but the row gives no direct way into the destination. |
| 06 | Magic Box | Pixel | The visible attachment icon opened nothing on Lists. |
| 07 | Magic Box | Pixel | Focus raised a single-line text field above the keyboard. The prompt promises Ask Coey, but the focused surface offers no visible choice between asking and creating. |
| 08 | Magic Box | Source | The shared composer clears text before the asynchronous result. A failed create can lose the exact draft the user was editing. |
| 09 | Magic Box | Source | Court submits direct creation. If the Thing is absent from the refreshed personal lanes, the receipt falls back to “Thing created” without a destination. There is no native Coey turn/review handoff. |
| 10 | New List | Pixel | Add Things displayed a notice that it was available after creation. It did not open a picker or carry selected items forward. |
| 11 | New List | Source | Add from Another List goes through the same informational callback, with no source List or item selection. |
| 12 | New List | Source | Collaboration and View Only look selectable and already animate their selected border. The create request omits the choice and the handoff lacks a review of what was saved or which items were added. |
| 13 | Calls | Pixel | Audio and video both opened the same “Connecting…” view. It gave no distinct audio/video setup or progression. |
| 14 | Calls | Pixel | The connecting screen already showed two member tiles with microphone badges. The source populates that grid from conversation membership, so its layout can imply those people are already on the call. |
| 15 | Calls | Source | Mute and Audio toggle local flags. There is no actual device-route acknowledgement, camera preview/first frame, or recovery state for denied permission or lost media. |
| 16 | Calls | Source | Invite, group and overflow affordances lack connected call actions. Back and Leave both just navigate, with no distinct minimize or end behavior. |
| 17 | Thing detail | Source | The Files tab launches an external app. A card or file row cannot expand into an in-app viewer and return to the same record and scroll position. |
| 18 | Chat | Source | Text already has pending/sent/failed states. The attachment affordance is disconnected and the conversation does not pass the file-open callback to its message rows. There is no attachment-to-bubble handoff. |
| 19 | Shared Files | Source | Upload, folder creation and row actions lack handlers. The file view cannot show an actual upload, retry or folder drill-in. |
| 20 | Buckets | Source | Creation cover and description are device-local, and the privacy control is fixed. The cover preview has no server-backed confirmation on another device. |
| 21 | Bucket detail | Source | The progress label can use a server total while the bar and percentage divide by directly linked Things. Motion on the bar would emphasize inconsistent information. |
| 22 | Invites | Source | The flow closes on success and uses a snackbar. Commenter and Viewer map to the same role, so a receipt cannot truthfully distinguish what each person can do. |
| 23 | Nudges | Source | Success and error report through snackbars. The row lacks an in-place receipt showing who was nudged and when it will become eligible again. |
| 24 | Profile | Source | Settings rows fall through to “Coming soon.” The interaction has no meaningful pending/saved/failed states for the web preferences users expect to change. |
| 25 | Shared feedback | Pixel | The full-width New List snackbar survived navigation and covered the Lists composer. WP10 handles route ownership, placement and the migration of the 19 direct call sites. |

## Implementation work packages

Use the source paths below as starting points. Mobile app paths are relative to `apps/katalist` and shared package paths are relative to the Flutter repository root. The web paths are relative to `KatalistWeb_dev`.

**How to execute a package** — Pin its contract and capture the failing or incomplete state. Add a focused regression test where the existing suite cannot exercise the gap. Implement the smallest complete slice, run its focused checks, and demonstrate the corresponding V-series scenario. Keep backend changes additive for existing web callers. A checklist item closes when the behavior, visual evidence and applicable cross-client write all agree.

### Shared data and behavior contracts

| Contract | Owner | Key requirement |
|---|---|---|
| Thing card summary | WP03 | A bounded read of allowed IDs returns excerpt, actual counts, preview descriptor and visible List/Bucket membership. Distinguish unknown from zero. Realtime and local mutations invalidate the same summary |
| Draft and capture | WP04 | Account, workspace and destination scope the draft and every asynchronous result. Preserve input, turns, selected files and an operation identity until success is confirmed |
| List creation and import | WP05 | Return a saved List ID and per-item outcomes. Retry uses the same operation identity where supported and resumes failed items. Role selection represents actual capabilities |
| Bucket progress | WP05 | One permission-filtered completed/total pair, calculated from deduplicated direct and linked-List Things. Every label and progress fill consumes that same pair |
| Chat and files | WP06 | Stable message IDs, bounded history with a timestamp and ID cursor, per-file retry, signed access, and identity-scoped cache cleanup |
| Call session | WP07 | Separate invite attempt, authorization, signaling and actual media state. Model ringing, connecting, live, reconnecting and ended from real events. Ring identity, expiry and deduplication work across devices and delivery channels |
| Operation feedback | WP10 | Keyed by route and operation. State identifies pending, success, partial success or failure, with an explicit eligible recovery action and safe dismissal behavior |

### WP01 · Pin the baseline and close navigation gaps

**Files** — Web `src/routes/{auth,welcome,onboarding,__root}.tsx` and the installed navigation under `src/components/layout`. Flutter `lib/app/{router,deep_links,deep_link_screens,providers,home_shell}.dart`, `lib/features/auth`, and platform association manifests. Flutter file paths in this plan are relative to `apps/katalist` unless prefixed with `packages/`.

- [ ] Freeze web/mobile source inputs and prepare seeded staging accounts for owner, collaborator, view-only, connected contact, blocked contact and guest. Record flags, verified app link domains and fixture IDs. Verify staging has working authenticated API, Realtime, Storage and push configuration.
- [ ] Inventory every visible route, action and menu using the same roles and flags on both clients. Log web route/control, role, expected write/read, mobile entry point, task owner, and evidence. Reconcile the [Figma acceptance matrix](#figma-acceptance-matrix) with this ledger and attach screenshots to each unique mobile state.
- [ ] Map web welcome, sign-in/OTP and onboarding transitions to Flutter. Retain the intended route across sign-in and preserve a tab's navigation state when dismissing root sheets. Align authenticated context switches and session expiration handling.
- [ ] Verify Android App Links and iOS Universal Links on the real environment host and signing identities. Test Thing, List, Bucket, Chat, Connect and Bridge links when warm, cold and signed out, with access revoked and while switching accounts. Require a recoverable unavailable state with the correct back destination.

**Exit evidence — V01, V14 and V15.** Build identity, route inventory and staging fixtures can be reproduced by a second engineer.

### WP02 · Make Court feel like a physical stack

**Files** — Flutter `lib/features/court/court_screen.dart`, `widgets/card_stack.dart`, `court_controller.dart`, `with_others_screen.dart`; shared design tokens in `packages/kt_design_system`. Web motion and action art in `src/features/court/{CourtLaneStack,ThingStackCard}.tsx` and `src/assets/court-actions`.

#### Gesture and response spec

| Input | Response during gesture | Commit or return |
|---|---|---|
| Drag up | Foreground card follows the finger. Next card rises from its visible position, grows to foreground size and gains contrast. Third card moves into second position | Commit advances once when the outgoing card clears the stack. A short drag springs all layers back |
| Drag down | Previous card returns from above as the current card settles into the layer below | Commit restores previous card and its identity. At either end show light resistance and a first/last indicator, without wrapping |
| Drag right | Reveal the relevant action illustration and label behind the foreground. Progress follows the drag. Show “Release to catch” or “Release to sort” according to the same eligibility used by the primary button | Threshold feedback once per gesture. Execute the same action as the button. Confirm after success, restore on failure, offer Undo only where the backend action has a valid reversal |
| Drag left | Reveal snooze artwork and “Release to snooze” when armed | Open duration selection. Confirm only after a duration is applied. Dismissal restores the same card and selection |
| Tap, overflow or long press | Press response on the touched control. Keep card body, metadata and overflow separate. Long press starts Bucket drag only if eligible | Tap opens Thing detail, Files, Comments, List or Bucket as labeled. Overflow exposes the same allowed actions without requiring a gesture |
| Request in flight, error or retry | Show the pending state at the action origin. Keep the card or draft identifiable | One write per commit, a brief success receipt, and a contextual retry or restore on failure |

- [ ] Build one gesture state keyed by Thing ID with idle/dragging/settling/pending phases. Lock the dominant axis after touch slop. Require distance or velocity in the same direction, with a minimum displacement for a fling. Support dragging slowly, reversing direction, pointer cancellation and a new Realtime order during the drag. Start timing at roughly 180–240 ms settle and tune on the Pixel. Respect OS motion and haptic settings.
- [ ] Add a gesture parity test that samples midway through each vertical swipe and asserts both visible card positions. Exercise slow up/down, quick fling, diagonal drag, boundary, canceled drag, one-card and empty stacks, lane change, nested taps, rapid double swipe, delayed request and rejected write. Assert right swipe and button resolve the same action for uncaught and caught Things. In the audited source the swipe always sorts while the button can Catch.
- [ ] Remove the generic green tick tile. It is static task artwork in the current build, which makes it easy to read as completion. Use relevant Figma artwork where the card has such a visual, or an attachment preview when available. Reserve a green check for a labeled action or the actual Sorted state.
- [ ] Let the body size to content, with the Figma card as the full-content baseline. Omit an empty description block and tighten a one-line description. Recompute exposed deck geometry from the card height. Maintain the title, status and action hierarchy. Use a wrapping metadata row with readable labels at larger text sizes.
- [ ] On each eligible card show comment count, attachment count, a List folder chip, and a distinct Bucket chip with the name or a compact overflow count. Tap comments and files into their matching Thing tabs. Tap the membership chip to open or select an accessible parent. A missing count has a loading/unknown state until resolved. Use the same membership rule and labels on Court and With Others.
- [ ] Make interaction feedback consistent outside Court. Apply the same pending/success/failure pattern to toss receipts, invite, chat send, file upload, save settings, and accepting or declining calls. Preserve input and scroll position on recoverable failure. Keep feedback near the initiating control and announce meaningful state changes via accessibility semantics.

**Exit evidence — V03 and V14.** Physical Pixel footage shows both cards moving through an intentional slow swipe, with short-card and reduced-motion evidence.

### WP03 · Share Thing actions, metadata and preview across screens

**Files** — Flutter `lib/features/court/{court_providers,thing_detail_sheet,thing_details_panels}.dart`, `packages/kt_api/lib/src/{things_api,thing_details_api}.dart`, shared file preview UI and Realtime invalidation. Web `src/features/things/{ThingDetailContent,PDFViewer}.tsx`, `description/`, `attachments.ts`, `rpc.ts`, `src/features/thing-references`.

- [ ] Add one permission-filtered card-summary read for a bounded set of visible Thing IDs. Its contract carries Thing ID, description excerpt, total comments, optional unread comments, completed attachment count, preview descriptor, and visible List/Bucket IDs and display names. Reuse backend reads first. If a new aggregate is needed, test access to each returned field under the requesting identity. Invalidate by Thing ID after local writes, relevant Realtime changes, reconnect and permission changes. Test that Court and the open sheet converge after a second client posts a comment.
- [ ] Add a small preview tile that can show image, first PDF page, first readable DOC/DOCX page, and a small grid from the first visible XLS/XLSX sheet, where the validated renderer supports those formats. For other, malformed or protected types show extension and filename with an open/download action. Show one thumbnail and a remaining-file count. Test image orientation, PDF paging, spreadsheet/formula safety, oversized files, offline and expired URLs.
- [ ] Reuse one in-app viewer for Court, Thing Files, Chat, Shared Files, Bucket Notes and call documents. Generate or render thumbnails lazily for visible cards, with bounded memory, scoped cache keys and signed access. Use a sandboxed conversion path when on-device rendering is unsuitable. Purge private thumbnails and signed URLs after access or account changes. Keep type metadata usable when a thumbnail cannot render.
- [ ] Use shared capability-driven controls for catch/acknowledge, status transitions, owner importance, private pace and lane, due date/date-only, snooze, assign/reassign, sort, cancel/reopen, sharing/references and applicable shred/restore. Match web-local star behavior for parity and separately track cross-device star syncing if required. Implement rich-description round trip and the web's improve-description flow. Exercise owner, assignee, collaborator, view-only and revoked access with cross-client assertions.
- [ ] Reuse the web attachment reserve/upload/complete flow and abandonment handling where applicable. Wire mobile upload, progress, cancel, retry, signed open and the same file restrictions. Add mentions, file attachments, Thing references and link previews to discussions where supported. Keep activity and comment history paginated and refresh a page after changes that arrive while it is loading. Test an interrupted upload and a permissions loss while composing.

**Exit evidence — V02 and V04.** A permitted cross-client edit or comment refreshes the mobile surface and the native viewer preserves context.

### WP04 · Bring Coey, Catch Up and Nudges to mobile

**Files** — Mobile Court, Lists, With Others and Nudges composers, plus a native Coey surface using `packages/kt_api/lib/src/coey_api.dart`. Web `GlobalMagicBoxHost.tsx`, `MagicBoxAssistant.tsx`, `src/features/court/{assistant,conversation,coey}`, `src/features/{catchup,doorman,nudges}`, `src/routes/api/{assistant,coey}`.

- [ ] Implement shared capture entry points for direct toss and Ask Coey. Preserve context, text, attachment drafts, turn history and ability to resume across tabs or app backgrounding. Match the current web conversation, prepare-thought and capabilities contracts and update the typed SSE adapter for streamed events and cancellation.
- [ ] Port clarification, file/reference-image inputs, results and record links, review/confirm before mutation, and toss receipts. Verify the same retry does not create a second Thing. Add the web voice flow and clearly handle mic denial, cancellation and interruptions.
- [ ] Port Catch Up with item actions and return position. Add Morning Brief content, eligibility, schedule and receipts, and Doorman resurfacing/dismissal under their existing settings. Verify context and time-zone boundaries.
- [ ] Audit individual/batch Nudge entry points and port reachable web options. Match reason, cooldown, permission checks and notification history. Verify an expired action refreshes eligibility and a failed action keeps the draft. Test with outbound delivery enabled only for the staging recipients.

**Exit evidence — V05.** A real Coey turn can become one saved Thing and a failed write leaves a recoverable draft.

### WP05 · Complete Lists, invites and Buckets

**Files** — Mobile `lib/features/{lists,buckets}`, `packages/kt_api/lib/src/{collections_api,lists_extra_api,bucket_stats_api}.dart`. Web List index/detail and invite/member components, Bucket index/detail and `src/features/buckets`.

- [ ] Complete the reachable web List creation, cover/description, member actions, detail filters, share link and header menu. Complete the Figma Add Things and Add from Another List paths as their own acceptance cases. Resolve and test whether each action attaches a reference or creates a copy, with permission checks on both Lists.
- [ ] Wire member add, change role and removal with web permission checks. Keep the fixed root invite overlay and verify keyboard and backdrop behavior on device. Support the actual invitation paths per role. If Figma's third role is in the release, define a backend Commenter role or capability with separate View/Edit/Comment tests across both clients. The current Flutter labels map Commenter and Viewer to the same role.
- [ ] Derive Bucket count text, percentage and fill from one completed/total pair. Current source mixes server progress text with a direct-Thing denominator for the bar and percentage. Test empty, linked-List-only, direct-plus-linked with deduplication, all sorted and 10 total/3 sorted with nine direct Things. Search must leave the overall total consistent with the overview.
- [ ] Add the Bucket actions that web exposes, including linking/removing Things and Lists, pin, rename, delete and notes with files/references. Implement Court-to-Bucket long-press drop plus an accessible action menu. Give Figma Bucket metadata a shared storage contract where no existing server field is available. Test that creation, cover/description and notes reappear on another device and that unauthorized records stay hidden.

**Exit evidence — V06 and V07.** The same saved List, roles, imported records and Bucket progress are visible on both clients.

### WP06 · Complete Team, chat and Shared Files

**Files** — Mobile `lib/features/team`, `packages/kt_api/lib/src/{team_api,collections_api}.dart`. Web `src/features/hub/components/{ContactsDialog,NewGroupDialog,ConversationWorkspace,HubFilesPanel}.tsx`, `src/features/hub/use-contacts.ts`, `src/features/lists/ListChatPanel.tsx`, `src/features/lists/use-list-messages.ts`, and `/api/hub/notify-message`.

- [ ] Match Contacts search, request/link, accept/decline and block flows, conversation creation, group membership and the Group/contact actions actually exposed by web. Give the remaining supplied Figma Group settings working backend capabilities before making them actionable. Apply membership revocation to visible data, subscriptions, search and media.
- [ ] Reuse one mobile composer/message pipeline for Team and List chat, including pending/sent/retry, attachments, mentions, Thing references, pin/unpin, history search with result jump, and the same read/unread semantics as web. Compare local versus server read cursors and verify cross-device behavior. Use the existing composite `(created_at,id)` cursor and regression-test a full page with tied timestamps plus a Realtime insert.
- [ ] Add the chat voice note recorder/playback and emoji/reaction controls from the supplied Conversation designs as a separate contract check and implementation. Verify interruption, permission denial, duplicate reaction toggles and consistent web/mobile display of those records where enabled.
- [ ] Complete Shared Files navigation, folder creation, upload/open/download, pin/unpin, rename/delete, and combined chat attachment history. Apply file preview from Task 3 and test protected files, stale access, retries and navigation back into the same conversation.

**Exit evidence — V08.** Two users exchange text and a file across web and Flutter, with a passing failure/retry case.

### WP07 · Ship interoperable audio and video calls

**Files** — Mobile `lib/features/team/{call_state,call_screen}.dart`, routing and an app-session call coordinator, `packages/kt_api` signaling/push clients, Android/iOS platform integration. Web `src/features/calls/{call-room,call-lobby,use-list-call}.ts`, `ListCallPanel.tsx`, `AnnotateCanvas.tsx`, `src/routes/api/calls/ring.ts` and the authenticated calls migrations.

- [ ] Implement foreground interoperability first. Replace the current `CallEngine` stub with a Flutter WebRTC adapter that joins the same room used by web. Use `POST /api/calls/ring`, authorized `call_rings` and `call_signals`, and the room presence/control protocol. Carry audio/video intent from every entry point. Support real tracks, participant state, mute, audio route, camera toggle/switch, answer/decline, leave and explicit call failures. Derive participants from the session instead of the conversation membership list. Test Pixel ↔ web in both directions for DM, Group and List.
- [ ] Match server authorization for membership, blocked users and connected DMs. Extend the ring contract with a stable attempt/session identifier where needed for expiry, deduplication across push/Realtime and multi-device answer. Test simultaneous calls, duplicate push, stale accept and revoked or blocked participants. Confirm tracks and listeners are released on every exit.
- [ ] Verify staging TURN relay on cellular and a separate Wi-Fi/NAT, including forced relay and network switching. Resolve expiring TURN credentials server-side for authorized users. Show connecting/reconnecting and a recoverable error. Test joining late, interrupted permissions, remote camera/mic changes and Bluetooth/headset changes.
- [ ] Deliver background/locked-screen rings and ongoing call controls. Use platform-specific registration/delivery with FCM on Android and PushKit/CallKit for iOS VoIP. Route Android calls through the platform call/notification lifecycle with the required foreground service handling. Verify foreground/background/OS-terminated behavior and explicitly document user force-stop and notification-permission limits by platform. [Android Core-Telecom](https://developer.android.com/develop/connectivity/telecom/voip-app/telecom) · [Apple VoIP notifications](https://developer.apple.com/documentation/pushkit/responding-to-voip-notifications-from-pushkit)
- [ ] Add paginated call history, missed states and scheduled List meeting entry/reminder/join flows. Match web call invite/room behavior and include Calls tabs in Team and Shared Files.
- [ ] Close collaboration parity for participant layout, screen-share send/receive, whiteboard and annotations, shared PDF/image/Office documents with page sync, reactions/raised hands and in-call chat/files where exposed. Use platform capture with system consent. Test present/stop/return to camera, remote annotation/page changes and membership revocation mid-session. [Android foreground service and screen capture requirements](https://developer.android.com/develop/background-work/services/fgs/service-types)

**Exit evidence — V09–V11.** Record audible media, rendered video, rings and lifecycle events on the target physical devices and browser.

### WP08 · Complete Profile, notifications and guest flows

**Files** — Mobile `lib/features/profile`, notification routing and registration, `profile_api.dart`, `profile_extras_api.dart`. Web `src/routes/me.tsx`, `src/features/{me,notifications,push}`, `src/routes/bridge.$token.tsx` and public Bridge API.

- [ ] Port profile/cover editing, account details, Trophy and Solved Things, working time, leave/holidays, Coey settings, appearance/reduced motion, privacy, integrations and logged-in-device actions. Include the Recently Shredded history and restore entry point. Map which preferences are user-synced versus device-local. For Figma-only settings, record their actual product destination and behavior in the ledger.
- [ ] Wire notifications inbox, read/mark-all, assignment alerts, badges, permission prompts, push token lifecycle and deep-link targets. Test notification received while signed out, stale targets and account switching with two devices. Use user-scoped cached data and revoke prior user tokens on sign-out.
- [ ] Port Bridge token redemption, scoped Thing view, allowed status changes and comments. Follow expiry and actor scope on the server. Test stale links, revoked token, unauthorized writes and retry idempotency.

**Exit evidence — V12.** Notifications, profile preferences, account boundaries and guest scope pass against staging.

### WP09 · Finish design QA and verify release parity

- [ ] Build and install the reviewed source snapshot as `com.empover.katalist.dev`. Record package, build time, source snapshot, backend URL class and test accounts. Run workspace analysis and all package/app suites from `katalist_mobile`. Capture fresh Android and iOS screenshots with fixed test data and compare to Figma. Keep the prior 179-test result as historical evidence.
- [ ] Check color, spacing, typography, icon assets, clipping, safe areas, keyboard, text scaling, TalkBack/VoiceOver, reduced motion, and loading/empty/error/permission states across the 25 frame references and their variants. Capture stack animation on physical hardware, inspect at slow playback, and check frame timing with previews loaded.
- [ ] Sign off each ledger row on a physical phone and web using the same seeded records. Exercise writes in both directions and verify after reload and reconnect. Keep test evidence for large content, failed uploads, expired links, account transitions, chat pagination, and voice/video over Wi-Fi and cellular. Capture separate evidence for media, ring delivery, and call lifecycle.
- [ ] When the web's secondary sections are enabled in the target environment, add the corresponding mobile List tabs with identical flags and role gates. Verify Designs folder/file/link operations, QA test lifecycle and secret-access rules, and Code Activity consent, repo scope, diff/check views and explicit review confirmation. Keep release status tied to the feature flags actually in use.
- [ ] Treat a feature as closed when the same eligible user can complete the same outcome on both clients, and the corresponding mobile frame/state passes visual review. Record missing, partial, passed, design-only and gated rows separately.

**Exit evidence — V14 and V15.** Every enabled ledger row and supplied Figma screen has evidence or an explicitly tracked release blocker.

### WP10 · Replace generic snackbars with contextual feedback

**Files** — Flutter `lib/features/lists/{new_list_screen,list_detail_screen,lists_screen,invite_sheet}.dart`, `lib/features/court/{court_screen,widgets/court_widgets}.dart`, `lib/features/{nudges,buckets,team,profile}`, `lib/app/{home_shell,deep_link_screens}.dart`, and `packages/kt_design_system` for the shared fallback surface.

- [ ] Reproduce the New List message covering the Lists composer after Back. Add a widget regression test with a root route and nested tabs. Assert a route-owned message clears on pop, including when the keyboard or a sheet is open.
- [ ] Scope feedback to the owning operation and migrate the 19 direct calls using the [feedback migration table](#snackbar-and-feedback-migration). Use local status when the originating control is present. Add the real Add Things and Import pickers through WP05.
- [ ] Preserve functional actions during migration. In particular, retain the Snooze wake time and working Undo, show failure and Retry for a rejected Undo, and keep partial upload/import outcomes visible on the affected record.
- [ ] Verify rapid repeated actions, safe-area placement, long text, screen-reader announcements and reduced motion on Pixel.

**Exit evidence — V13.** No old New List message covers the composer after navigation. Required recovery actions remain reachable and their state agrees with the server.

## Motion and interaction design

Use existing Flutter `KtMotion.fast` (120 ms), `base` (200 ms) and `page` (280 ms), with `KtMotion.standard` (ease-out cubic) for settles. Input, focus and async work start immediately. Animate only the local object that changed. Reduce motion to immediate placement and explicit labels using the existing theme setting. Use one optional selection haptic at a deliberate threshold, with no repeated buzz as a finger hovers there. Keep TalkBack/VoiceOver announcements tied to outcomes and keep a button equivalent for every gesture. Durations and offsets are proposed starting values for Pixel tuning.

### 1. Magic Box — the composer becomes the conversation

**Purpose and frequency** — Spatial continuity and feedback, many times a day. Keep focus immediate.

- **Focus.** Bring the composer above the keyboard with the system inset. The same input stays under the finger. Give Coey a single 120 ms opacity change on entering Ask mode. Show clear actions for **Ask Coey** and **Toss a Thing** beside a destination chip such as **Work · Design List**. Preserve the caret, draft and files when switching modes.
- **Attach.** Photo, camera and Files open the platform pickers. On return, bring a small thumbnail into its exact chip slot with a 4 dp upward settle over 120 ms. Keep filename, progress, remove and retry next to the file. The attachment appears only after a selection.
- **Ask.** The submitted text stays in view and becomes the first turn in an expanded composer panel, using 200 ms from the composer edge. Coey responds with actual milestones such as **Reading 2 files** or **Checking this List** when the backend emits those states. Stream readable text in place. Clarification appears in the same thread. Stop retains the partial response and draft. Retry stays on the same turn and preserves sources.
- **Toss.** A proposed Thing unfolds under the answer in 200 ms. Owner, destination, pace, and attachments are editable before confirmation. On server acknowledgement, move only its small identity chip toward the visible destination by up to 12 dp over 200 ms and show **Added to Design List · View**. Off-screen destinations use the same receipt and View action while the user stays in context. Preserve the draft on failure, distinguish a saved Thing from a failed attachment, and offer retry for the failed part.
- **Acceptance.** Rapidly switch Ask/Toss, attach a PDF, stop a turn, change Lists during upload, fail the write, then retry. Confirm the original draft and destination survive and that exactly one Thing is created.

### 2. List creation — build a List that looks ready to open

**Purpose and frequency** — State indication and spatial continuity, occasional.

- **Set up.** Reuse the List icon/title in the form header as a live preview. Initials update as the name changes. A selected cover can crossfade in 120 ms. Access selection gets a 120 ms tint change and one explicit sentence, such as **New members can view Things** when that policy is supported.
- **Add Items.** Open a picker with the draft intact. Return the selected items to the section as a small stack of up to two title rows and a **+N** count. The slot settles in 200 ms. Import shows the source List and whether the operation links or copies Things before confirmation. Removing an item leaves the rest stable.
- **Create.** Keep the same button footprint as its label changes to **Creating List…**. When the server returns a real ID, carry the cover and title into the detail header over 280 ms. Display an inline summary for partial success, such as **List created · 2 items still to add**, with retry scoped to those items.
- **Acceptance.** Verify draft recovery after back, keyboard resize, picker cancel, duplicate tap, slow network and partial import failure. Confirm access and item membership on web. This pattern also applies to Bucket creation once cover persistence is wired.

### 3. Calls — let the screen tell you what the call is doing

**Purpose and frequency** — State indication and spatial continuity, occasional. Drive every transition from native call, signaling or media events.

- **Dial and ring.** Use the contact avatar as the visual anchor. One quiet 120 ms ring accent on entry, then stable labels for **Calling**, **Ringing** if confirmed, **Connecting**, and **Live**. Present incoming Answer and Decline through the native call surface when backgrounded. Show a distinct **camera off** starting state for audio.
- **Connect.** Keep participant slots stable. In video, crossfade the avatar to video in 200 ms after the first rendered frame. In audio, the avatar stays and a thin 120 ms speaking outline responds to real audio level with a brief hold to prevent flicker. Show invited people separately from joined people. Start the session timer from the connected event.
- **In call.** Mute, camera and audio route update the same control with a 120 ms tint/label change after the engine accepts the action. The selected route says **Speaker**, **Phone**, or the headset name. Reconnect holds the layout and displays a clear status and Leave action. Screen share and document presentation move the active tile into the main slot over 200 ms while the other tiles retain their order.
- **Minimize and return.** Back can shrink a supported live session to a **Call in progress** pill using a 200 ms path toward its header anchor. Tapping restores the session and controls. Leave sends the actual end/leave event and shows the outcome in the conversation. Camera denial offers **Join with audio**.
- **Acceptance.** Test audio and video in both directions between Pixel and web. Simulate permission denial, no answer, first-frame delay, Bluetooth changes, reconnection, app background and duplicate rings. Verify visual state, native state, media and history agree.

### 4. Court — give weight to the card and meaning to the reveal

**Purpose and frequency** — Spatial continuity, high frequency. Use drag-driven motion and a short settle.

- Let the current card track the finger while the next layer lifts and scales from its resting size into the foreground. On downward drag, bring the previous card back and settle the current one beneath it. Use 200 ms on commit/cancel and gentle resistance at the end of the lane. Slow and fast drags both work when intentional.
- Left exposes a clock illustration and **Release to snooze**. Right exposes the matching **Release to catch** or **Release to sort**. Tint builds with drag progress and a single optional haptic marks the threshold. Failed writes restore the same card and action.
- A compact card collapses unused space. Real file thumbnails, comment counts and List/Bucket chips occupy the available space only when relevant. Remove the decorative green tick. A List or Bucket chip leads into the named destination.
- **Acceptance.** Record the midpoint of a slow drag, reverse it, cancel it, and repeat at the lane boundary. Test that both the right swipe and button run the same permitted action, with no duplicate write.

### 5. Thing and Shared Files — follow a file into its preview

**Purpose and frequency** — Spatial continuity, recurring.

- Open the matching in-app preview from the tapped thumbnail. Use a 200 ms transform/crossfade anchored to the image or file tile. PDF uses a first-page thumbnail, a spreadsheet a miniature grid, a document a first-page excerpt when supported. Protect reading and editing by keeping viewer actions stationary. Reserve the preview slot while loading and show a file-type fallback with Open or Download if rendering fails.
- Dismiss along the same path and restore the exact tab, row and scroll position. In a nested folder, keep the parent trail and selection visible after a return. An expired signed URL refreshes in place. Revoked access immediately replaces the preview with an unavailable state.
- **Acceptance.** Open from Court, Thing, Chat and Shared Files. Test large files, password-protected files, slow preview generation and revoked access. Verify that the previous scroll anchor and focus are restored.

### 6. Chat — keep a message where it lands

**Purpose and frequency** — Feedback, high frequency. Prefer a stable bubble and one 120 ms local change.

- Add the outgoing bubble once. Change only the small status at its edge from **Sending** to the supported acknowledgement. If upload fails, the same bubble keeps its text, thumbnail and **Retry**. When reading older history, keep the viewport fixed and show **2 new messages** as a jump action. Opening a search result briefly outlines its actual bubble.
- For the Figma voice note flow, show a waveform sourced from actual audio while recording, with visible Cancel and Send. On send, the same waveform becomes the playback control. Playback speed and elapsed time stay readable. Reactions update their own chip in place.
- **Acceptance.** Verify upload failure and retry preserve the same message ID, older-history anchoring survives incoming messages, and an interrupted recording can be canceled or recovered according to what the recorder saved.

### 7. Invites, Nudges, Buckets and Profile — confirm where the action happened

**Purpose and frequency** — Feedback, occasional. Reuse one inline pattern with a 120 ms tint/opacity settle.

- Inviting a person turns the existing row into a membership receipt with the **actual role** and a route to Team. A Nudge row shows **Nudged · available again at …** only with a known server cooldown. Bucket progress changes from the same count that drives its label, with a 200 ms fill transition on a confirmed change. Profile settings show **Saving**, **Saved**, or a contextual retry beside the edited control.
- Make the action and object explicit in copy. Keep confirmations long enough to read and available through the relevant history or status. Preserve the draft and focus after error.
- **Acceptance.** Trigger success, reject the write, then revoke access on another client. Confirm each surface keeps the correct role, status, count or preference and announces it once.

### Motion deliberately kept quiet

- Tab and search input focus are immediate. They repeat frequently and need predictable keyboard behavior.
- Streaming responses and long lists use stable text positions. Per-token fades and staggered list entrances would interrupt reading.
- Calls have steady labels and stable tiles. A looping equalizer in silence or reshuffling on every speaker would misrepresent the session.

## Snackbar and feedback migration

Tapping **Add Things** in New List displayed a full-width dark snackbar above the bottom tabs. It explained that adding items was available later, even though the row looked like an active picker. The message was still visible after returning to Lists, where it covered the bottom composer. The visible bar and navigation spillover are one cross-screen finding. The missing picker was already counted in the earlier interaction audit.

Current Flutter source has **19 direct `showSnackBar` call sites in 12 files**. This is a migration inventory. The count includes shared helpers and multiple branches of a single feature.

### Replace feedback by purpose

| Area | Current pattern | Flutter target |
|---|---|---|
| New List | Add Things and Add from Another List share an informational snackbar | Open the respective picker. Stage selected Things in the form. Explain a genuine prerequisite under its own row. If the List saves and some items fail, show the exact remaining count with Retry on the destination List |
| Magic Box and Lists capture | Generic success or error snackbar, including a fallback without a destination | A receipt attached to the composer shows the saved Thing, destination and **View**. Keep the draft and any staged files on failure. Separate a failed file upload from a successful Thing save |
| Court actions | Sort confirmation, snooze with Undo, and generic failure from the shared action wrapper | Let the card transition communicate Sort. Snooze uses a short receipt beside the stack with the actual wake time and Undo. If Undo fails, retain the snoozed status and expose Retry. Keep failed actions anchored to the affected Thing |
| Nudges | Success, error and Coey availability use the same bar | Update the person’s row to show sent or cooldown state. Show a retry beside the row on failure. Route Coey through the shared composer when available |
| Invite | Success closes the sheet and shows a global snackbar | Show the confirmed membership and real role in the invite row. If returning to Team, carry the result to the member row |
| Bucket creation | A save failure appears above the bottom chrome | Show the error next to Create Bucket and retain title, description and cover selection |
| List and contact actions | Shared wrappers display operation errors as generic snackbars | Keep the failed action and retry in its section. If a direct message cannot open, keep the contact open and explain the failure by the message control |
| Deep links | Expired, unavailable or failed targets appear in temporary snackbars | Use a clear unavailable state with Back or a supported recovery action. Keep the old message scoped to its route |
| Profile | Settings placeholders show “Coming soon” | Wire the destination and provide inline saving/saved/retry feedback. Reflect actual availability in the control |
| Chat, files and calls | These need progress and lifecycle feedback as parity work lands | Keep upload errors on the attachment, send status on the bubble, and permission/reconnect states on the call surface |

### Shared fallback for short confirmations

Use the shared Flutter design system when an outcome is useful but its originating component is no longer visible. Keep the receipt compact with a warm light surface from the existing Katalist tokens, a subtle border, low elevation, one icon with a clear meaning, and one action at most. Start with 16 dp corner radius, 12 dp content padding, and at least 16 dp horizontal safe inset. Give the action a 48 dp tap target. Size to the content and allow text to wrap when space or font size requires it.

Place it above the highest active obstruction in the current route, including the keyboard, sheet or bottom controls. Give each message an owning route and operation identity. Drop route-scoped feedback when that route closes. Coalesce repeated results for one operation and keep higher-priority recovery visible. Transfer only deliberately cross-route receipts, such as a partial import summary entering the new List.

Animate a 6 dp settle and opacity over 120 ms using the existing motion tokens. Retarget from the current visual state when interrupted. Remove travel when the OS requests reduced motion. A receipt should come from a real operation result. Use a brief duration for passive success and persistent inline status for errors requiring action. Announce the outcome once through accessibility semantics. Keep the displayed action available for its supported window, including when accessibility settings extend reading time.

### How the supplied references apply

- **Impeccable animate** informed the rule that motion should explain the change or destination and survive rapid repeat, interruption, and reduced motion. Its current documentation presents animate as a command within Impeccable. [Impeccable animate](https://impeccable.style/docs/animate/)
- **Emil apple-design** informed source-anchored receipts, continuous drag response and interruptible transitions. The workspace already has the skill. [Emil’s skill](https://github.com/emilkowalski/skills/tree/main/skills/apple-design)
- **Jakub better-ui** informed the quiet surface treatment, optical icon alignment and short local transitions. The workspace already has the skill. [Jakub’s skill](https://github.com/jakubkrehel/skills/tree/main/skills/better-ui)
- **Barty-Bart motion-graphics** is a set of video-production skills. The explainer reference gives a useful way to storyboard a single object through a flow, such as List preview into List header, for the QA recording. Live Flutter transitions use the app’s existing motion system. [Motion-graphics guide](https://github.com/Barty-Bart/motion-graphics/blob/main/skills/explainer-engaging/README.md)

## Figma acceptance matrix

Compare all 25 supplied screen references using seeded fixtures. The eight heading references are retained as section labels. Group Info, Shared Files and the call reference were previously observed as flattened images, so compare their rendered appearance. Match Figma on visual hierarchy and use the interaction sections for new states requested in chat.

| Figma node | Reference | Work | Acceptance target |
|---|---|---|---|
| [247:8914](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-8914&m=dev) | Thing sheet from List | WP03, WP05 | List-origin Thing sheet opens above tabs with details/files/comments/activity and returns to the same List position. |
| [247:8377](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-8377&m=dev) | List Team | WP05, WP06 | Member identities, role labels and allowed actions. Recheck read-only versus editable states. |
| [247:7849](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-7849&m=dev) | Conversation | WP06, WP07 | Conversation, text and media bubbles, composer, actions, return path and live call entry. |
| [247:7614](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-7614&m=dev) | List Chat directory | WP05, WP06 | List Chat directory, identity, selection and conversation transition. |
| [247:6939](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-6939&m=dev) | List Things search | WP05 | List Things search, matching rows, clear, empty and return to lane selection. |
| [247:6859](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-6859&m=dev) | New List | WP05, WP10 | New List access, cover or identity, Add Items, form validation, keyboard and partial import recovery. |
| [247:6134](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-6134&m=dev) | Group info | WP06 | Group Info rendered reference. Match hierarchy and connect eligible settings and members. |
| [247:5750](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-5750&m=dev) | Thing sheet from Nudges | WP03, WP04 | Nudge-origin Thing sheet. Show appropriate actions, activity and return to the same Nudge row. |
| [247:5543](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-5543&m=dev) | Nudges | WP04, WP10 | Nudges list, eligibility/cooldown and inline receipt or retry. |
| [247:6131](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-6131&m=dev) | Shared files | WP03, WP06 | Rendered Shared Files reference. Upload, folder navigation, search, open and return to conversation. |
| [247:5370](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-5370&m=dev) | Team index | WP06 | Team index. Conversations, search/filter, identities and empty state. |
| [247:3250](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-3250&m=dev) | Nudge heading | WP04 | Section heading for Nudges. |
| [247:3786](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-3786&m=dev) | Court | WP02, WP03, WP04 | Court baseline. Validate stack geometry, controls, metadata and Magic Box. Capture the requested compact and preview variants separately. |
| [247:6044](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-6044&m=dev) | Contact profile | WP06, WP07 | Contact Profile, actual data availability, permitted messaging and working call entry. |
| [247:4500](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-4500&m=dev) | Profile sheet | WP08 | Profile root sheet, preferences, save feedback and no tab-bar bleed. |
| [247:3262](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-3262&m=dev) | Thing sheet over With Others | WP02, WP03 | With Others-origin Thing sheet, correct capabilities and return position. |
| [247:3253](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-3253&m=dev) | Profile heading | WP08 | Section heading for Profile. |
| [247:7159](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-7159&m=dev) | Bucket Thing sheet | WP03, WP05 | Bucket-origin Thing sheet, view/link/remove behavior and return position. |
| [247:6591](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-6591&m=dev) | List Things | WP05 | List Things rows, pace fill, filters and capabilities. |
| [247:4994](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-4994&m=dev) | Lists index | WP05 | Lists index and counts for owned, shared, loading and empty fixtures. |
| [247:3238](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-3238&m=dev) | Court heading | WP02, WP03, WP04 | Section heading for Court. |
| [247:3244](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-3244&m=dev) | Buckets heading | WP05 | Section heading for Buckets. |
| [247:3241](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-3241&m=dev) | Lists heading | WP05 | Section heading for Lists. |
| [247:6128](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-6128&m=dev) | Call | WP07 | Rendered call reference plus real dialing, incoming, audio, first video frame, reconnect and leave states. |
| [247:7466](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-7466&m=dev) | New Bucket | WP05, WP10 | New Bucket cover, metadata, private behavior, keyboard and persisted result. |
| [247:4143](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-4143&m=dev) | Court duplicate/variant | WP02, WP03, WP04 | Second Court reference. Compare shared screen using this frame’s actual state. |
| [247:8113](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-8113&m=dev) | Conversation duplicate/variant | WP06, WP07 | Second Conversation reference. Compare its distinct fixture and call/file entry. |
| [247:3247](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-3247&m=dev) | Team heading | WP06 | Section heading for Team. |
| [247:6137](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-6137&m=dev) | With Others | WP02, WP03 | With Others grouping, metadata, permitted actions and return position. |
| [247:8634](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-8634&m=dev) | Invite | WP05, WP10 | Invite overlay, keyboard, truthful role choices and membership receipt. |
| [247:3256](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-3256&m=dev) | Chats heading | WP06, WP07 | Section heading for Chats. |
| [247:5182](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-5182&m=dev) | Buckets index | WP05 | Buckets index. Verify cards and that count/fill agree with detail for the same fixtures. |
| [247:3259](https://www.figma.com/design/RUcAv3qUHXHCvKXNeQ707g/Untitled?node-id=247-3259&m=dev) | Team heading | WP06 | Additional section heading for Team. |

## Verification and release gates

### Regression coverage by package

| Work | Reuse these existing suites or the nearest current suite | Add targeted cases for |
|---|---|---|
| WP01, WP08 | `test/app/router_links_test.dart`, `deep_links_test.dart`, `realtime_map_test.dart`, `connection_status_test.dart` | Signed-out deferred links, old-account notifications, access revocation, cold/locked platform entry and native guest expiry |
| WP02, WP03 | `test/court/court_controller_test.dart`, `court_logic_test.dart`, `figma_geometry_test.dart`, `sheet_overlay_test.dart`, `court_golden_test.dart` | Mid-gesture positions, touch interruption, failed writes, list/bucket chip routing, batched badge invalidation and preview fallback |
| WP04 | `kt_api` stream/parser tests and the existing Nudges screens and grouping tests | Cancel/resume, context change during upload, idempotent confirm, notification consent and cooldown parity |
| WP05 | `test/lists_geometry_test.dart`, `lists_golden_test.dart`, `buckets_detail_test.dart`, and the Group C golden fixtures | Partial import with scoped retry, role enforcement, first and duplicate Bucket memberships, consistent count/fill, synchronized cover and notes |
| WP06 | `test/team/chat_screen_test.dart`, `chat_menu_test.dart`, `group_info_test.dart`, `files_call_contact_test.dart` | Tied timestamp paging with concurrent inserts, idempotent send, failed attachment retry, file and message access loss, correct return position |
| WP07 | Team call fixture coverage, then a fake engine for UI state transitions plus staging media integration tests | Ring deduplication, answer/cancel race, first frame, audio route, teardown and force-relay. Keep device evidence separate from the fake-engine tests |
| WP09, WP10 | Existing golden harnesses, root-sheet test helpers and physical Pixel captures | Figma variants and initial/settled states, nested route feedback lifetime, keyboard/safe areas, rapid feedback, failed Undo, semantics and reduced motion |

### Build the same source that is being reviewed

1. Record web revision plus local changes, mobile revision or reviewed source snapshot, build mode, APK checksum, install timestamp, app ID, SDK versions and staging environment label. Store fixture IDs and flags in the QA record. Keep credentials in existing secret management.
2. Run `dart run melos run verify` from `katalist_mobile`. Run focused package tests when a shared contract changes. For any web API or database change, run the relevant repository contract and policy tests and prove existing browser callers still work.
3. Start the web/API dev environment when the phone config targets it. Resolve USB or LAN routing from the actual dev config. The earlier USB flow used reverse forwarding on port 8080.
4. From `apps/katalist`, build and run the reviewed Android dev variant on the connected Pixel. The earlier command was `flutter run --debug --no-pub -d 46251FDJG000GD --dart-define-from-file=../../config/dev.json`. Resolve the current USB device ID with `adb devices -l` and use the exact active flavor supported by the checkout. Confirm Android reports `com.empover.katalist.dev` and the new install timestamp. Keep prior sign-in unless the test explicitly uses a disposable account.
5. For a release candidate, repeat on a release-like signed build with real HTTPS and push configuration. Run the relevant device rows on physical iOS too. Record platform-defined background and force-stop boundaries and the observed result.

### End-to-end acceptance matrix

Use staging fixtures for self-owned and assigned Things, shared and private data, direct and linked Bucket membership, several file types, and rooms for DM, Group and List calls. Pass each row with a test or screen recording and a matching backend assertion when the scenario writes.

| ID | Scenario | Pass condition |
|---|---|---|
| V01 | Install, sign-in, Work/Home and links | Correct package and account. Cold/warm link targets survive auth, respect membership and return to the correct tab. Native verified link association works on the release-like build |
| V02 | Cross-device Thing lifecycle | Create on web, Catch on Pixel, change permitted status, snooze and reopen where allowed. Web and mobile show the same shared state. Personal placement and snooze keep their intended scope. Reconnect and reload converge |
| V03 | Court motion and density | Slow up/down, fast flick, diagonal, cancel, boundary, one card and empty lane. At the midpoint the front and next card move together. Button and right swipe resolve the same action. The title-only layout compacts and metadata never overlaps |
| V04 | Thing preview and count invalidation | Image, PDF, document and spreadsheet show a real small preview where supported, with a file-type fallback elsewhere. Open and return to the same row/tab. A comment or file added on web refreshes the mobile count without reopening. Revoked access clears content |
| V05 | Magic Box lifecycle | Ask, interrupt, resume, attach, clarify, review, confirm. A lost response or retry creates one Thing. Destination receipt opens the saved result. Account/context switches isolate the draft and late async results |
| V06 | New List and invite | Stage items and access, create, import from a permitted List, simulate a partial failure and retry only failed items. Verify role and membership on web. View-only and any separately implemented Commenter role follow their actual capabilities |
| V07 | Bucket contents and progress | Verify direct-only, linked-List-only, duplicate direct/link, zero and all-sorted cases. Overview, detail count and fill match. Search does not change the Bucket total. Persist metadata and notes across clients |
| V08 | Team, chat and files | Open contacts, DM, Group and List chat. Send text and a file both directions, search/jump to a message, pin where allowed and navigate folders. Simulate a failed upload and page through equal-timestamp messages without duplicates or lost scroll position |
| V09 | Foreground calling | Pixel→web and web→Pixel for audio and video in DM, Group and List. Second mobile endpoint proves mobile↔mobile. Verify heard audio, rendered video, mute, routing, camera, membership and teardown. Capture call outcome and history |
| V10 | Background calling and recovery | Background, lock screen, supported terminated state, no answer, decline, duplicate ring, stale invitation, denied mic/camera, Bluetooth, Wi-Fi↔cellular, forced TURN, caller cancel during answer. Confirm one coherent call outcome and media teardown |
| V11 | Call collaboration | Invite an authorized participant, use call history and scheduled List meetings, share screen/doc/whiteboard in both directions where supported, test page sync and leave/rejoin. Verify permission revocation and return to camera |
| V12 | Notifications, profile and guests | Registration and tap, badge/read state, profile persistence, account switch, session revocation, guest link expiry and scoped Thing action. Verify a prior account’s notification cannot open data under a new account |
| V13 | Feedback route scope | Trigger New List feedback and go Back with the keyboard, a sheet or the tabs visible. Old feedback clears. Partial results and recoverable errors remain attached to their operation. Rapid repeated feedback does not hide an actionable failure |
| V14 | Visual and accessibility | Every target frame and overlay has a fixed fixture comparison. Add keyboard, larger text, TalkBack/VoiceOver, reduced motion, narrow width and long names. Semantics announce meaningful state changes once. Actions remain reachable |
| V15 | Feature flags and compatibility | Web and mobile ledger rows match target flags and roles. Old clients keep working after shared changes. Any paused surface has a dependency and reactivation checklist |

### Device motion QA

- Capture start, midpoint and settled frames from a slow gesture and a quick gesture. Review at reduced playback speed for jumps, duplicated text, clipping and recentering after interrupt. For calls, correlate the video transition with the first-frame event.
- Profile gesture and preview behavior together on the Pixel. Judge against the active refresh interval rather than assuming a fixed device rate. Ensure viewport scrolling and calling controls stay responsive while media or thumbnails load.
- Compare the Figma frame geometry using a matching logical viewport and representative fixture, then separately validate native status bar, safe areas and the actual Pixel viewport. Inspect flattened reference imagery by comparison against its rendered output. Review both states of shared variants.
- For a state introduced by the user, such as a title-only card with a PDF chip or a failed import receipt, capture the design-state fixture separately from the Figma source frame. Keep the approved new interaction beside the original reference in the ledger.

### Release gate

- All reachable and enabled web features have a matching mobile ledger row. A row is complete when the same role can perform the same outcome and mobile passes its visual and interaction checks.
- Every Figma screen reference is compared with its appropriate fixture and origin route. Each heading reference maps to its feature section. Shared implementations still require capture per origin where the back path or surrounding layout differs.
- Foreground and background call acceptance requires real media and ring evidence. The presence of a call button, timer or participant tile is insufficient evidence.
- Policy and data regressions pass. Cover wrong-account links, cache invalidation, revoked access, duplicate writes and lost responses. Deploy shared contracts compatibly before enabling mobile paths that depend on them. Use existing feature gates or an additive rollout for new platform flows.
- Track open evidence by name, including test IDs, blocker and owner. Release a feature when its blockers are resolved. Preserve Lovable-synced branch history.

## Source and evidence references

- [Original Pixel re-audit and 3 November deployment](</Users/nagasainathreddy/.codex/visualizations/2026/11/03/01a1a15d-4547-74a1-8ef0-05ada4cc45f4/katalist-reaudit.md>)
- [4 November interaction audit](</Users/nagasainathreddy/.codex/visualizations/2026/11/03/01a1a15d-4547-74a1-8ef0-05ada4cc45f4/katalist-mobile-interaction-audit.md>)
- [Feedback audit and call-site inventory](</Users/nagasainathreddy/.codex/visualizations/2026/11/03/01a1a15d-4547-74a1-8ef0-05ada4cc45f4/katalist-mobile-feedback-spec.md>)
- [Flutter API contract](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/docs/API_CONTRACT.md) · [Mobile architecture](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/docs/ARCHITECTURE.md) · [List secondary-section gate](/Users/nagasainathreddy/Documents/ChatGPT/KatalistWeb_dev/src/features/lists/secondary-section-gate.ts)

### Source anchors for interaction findings

- [Court gesture](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/apps/katalist/lib/features/court/widgets/card_stack.dart:94) · [Front card and metadata](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/apps/katalist/lib/features/court/court_screen.dart:409)
- [Flutter composer](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/packages/kt_design_system/lib/src/widgets/kt_composer_bar.dart:55) · [Court submission](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/apps/katalist/lib/features/court/court_screen.dart:178) · [Web draft review](/Users/nagasainathreddy/Documents/ChatGPT/KatalistWeb_dev/src/features/court/MagicBoxAssistant.tsx:551)
- [List save and placeholder](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/apps/katalist/lib/features/lists/new_list_screen.dart:48) · [List Add Items rows](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/apps/katalist/lib/features/lists/new_list_screen.dart:167)
- [Mobile call controller](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/apps/katalist/lib/features/team/call_state.dart:58) · [Call view](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/apps/katalist/lib/features/team/call_screen.dart:19) · [Web call controls and recovery](/Users/nagasainathreddy/Documents/ChatGPT/KatalistWeb_dev/src/features/calls/ListCallPanel.tsx:417)
- [Thing file open](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/apps/katalist/lib/features/court/thing_details_panels.dart:48) · [Conversation](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/apps/katalist/lib/features/team/conversation_screen.dart:65) · [Shared Files](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/apps/katalist/lib/features/team/shared_files_screen.dart)
- [Bucket cover persistence](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/apps/katalist/lib/features/buckets/new_bucket_screen.dart:16) · [Bucket progress](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/apps/katalist/lib/features/buckets/bucket_detail_screen.dart:85) · [Invite](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/apps/katalist/lib/features/lists/invite_sheet.dart:12) · [Nudges](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/apps/katalist/lib/features/nudges/nudges_screen.dart:24) · [Profile](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/apps/katalist/lib/features/profile/profile_sheet.dart:158)
