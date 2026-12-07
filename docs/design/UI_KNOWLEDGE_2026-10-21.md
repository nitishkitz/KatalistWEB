# Katalist UI knowledge reference

Captured 21 October 2026. Scope: the current desktop web UI. This is a reference for understanding and preserving the existing product, not a redesign proposal.

## Evidence and scope

- Visually explored the running local app and an isolated demo preview at 1440 × 1000, using Priya Sharma's sample account. The demo used inert database endpoints, not a live user account.
- Captured Work and Home across Court, Lists, Buckets, Nudges, Me, and Team, along with focused workspaces, dialogs, menus, entry screens, and onboarding.
- [Open the screenshot gallery](../../output/ui-knowledge-2026-10-21/index.html). Its numbered entries contain a screenshot, UI notes, and a coverage/health label. Raw captures are in the same folder.
- After the user requested desktop only, mobile exploration stopped. Early narrow-screen captures are excluded from the desktop gallery and from conclusions here.
- Supplemented the visual pass with route, component, feature-gate, and stylesheet reading. Source-only knowledge is explicitly identified below.
- No application implementation was changed. No messages, invitations, task updates, calls, uploads, or settings saves were submitted. Demo sign-in, navigation, local context switching, unsent composer text, and demo onboarding progress were used for inspection.
- This is broad coverage of the reachable desktop experience, not proof of every data-dependent state. Authentication completion, backend-connected AI responses, live calls, live device sessions, valid external Bridge/Connect links, and paused modules remain unverified visually.

## Product vocabulary and UI model

| Term | Meaning expressed by the interface |
| --- | --- |
| Thing | The individual unit of work or thought: title, description, owner, assignee, due information, files, comments, and activity. |
| Toss | Capture or hand off a Thing through Magic Box. |
| Catch | Acknowledge responsibility for a Thing. Distinct from starting or completing the work. |
| Pace | Now, Next, Later. Sender's pace and the assignee's personal pace are separate pieces of information. |
| Sorted | Work handled/completed; the corresponding primary action is Mark Sorted. |
| Court | Personal attention and work movement, grouped by pace, with work delegated to others beside it. |
| List | Shared collaboration room containing Things, conversation, members, permissions, and calls. |
| Bucket | Private focus collection of references to existing Things and Lists. Items keep their original access and location. |
| Nudge | Follow-up on a Thing waiting on somebody else. |
| Coey | Mascot and assistant presence across entry, capture, summaries, updates, and follow-ups. |
| Work / Home | Context that changes both the visible work and the visual atmosphere. |

The overall promise is “Movement, not Storage” and “Life, Sorted.” The UI emphasizes responsibility, acknowledgement, momentum, and follow-up more than generic task storage.

## Routes and navigation

| Route | Surface | Coverage |
| --- | --- | --- |
| `/` | Court stacks, focus workspace, Thing modal, Magic Box, Morning Brief | Visual |
| `/lists` | Role-grouped List directory | Visual |
| `/lists/$listId` | Focused List Things, Chat, Members & Permissions | Visual |
| `/buckets` | Bucket rail and reference table | Visual |
| `/buckets/$bucketId` | Focused Bucket Things, Lists, Notes | Visual for Things and Notes; Lists tab identified |
| `/nudges` | Follow-up groups and recent activity | Visual |
| `/me` | Profile, settings categories, solved history, Recently Shredded | Visual |
| `/team` | Conversations and Lists navigation, contacts, group creation | Visual |
| `/team/$conversationId` | Chat, Files, Call entry | Visual |
| `/welcome` | Three illustrated introduction slides | Visual |
| `/auth` | Coey gate and mobile-number sign-in; demo persona entry in demo mode | Visual entry only |
| `/onboarding` | Capture, Court/Catch, optional people discovery | All three steps visual |
| `/connect/$handle` | Shared person link and connection request states | Source only; no valid link used |
| `/bridge/$token` | Restricted external single-Thing workspace | Source only; no valid token used |

The desktop global navigation is a sticky 56px top bar: brand, Court, Lists, Buckets, Team, Nudges, Me. The active link has a violet underline with glow. On the right are the animated Catch Up capsule, Work/Home segmented control with unread badges, notification bell, and profile avatar.

Focused List and Bucket detail routes replace the global top bar with a contextual header and a Back link. Their light blue/lavender workspace canvas separates white content panels. Me and Team retain the global navigation and add their own left rail.

## Visual language and design system

### Typography

