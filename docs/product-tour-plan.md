# Katalist Product Tour — Plan

Status: core tour and Settings built 5 Dec 2026 (see §11). Desktop only.

## 1. Goal

Teach new people Katalist where they will use it. The tour highlights the real controls on the live Court screen, one at a time (a "spotlight" tour, as in the reference screenshot). People can skip it at any point and replay it from **Me → Settings → Help & tours**.

## 2. What exists today

| Item | Finding | Consequence |
|---|---|---|
| `src/routes/onboarding.tsx` | A 3-step full-page carousel ("Capture anything", "Catch it in Court", "Find people"). It does not highlight the real UI. | Replace it with the in-app tour. Keep "Find people" as the final call to action. |
| Entry into `/onboarding` | No code navigates there. The only way in is typing the URL. The sign-in gate links "Take the tour" to `/welcome`. | New users never see onboarding today. |
| `src/features/onboarding/onboarding-state.ts` | Progress is stored only in `localStorage`, keyed by user id. | Progress is lost on a new browser or device. Move it to the database and migrate the old key. |
| Settings (`src/routes/me.tsx`) | Tabbed settings driven by `settingsRows` and `SettingsTabId`. There is no help or tour entry. | Add a new `tours` tab. |
| Per-user preferences | `profiles` columns such as `active_context` and `coey_presence`, read and written with react-query. | Store tour state the same way. |
| Motion | `use-motion-preference.ts` combines the OS setting with the in-app Reduced Motion switch. | The tour must use this hook. |
| Telemetry | `logTelemetryEvent` in `src/lib/telemetry.ts`, with an allow-list of scopes. | Add tour events. |

The tour stops on Court (desktop) are, in order:
- the quick filters and search row
- `CoeyInbox`
- the lanes in `CourtWorkspace`
- the With Others sidebar, which is a toggle at widths of 1024–1279 px
- the Magic Box, fixed at the bottom
- `CatchUpNavCapsule` and the Work/Home switch, both in `TopNav`
- the avatar link to `/me`

On mobile, Court is the `lg:hidden` branch in `src/routes/index.tsx`, with its own Magic Box, the bottom tab bar and `MobileContextSwitch`.

## 3. What the research says