- Default app face: Poppins. Logo font token: DM Sans with Poppins fallback. Composer token: Inter unless overridden by a chosen UI font.
- Appearance offers Poppins, Roboto, Inter, San Francisco/system, Work Sans, and Mona Sans. Mona Sans is also self-hosted in `/public/fonts`.
- Dense navigation, metadata, and controls commonly use 12–14px text. Content headings are larger and heavier, with muted secondary lines below.
- Home adds Georgia/Times-style serif editorial headings to selected page introductions, while controls and work content retain the UI sans face.
- Auth has a much larger purple headline and a tightly art-directed composition.

### Color and surfaces

| Role | Current implementation/reference |
| --- | --- |
| Base canvas/card/popover | White; root background and card tokens `oklch(1 0 0)` |
| Foreground | Dark navy/near-black; token `oklch(0.22 0.02 260)` |
| Main action/selection | Violet; root primary `oklch(0.55 0.21 285)` |
| Global navigation | Pale blue-white `#f5f8fe`, selected text around `#503188` |
| Shared workspace canvas | Very pale periwinkle/blue surrounding white panels |
| Now | Red/coral lane color with pale pink background |
| Next | Bright blue with pale blue background |
| Later | Violet with pale lavender background |
| Waiting | Amber/yellow; text label supplements color |
| Under Progress | Purple or blue status treatments depending on surface |
| Sorted | Green status treatment |
| Home panels | Warm translucent cream, including `rgba(253,250,244,.78)` |

There are both shared CSS tokens and extensive feature-specific hex colors. Treat the rendered screen plus its feature stylesheet as the source of truth; a root token change does not describe every current control.

The shared radius base is 12px. Forms, popovers, cards, workspace panels, and pills use different derived radii. Elevation is generally soft: thin neutral borders, small card shadows, stronger dialog shadows, dimmed/blurred backdrops. Selection uses violet fills, outlines, underlines, or a colored leading edge depending on the component.

### Assets and motion

- Coey is a white cat in dark clothing with purple accents, used as a prominent entry illustration and smaller assistant identity.
- Brand mark is a purple square K/check-like mark; people use photo avatars or colored initials.
- Buckets use colorful illustrated three-dimensional bucket/file artwork.
- Work emphasizes utility; Home uses a sunlit cream room, curtain, plant, furniture, and shadows behind the same work structures.
- Observed motion includes the gate scene, changing Catch Up content, Morning Brief opening, dialog transitions, and focused Magic Box reveal. Bucket source implements a thumbnail-to-header flight. Appearance exposes Reduced Motion, and Coey presence has Full, Light, Quiet modes.
- Screenshots are static endpoints. The archive does not establish exact motion timing or performance.

## Screen and interaction knowledge

### 1. Entry, welcome, onboarding

Desktop auth places Coey and the large cream gate on the left/center, with the sign-in form integrated into the right wall. It includes country code, phone number, Continue, tour link, and terms/privacy text. The current local copy says a temporary code appears at the next step. OTP, verification, profile-required, expired/rejected code, and unlock choreography exist in source but were not exercised.

Welcome is a split composition: deep purple brand artwork on the left and an illustrated white panel on the right. Slides introduce movement, catch/toss/collaboration, and Lists/Buckets/Nudges. Dot controls, Skip/Back, Next/Enter, and Sign in provide the navigation.

Authenticated onboarding is much quieter: white background, logo and step count, explanatory text, violet Continue, and an explicitly illustrative Thing preview. Steps teach capture, Catch/pace/Sorted, then optional people discovery.

### 2. Court

Work Court has a filter strip and a four-part working area: Now, Next, Later, and With others. Filters include All, Due, In progress, Unread comments, and avatar chips. Search, due-first sorting, and detailed filters sit above the lanes.

Each lane has its own tint, colored icon/title, count, descriptive subtitle, position dots, and View all affordance. The leading Thing is a rich card with sender-to-assignee identity, due chip, title, List association, files/preview, Mark Sorted, and Snooze. Following Things use compact rows/cards. PDF, document, and image content have distinct previews.

With others is a resizable right panel. It switches between Status and Pace grouping. Status presents Waiting, Moving, and Attention counts, with owner avatar/name, title, due information, and Nudge per Thing. The resize separator exposes keyboard guidance in its accessibility description; actual keyboard resize was not tested.

View all opens a focused workspace: left navigation across Now/Next/Later/With Others, search and ordered Thing list, central detail, and optional file viewer. Back to stacks/Escape returns to the lane presentation.

Detailed filters include due state, acknowledgement, work status, and starred-only. Snooze offers 1 hour, 6 hours, and Next day. No action was committed.

### 3. Magic Box and assistant

Magic Box is a fixed composer near the bottom center. It shows the context-sensitive prompt, keyboard hint, file attachment, and disabled Toss until input is present. On List detail it names the destination List. Entering text focuses an elevated violet-edged box and dims the surrounding interface; Clear appears beside Toss. The exploratory text was cleared without submitting.

`Cmd/Ctrl+K` is implemented globally in the shell. Source shows an in-place composer where available and a global host on other routes. Backend-dependent assistant answers were not generated in this demo.

Source-only assistant components include clarifying choices, calculations, person/place confirmation, research answers and reference images, suggested questions, action review, conversation persistence, thought review with pace/destination, and toss receipts. These are architecture knowledge, not visually confirmed answer states.

### 4. Morning Brief / Catch Up / notifications

The Morning Brief opens as a large white rounded overlay with a leafy/light header and dimmed Court. Visible heading says Morning Digest while its accessible dialog heading is Morning Brief. Header counts summarize To catch, Stale, and Due soon. A queue of moments is on the left; selected Thing detail and actions are on the right. Previous/Next and close controls support review, and a footer records viewing progress.

The navigation capsule rotates through moments and includes a count and intensity label. In Home mode, an urgent Work Thing also appeared as a lower-right Work breakthrough Ghost Card with Switch context and Later.

The notification bell opens a right-side popover with new count, Mark all read, All/Needs attention tabs, grouped attention/update cards, unread dots, per-item actions, and View all notifications. Viewing the demo conversation cleared its conversation unread marker; no explicit notification mark-read action was taken.

### 5. Thing detail

The same core content appears in Court modal, focused Court, List detail, and Morning Brief. It includes title and creator/update metadata, owner and assignee, acknowledgement and work status, description, due date, sender/assignee pace, allowed actions, file list, Comments/Activity, Coey summary, and reply composer with mention/attachment controls.

Actions differ with the viewer's role: observed assigned-to-self detail allows personal pace and Mark Sorted; an owned Thing assigned to another person shows sender pace controls and different actions. Available menus include Reassign, Snooze, Add to Bucket, and extra actions. Due controls expose view/edit labels according to capability.

Files can open a right pane inside the detail surface. PDF preview includes filename/type/size, download, open externally, page count, page controls, and added-by metadata. The demo's Launch brief filename points to a generic sample academic PDF; do not infer document content from that fixture name. A completed PDF rendered successfully.

Comments include a generated Coey status summary and unsent reply field. Activity was opened and was empty for the selected demo item. No full populated discussion or status transition was validated.

### 6. Lists

The directory offers search, All/Owned by me/Collaborating/View only, sorting, and New List. Sections are grouped by role. Table columns are List, Members, Things, Progress, Unread, Latest Activity, and row actions. Colored initials or cover images identify Lists; member photos overlap; progress shows a bar plus done/open counts. Long content truncates within rows.

New List is a centered form: name, optional description, optional cover image, mode badge, Cancel, and disabled Create until the name is usable. No List was created.

List detail is a focused workspace with a Back to List link, identity, ownership line, people chips, Coey update capsule, Call, and three active tabs:

- **Things:** pace navigation and status filters on the left, persistent selected Thing detail on the right, scoped Magic Box at the bottom.
- **Chat:** conversational feed with avatars, timestamps, inline attachment previews, pin affordances, mentions, and composer. Right overview shows member/Thing totals, member roles, Audio/Video/Schedule, upcoming meetings, and recent Things.
- **Members & Permissions:** role groups, member search, role filter, per-member role menu, Copy invite link, Invite people, and a permission guide. Roles are Owner, Collaborator, and View Only.

Invite dialog lists people, role selection, In List markers, and Add actions. Schedule Meeting asks for title, starts, and duration. Calls/invitations/permissions were not changed.

### 7. Buckets

The primary `/buckets` surface has an illustrated left rail with Create bucket and selectable Buckets. The main header has artwork, name, Thing/List totals, Private to you, and completion. A reference table supports search, assignee/status filters, Add reference, and actions. Referenced Lists can expand; references are not copied content.

Add reference opens a searchable multi-select dialog with Things and Lists tabs, selection summary, Cancel, and Add. Explanatory copy makes reference behavior explicit.

An additional focused route `/buckets/b1` was reached directly from the route and fixture map; the gallery rail does not visibly expose that route as a link. This route has Things, Lists, Notes tabs, private/access copy, search, status filter, update capsule, and reference actions. The Things table includes assignee/status/due/comments/files/updated.