- **Keep it short.** Completion falls steeply as step count rises. One benchmark of 256 tours reports median completion of 73% for 1–2 steps, 38% for 3–5, 25% for 6–8 and 8% for 9 or more. These figures are vendor-published and observational, so treat them as a direction, not a fact. ([Produktly](https://produktly.com/research/saas-onboarding-benchmarks-2026), [Chameleon](https://www.chameleon.io/blog/product-tour-benchmarks-highlights))
- **Prefer tips at the moment of need ("pull") over a tour that pops up unprompted ("push").** Upfront tutorials did not measurably improve task success in NN/g's testing. ([NN/g: Onboarding tutorials vs. contextual help](https://www.nngroup.com/articles/onboarding-tutorials/), [NN/g: Mobile tutorials](https://www.nngroup.com/articles/mobile-tutorials/))
- **Tours the person starts themselves complete more often.** Skippable flows and visible progress also help. Advancing a step when the person actually does the thing beats a plain "Next" click. ([Product Fruits](https://productfruits.com/blog/how-to-build-perfect-product-tours-in-2026), [Jimo](https://jimo.ai/blog/interactive-product-tour), [Guideflow](https://www.guideflow.com/blog/product-tour-best-practices))
- **Measure outcomes, not completion.** A good tour leads to a first capture and a first Catch, not just a click through every step.

What this means for the design:
1. One short core tour of 6 stops, not 10. The step count stays a config value.
2. The tour offers itself once, with "Not now" as a real option, rather than forcing people through it.
3. Each other screen gets a 2–3 step mini-tour, offered on the first visit to that screen.
4. Replay is always available from Settings.

## 4. Experience

### 4.1 When the tour appears
- **New account:** the first time the person reaches Court after the sign-in welcome screen finishes, a centred welcome card appears: "Take a 1-minute tour?" with **Start tour** and **Not now**.
  - "Not now" records the tour as skipped and shows a short message: "You can start the tour anytime from Me → Help & tours."
- **Existing account that never saw a tour:** the same offer appears once. This is a recommended default and is listed as open question 2.
- **While the tour runs**, the morning brief (`CatchUpOverlay`), `GhostCard`, `MeetingReminderCard` and `AssignedThingAlerts` wait until it ends. They are held back by one shared "tour active" flag.
- **Never during:** preview link (`/bridge`), sign-in, a focused Thing view, or an open dialog.

### 4.2 Core Court tour, desktop (1024 px and wider)

| # | Highlights (`data-tour`) | Title | Body | Advances |
|---|---|---|---|---|
| 0 | none (centred card) | Welcome to Katalist | A quick look at how work moves here. About a minute. | Start / Not now |
| 1 | `magic-box` | Meet the Magic Box | Capture a task or ask Coey a question. Press ⌘K from anywhere. | Next, or the person starts typing in the box (nothing is submitted) |
| 2 | `court-lanes` | Your Court | Things are sorted into Now, Next and Later, so the urgent work stays on top. | Next |
| 3 | `court-card` (first card) or the empty lane | Catch, then Sort | Catch a Thing to start it. Mark it Sorted when it is handled. | Next |
| 4 | `with-others` (sidebar, or its toggle at 1024–1279 px) | With Others | Things you handed to someone else, and whether they caught them. | Next |
| 5 | `catchup-capsule` | Catch Up | Nudges, finished snoozes and follow-ups, collected in one place. | Next |
| 6 | `context-switch` | Work and Home | Switch spaces. Each one keeps its own Things, Lists and Buckets. | Next |
| end | `me-avatar` | You are set | Replay this tour anytime from Me → Help & tours. | **Find people** (goes to `/team?openContacts`) / **Done** |

The step counter reads "1 of 6". The welcome and closing cards are not counted.

### 4.3 Mobile and tablet
Dropped on 5 Dec 2026 by decision: the tour is desktop-only (1024 px and wider). Below that width it is never offered, a running tour pauses, and Settings explains that the tour needs a larger screen.

### 4.4 Mini-tours (phase 2), offered on first visit and listed in Settings
- **Lists** (3 stops): create a list → list chat → calls.
- **Buckets** (2 stops): drag a Thing into a Bucket → Bucket notes.
- **Team** (2 stops): who is online → find people.
- **Nudges** (2 stops): what a nudge is → snooze or act.

Mini-tours are offered, never auto-started, through a small "New here? Quick tour" chip that the person can dismiss. The "Show tips on new screens" switch turns these offers off.

### 4.5 Settings: Me → Help & tours (new tab)
- **Product tour:** status ("Completed 3 Dec", "Skipped" or "Not started") and a **Replay tour** button. Replay goes to `/` and starts the tour at step 1. If the tour was skipped partway, a **Resume** button is also shown.
- **Screen tours:** one row each for Lists, Buckets, Team and Nudges, with status and **Replay**.
- **Show tips on new screens:** on/off switch, on by default.
- **Reset all tours:** asks for confirmation, then clears progress so every offer appears again.

Replaying from Settings never counts as a new first run in analytics (`source: "settings"`).

## 5. Visual design

Based on the second reference screenshot and the existing Katalist tokens. A Figma frame should be approved before build (see §9).

- **Backdrop:** full-screen dim (`rgb(20 16 32 / 0.55)`) with an SVG-mask cut-out around the highlighted control. The cut-out has 8 px padding and the control's own corner radius.
- **Highlight ring:** 2 px primary ring with a soft violet glow, matching the Magic Box glow in the reference.
- **Card:** solid surface (never translucent, so it stays readable over the photographic Home backgrounds). Corner radius 20 px, padding 24 px, maximum width 380 px, large shadow.
  - Step pill "1 of 6" (`bg #ece7fe`, `text #503188`, rounded)
  - Title: 20 px semibold
  - Body: 14–15 px, muted colour
  - Footer: **Skip tour** text link on the left; **Back** (ghost button) and **Next →** (primary) on the right. The last step shows **Done**.
- **Pointer:** a caret or short arrow from the card to the control. Placement is chosen automatically (top, bottom, left or right) and flips when space runs out. The Magic Box card always sits above the box.
- **Motion:** the spotlight glides between controls (about 240 ms, ease-out) and the card fades and rises. With reduced motion, both change instantly.
- **Themes:** checked in light, dark, the Work context and the Home photographic surfaces.

## 6. Accessibility and behaviour

- The card is `role="dialog"` with `aria-modal`, `aria-labelledby` and `aria-describedby`. Focus is trapped inside the card. When the tour closes, focus returns to the element that had it before.
- A live region announces "Step 2 of 6: Your Court".
- Keyboard: → or Enter moves forward, ← goes back, Esc skips. Skipping saves the step, so the tour can be resumed.
- Clicking the backdrop does nothing, to avoid exiting by accident. The highlighted control can only be clicked on steps marked interactive.
- **Targets:** each control gets a stable `data-tour="…"` attribute, never a CSS class. If a control is missing after 1.5 s (for example, an empty Court or a hidden sidebar), the step uses its fallback control or shows a centred card. A step never gets stuck.
- The highlight follows the control through scrolling, resizing and layout changes (`ResizeObserver` plus a scroll listener). The control is scrolled into view when needed.
- The tour does not create, change or delete any real data. The Magic Box step only reacts to typing; nothing is submitted.

## 7. Architecture

**Build in-house rather than add a library.** The overlay is small, perhaps 300–400 lines. It has to work closely with app state:
- Court's With Others toggle at 1024–1279 px
- the morning brief and alert hold-back
- separate desktop and mobile controls
- the motion hook
- Katalist's own visual style

Driver.js (MIT, very small) is the fallback if the in-house version takes longer than expected. ([library comparison](https://userorbit.com/blog/best-open-source-product-tour-libraries))

```
src/features/tour/
  tour-steps.ts        tour definitions: id, version, steps per viewport, copy, target, fallback, interactive
  tour-state.ts        pure logic: load, save, migrate old onboarding key, decide whether to offer, resume
  use-tour-state.ts    react-query hook for profiles.tour_state; localStorage for preview and offline
  TourProvider.tsx     context: start(id, source), next/back/skip/finish, isActive; mounted in AppShell
  TourOverlay.tsx      backdrop, spotlight, card, caret; rendered in a portal
  use-target-rect.ts   finds the control, tracks its position, scrolls it into view, times out to fallback
  tour.css
src/features/me/TourSettings.tsx   the Help & tours tab
```

**Data.** Migration `supabase/migrations/202612xx_profile_tour_state.sql`:
```sql
alter table public.profiles
  add column if not exists tour_state jsonb not null default '{}'::jsonb;
```
The shape is `{ version: 1, tipsEnabled: true, tours: { court: { status: "completed"|"skipped"|"in_progress", step: 3, at: "…" }, lists: {…} } }`.

The existing "update own profile" row-level security rule covers this column; confirm that during review. Remote migrations are applied one at a time through `supabase db query --linked --file`, because the migration history has drifted.

**Migration of old state.** On first load, if `katalist_onboarding_state:<id>` says completed, mark `court` as completed. That person will not be offered the tour again, but can still replay it.

**Routing.** `/onboarding` redirects to `/?tour=court`. `?tour=<id>` starts any tour, which is used by Settings and for support links. The Find people step from the old flow lives on as the closing call to action. Delete `onboarding-state.ts` once the migration has been live for a while.

**Telemetry.** Add the `tour` scope and these events:
- `tour_offered`
- `tour_started` with `source: auto | settings | link`
- `tour_step_viewed` with the step id
- `tour_skipped` with the step id
- `tour_completed`
- `tour_cta` (Find people)

**Success measures:**
- start rate
- step-by-step drop-off
- completion rate
- first Magic Box capture within 24 h
- first Catch within 48 h, for people who completed the tour compared with people who skipped it

## 8. Tests

- **Unit** (`scripts/tour-state.test.mjs`): offer rules, resume, migration from the old key, version bump, reset, preview fallback.
- **Unit** (`scripts/tour-steps.test.mjs`): every step has copy, a target and a fallback; desktop has 6 counted steps; mobile has 4 plus the closing card.
- **Playwright:**
  - first run → complete
  - first run → skip at step 3 → resume from Settings
  - replay from Settings
  - empty Court (fallback control)
  - 1100 px width (With Others toggle)
  - mobile viewport
  - reduced motion
  - keyboard only

## 9. Delivery phases

| Phase | Scope | Exit check |
|---|---|---|
| P0 Design | Figma frames for the card, spotlight, mobile sheet, Settings tab, light/dark/Home | Frames approved |
| P1 Foundation | `tour_state` migration, `tour-state.ts` with tests, `use-tour-state`, `TourProvider`, `TourOverlay`, `data-tour` attributes | Unit tests pass, typecheck passes |
| P2 Core tour | Desktop and mobile Court tours, welcome and closing cards, alert and morning-brief hold-back, `/onboarding` redirect, telemetry | Playwright tests pass |
| P3 Settings | Help & tours tab: replay, resume, tips switch, reset | Replay works from Settings on desktop and mobile |
| P4 Mini-tours | Lists, Buckets, Team, Nudges, plus the "Quick tour" chip | Each one can be dismissed and replayed |
| P5 Measure | Review drop-off after 2 weeks; tighten copy or cut steps | Completion and activation reviewed |

## 10. Open decisions (defaults in brackets)

1. Core tour length: 6 stops as recommended, or 10 as in the example? [6]
2. Offer the tour once to existing accounts that never saw it? [Yes, once]
3. Should the Magic Box step let people submit a real first Thing? [No; typing only]

## 11. Build status (5 Dec 2026)

Built, not committed:
- `src/features/tour/`: `tour-state.ts`, `tour-steps.ts`, `tour-geometry.ts`, `use-tour-state.ts`, `use-tour-target.ts`, `use-tour.ts`, `TourProvider.tsx`, `TourOverlay.tsx`, `tour.css`
- `src/features/me/TourSettings.tsx` and the Help & tours tab in `src/routes/me.tsx`
- `TourProvider` mounted in `src/routes/__root.tsx`
- `data-tour` hooks in `TopNav.tsx`: `catchup-capsule`, `context-switch`, `me-avatar`
- `/onboarding` now redirects into the tour
- Tour telemetry in `src/lib/telemetry.ts`
- Migration `supabase/migrations/20261205120000_profile_tour_state.sql` (written, **not applied**)
- Tests: `scripts/tour-state.test.mjs`, `scripts/tour-steps-geometry.test.mjs`, plus updates to `scripts/onboarding-page.test.mjs`

Decisions taken while building:
- **Court internals are reached through existing selectors** (`.magic-box-scene`, `.court-lanes-region`, `[data-court-lane]`, `[data-thing-id]`, `[data-court-sidebar-pane]`), because those files have uncommitted work in progress.
- **Morning brief hold-back** uses the existing interaction-blocker registry (reason `product-tour`). The tour also waits until no other dialog is open before it offers itself.
- **Alerts are not held back.** `GhostCard`, the meeting reminder and assigned-Thing alerts still render, dimmed underneath the overlay.
- **The Magic Box step focuses the box.** Typing is allowed. Enter, send, attach and suggestion picks are blocked. Typed text stays in the box after the tour.
- **Saving:** step-by-step progress is written to localStorage only. Start, skip and finish are also written to the database once the column exists.
- **Screen tours (§4.4) are not built yet,** so the "Show tips on new screens" switch is held back until they exist.