Notes shows a heading, New note, inline capture entry, search, and collection area. In this isolated preview it displayed “Couldn't load notes. Retry” together with an empty-state prompt. A usable note editor could not be opened. The gallery labels this as blocked by the preview environment, not as a healthy empty state.

Fixture caveat: Bucket summary totals/progress do not match the currently rendered reference rows. Home Admin showed six Things and 67% while its reference area was empty. Do not assume this proves a live aggregation bug.

### 8. Nudges

The desktop layout has a broad follow-up table and a smaller Recent nudge activity panel. Controls include search, List filter, and How nudges work. Categories are Needs a Tap, Waiting for Catch, Recently Nudged, Caught & Moving, Stale / Review, each with count and selected underline.

Rows show Thing, List, Involves, Reason, Status, Actions. Waiting for Catch was populated; Needs a Tap and recent activity had clear empty messages. Nudge remains an explicit row action.

The help dialog describes manual/automatic limits, quiet hours, morning/weekly digests, and stale reactivation limits. These statements were read as product copy; server enforcement was not audited.

### 9. Me and settings

Me uses a left rail grouped into Workspace and Preferences, with Profile, Recently Shredded, and Sign out. Profile includes gradient cover in Work, overlapping avatar, identity/role/mode, contact/timezone/joined metadata, Account Credentials, Workspace Velocity, and Solved history. Home removes the gradient cover, adds a serif personal introduction, and changes copy to Personal details / Your activity.

| Section | Observed content |
| --- | --- |
| Work / Home Context | Context selector and Doorman Breakthroughs switch/explanation |
| Working time | Working days, alternate Saturday checkbox, Work/Home start/end, holidays text, leave dates, Save |
| Coey | Full, Light, Quiet radio options with explanatory copy |
| Notifications | Browser push status/enable action and essential in-app trigger descriptions |
| Appearance | Six font choices and Reduced Motion switch |
| Privacy | Informational boundaries for Buckets, public profile fields, and contact confidentiality |
| Integrations | GitHub Available; Google Calendar, Slack, Linear Coming Soon |
| Logged-in devices | Demo-specific explanation; live session management not available in this preview |
| Recently Shredded | Restore surface; observed empty dialog |
| Solved history | Sorted Things with assignment source, context, sorted timestamp, green badge |

Privacy statements were not security-verified. No push permissions, typography preferences, privacy settings, or device sessions were changed.

### 10. Team

Team retains global navigation and a narrow left rail: search people/Lists, Conversations/Lists toggle, New group, Contacts, and rows with avatars, latest message, time, unread/mention badges. Unselected main content explains how to pick a conversation or open Contacts.

Selected conversation has a contextual title/member count, search, audio/video affordances, and Chat/Files/Call tabs. Chat renders timestamps, messages, call events, attachments, pin controls, and reply composer. Files has breadcrumbs, folder/upload controls, search, list/grid, and items shared in chat. In the isolated preview, shared attachments appeared while managed-file loading placeholders persisted. Call entry clearly states participants will be notified and offers Audio/Video; no call was started.

Contacts opens as a large pane over the main area with Add people, Contacts, Requests, Invites. Add people accepts phone/email/Katalist link and shows the user's shareable link area; in this demo that area remained Loading. Contacts/Requests/Invites were empty. Invite copy says automatic email delivery is not enabled. New group is a name/search/person-selection dialog.

## Paused and other source-only surfaces

`src/features/lists/secondary-section-gate.ts` sets `LIST_SECONDARY_SECTIONS_ENABLED = false`. The current UI intentionally hides all three secondary tabs, regardless of their individual environment gates. No gate was changed for this review.

- **Designs:** Figma resource library, folders, favorites, active/archive, filters, add/edit dialogs, viewer, and links to Things.
- **Code Activity:** repository connection/setup/selection/reverification, activity workspace, feeds, change inspection, commits/deployments, and creation of Things from reviewed changes.
- **QA:** test library, runs, execution/results, defects, history, access/resources, and evidence. Backend/schema-dependent states remain uninspected.
- **Bridge:** centered limited single-Thing surface with owner, importance, due/status, Catch, allowed status updates, comments, and invalid/expired link state. No valid link was available.
- **Connect:** centered person card and self/connected/pending/request/error states. No valid handle was used.
- **Live calling:** participant lobby, media permissions, call grid, annotations, and ring/join lifecycle exist in source. Only the visible Call entry and meeting scheduling form were inspected.
- **Assistant output:** conversational results/research/clarification/thought review need a functioning backend response; only the composer entry was visually inspected.

## Observations to preserve for future UI work

1. Keep acknowledgement, work status, sender importance, and personal pace distinct. They describe different relationships and should not be collapsed into one status control.
2. Work/Home affects visible content as well as surface treatment. Preserve the top context indicator and cross-context unread signals.
3. Reuse Thing detail content across Court, Lists, Morning Brief, and file previews so identity/actions remain familiar.
4. Maintain the focused workspace pattern: contextual header, left selection, selected content, optional right preview.
5. Use warm atmosphere selectively in Home, preserving legible white work panels and familiar violet controls.
6. Treat paused tabs as deliberately unavailable; their source is not permission to re-enable them.
7. Match real role/capability states in later visual reviews. The preview persona does not demonstrate every permission outcome.

## Visible risks and evidence limits

| Evidence | Observation | Interpretation / next verification |
| --- | --- | --- |
| List Chat / Team Chat screenshots | `whiteboard.jpg` displays a broken image while SVG attachment renders | Sample asset issue visible in demo; check real uploaded images separately |
| Bucket overview and Home Admin | Summary totals/progress differ from displayed references | Fixture inconsistency; verify real aggregation before calling it a product defect |
| Bucket Notes | Error + empty prompt coexist; editor unavailable | Demo adapter/backend coverage gap; do not sign off Notes from this pass |
| Team Files / Contacts | Managed-file placeholders and shareable-link Loading persist | Environment-limited evidence; shared chat file rows are visible |
| Work Court | Dense card content sits behind fixed bottom Magic Box | Inspect bottom spacing/internal scrolling with realistic long content before changing density |
| Home screens | Muted metadata appears over warm photography/translucent panels | Contrast risk; no contrast calculation or WCAG conformance claim made |
| Desktop controls | Small metadata and icon controls across dense workspaces | Check zoom, keyboard/focus, hit areas, and screen reader order separately |
| Modal workflows | Focus indication and semantic dialogs were observable; Escape dismissed menus/focus view | Does not prove all focus traps, return focus, or keyboard paths work |
| Motion | Captures sometimes caught partial dialog opacity and were retaken | Exact transitions, reduced-motion behavior, and performance require a dedicated motion pass |

Screenshots cannot establish authorization, privacy enforcement, successful AI execution, live reliability, or accessibility compliance. This record describes the UI observed on this date and distinguishes unavailable states.

## Source map for future work

- Routes: `src/routes/` (TanStack file routes); app root: `src/routes/__root.tsx`.
- Shell/navigation: `src/components/layout/{AppShell,TopNav,Sidebar,MobileContextSwitch}.tsx`.
- Shared styling: `src/styles.css`; Home: `src/features/context/home-surfaces.css`.
- Court: `src/features/court/{CourtDesktop,CourtLaneStack,ThingStackCard,CourtWithOthersSidebar,CourtFocusView,CourtWorkspace}.tsx`.
- Capture/assistant: `src/features/court/{MagicBox,MagicBoxAssistant,GlobalMagicBoxHost}.tsx`, `src/features/court/conversation/`.
- Thing content/files/discussion: `src/features/things/ThingDetailContent.tsx`, `src/features/things/components/`.
- Morning Brief/Catch Up: `src/features/catchup/`; notification popover: `src/features/notifications/NotificationPanel.tsx`; Ghost Card: `src/features/doorman/GhostCard.tsx`.
- Lists: `src/routes/lists.index.tsx`, `src/routes/lists.$listId.tsx`, `src/features/lists/`.
- Buckets: `src/routes/buckets.index.tsx`, `src/routes/buckets.$bucketId.tsx`, `src/features/buckets/`.
- Nudges: `src/routes/nudges.tsx`, `src/features/nudges/`.
- Profile/settings: `src/routes/me.tsx`, `src/features/me/`.
- Team: `src/routes/team*`, `src/features/hub/`; calls: `src/features/calls/`.
- Entry: `src/features/auth/gate/`, `src/routes/{welcome,onboarding}.tsx`.
- Paused features: `src/features/{designs,code-activity,qa}/` and `src/features/lists/secondary-section-gate.ts`.

## Step-by-step visual inventory

The screenshot gallery is the authoritative numbered inventory for this review. Each entry identifies the screen/state, general health, notes, and its original screenshot. Healthy means the inspected layout was readable and available; it is not a backend or accessibility certification. Environment-limited and partial states are labeled explicitly.
