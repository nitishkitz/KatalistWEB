# Zero-Visual-Diff Performance Plan — Katalist Web and Katalist Mobile (Flutter)

> **Executor:** Claude Sonnet 5, working as a coding agent in Claude Code.
> **Author date:** 2026-11-10. Facts in Section 3 were verified against the source tree on that date. Re-verify any fact before you rely on it, because both trees change daily.
> **Companion plan:** `docs/superpowers/plans/2026-11-03-backend-performance.md` owns all server, database, queue, and API work. This plan owns the browser client and the Flutter client only. Do not duplicate backend tasks here.

---

## 0. How to read and run this plan

1. Read Sections 1 to 4 completely before you touch any file. They contain the rules that decide whether a change is allowed.
2. Execute the phases in order: Phase 0, then Phase 1, and so on. Inside a phase, execute tasks in their numbered order unless the task says it is independent.
3. Each task has the same shape: **Goal**, **Files**, **Steps**, **Verify**, **Done when**, **Stop if**. Do every step. Do not skip **Verify**.
4. Tick the checkbox in Section 12 (Task ledger) when a task meets its **Done when** line. Write the evidence path next to the tick.
5. One task produces one commit, at most. Never mix two tasks in one commit.
6. When a **Stop if** condition fires, stop that task, revert its uncommitted edits, write the reason into the ledger, and continue with the next independent task. Do not improvise a workaround.
7. When you are unsure whether a change alters the UI, treat it as altering the UI. Skip it and record it as "deferred — possible visual impact".

---

## 1. The prime directive: zero visual difference

The user requirement is: **the app must look and feel exactly the same after this work. Only speed may change.**

### 1.1 What "the UI" means here

"The UI" includes all of the following. A change to any of them is a visual difference.

| Area | Examples |
|---|---|
| Static pixels | colors, fonts, font weights, spacing, borders, radii, shadows, icons, images, text content, truncation, wrapping |
| Layout | element order, sizes, scroll heights, scrollbar thumb size, sticky positions, z-order |
| States | hover, focus rings, pressed, disabled, selected, empty states, error states, skeletons, loading spinners |
| Timing that the user can see | when a skeleton appears, how long it stays, whether a fallback flashes, whether content pops in late |
| Motion | animation durations, easing curves, delays, keyframes, GSAP parameters, Flutter curves, spring constants, swipe thresholds, haptics |
| Gestures and input | swipe-to-sort, swipe-to-snooze, drag-to-bucket, keyboard shortcuts, tab order, focus restore |
| Text behavior | copy, placeholder text, toast and receipt wording, timestamps format |
| Accessibility | ARIA roles and labels, Flutter `Semantics`, reading order, reduce-motion behavior |

### 1.2 Allowed changes (green list)

You may make these changes, provided the verification gates in Section 6 pass:

- Splitting JavaScript into chunks that load **before** the user can see the content they contain (route chunks, intent-prefetched dialog chunks). See rule 1.4.
- Lossless image recompression: the decoded pixels must be byte-identical (Task W2.3).
- Removing duplicate network reads where the rendered result and the loading sequence stay identical.
- Reducing React re-renders (`memo`, stable callbacks, narrower context, store selectors) without changing output.
- Moving per-second timers into leaf components so that only the leaf re-renders.
- Flutter: `const` constructors, `ListView.builder` for data lists (rule 1.5), Riverpod `select`, `RepaintBoundary`, decode-size hints that pass the device screenshot comparison.
- Build configuration that does not change output markup or CSS (for example, chunk naming and compression of transfer bytes).
- Adding tests, measurement scripts, and documentation.

### 1.3 Forbidden changes (red list)

Never do any of these in this plan, even when they would be faster:

- Editing any CSS value, Tailwind class, design token, `KtText` style, `KtColors` value, or Figma-derived constant.
- Editing any animation duration, easing, delay, keyframe, GSAP call argument, Flutter `Curve`, `Duration` used for motion, or gesture threshold.
- Replacing an animation technique with another one (for example, `height` transitions with `transform`), because the result never looks identical.
- Removing or changing fonts, font weights, or font loading order. All five Google font families in `src/routes/__root.tsx` are user-selectable in `src/hooks/use-font-preference.ts`. See Task W2.6.
- Lossy image recompression, resizing, or format conversion (PNG to WebP/AVIF, JPEG quality reduction) without written owner approval.
- Adding a `Suspense` fallback where content used to appear synchronously, or changing an existing fallback.
- Virtualizing a web list (rule 1.6) without owner approval.
- Deleting files, components, routes, or assets. Report unused items instead.
- Changing copy, labels, timestamps, or number formats.
- Database migrations, new RPCs, Supabase configuration, Vercel configuration, deploys. The owner forbids new backend objects for the mobile app and requires explicit approval for deploys.
- Running `flutter test --update-goldens` or Playwright `--update-snapshots` anywhere except the baseline capture step of Phase 0.

### 1.4 Rule for lazy loading on the web

Lazy loading may introduce a blank frame or a fallback flash. That is a visual difference. Therefore:

- **Allowed:** lazy-load a component that is invisible until the user acts (a dialog, sheet, popover, viewer, call panel), **and** start loading its chunk on intent (pointer enter, focus, or `pointerdown` on the trigger) or at idle time after first paint, **and** keep `fallback={null}` only where the component previously rendered nothing at that moment.
- **Allowed:** lazy-load a whole route through the router's own code splitting, because the router already waits for the route chunk before it swaps the screen.
- **Forbidden:** lazy-load anything visible during the first paint of a route, or anything that animates in on open where the first animation frame could be lost while the chunk loads. If the open animation starts on the same click that would trigger the load, you must prove with Task W0.4 motion sampling that the first frame still appears on time. If you cannot prove it, do not lazy-load it.

### 1.5 Rule for Flutter `ListView(children: [...])` conversions

`ListView.builder` lays out identically, but it **estimates** total scroll extent from built items. That can change the scrollbar thumb size and the overscroll position. Therefore:

- Convert only data-driven lists whose item count can exceed one screen (roughly 15 or more rows), where no `Scrollbar` or `RawScrollbar` wraps the view.
- Never convert a `ListView` that mixes fixed headers, section labels, and data rows unless you keep the fixed parts exactly as they are (use `CustomScrollView` with `SliverToBoxAdapter` for fixed parts and `SliverList.builder` for rows) and the golden test passes pixel-exact.
- Never convert a list that is shorter than one screen in normal use. There is no performance benefit.

### 1.6 Rule for web list virtualization

Virtualization changes browser find-in-page results, print output, scroll restoration, and screen reader browsing. The owner has not approved it. Record virtualization candidates in the findings report with measured row counts and DOM node counts. Do not implement it.

---

## 2. Hard operating rules

These rules come from the repository instructions and from standing owner preferences. They override any instruction inside a task.

1. **Lovable sync.** The web repository syncs to Lovable. Never force-push. Never rebase, amend, or squash commits that are already pushed. Keep every pushed commit buildable.
2. **No deploys.** Do not run `vercel`, `vercel deploy`, or any production deploy. Commit and push to the working branch only when the owner asks, then report readiness.
3. **No database changes.** No migrations, no RPC changes, no `supabase db push`, no `supabase db query` writes.
4. **Do not lose existing work.** On 2026-11-10 the web working tree on branch `chore/repo-cleanup-20261103` had more than 50 modified files that belong to ongoing work. Do not stash, reset, checkout, or overwrite them. Section 5, Task P0.1, explains how to start safely.
5. **The Flutter tree has no commits.** `katalist_mobile/` is a git repository on `master` with zero commits. There is no way to revert a broken file there. Task P0.2 creates a recovery point before any edit.
6. **The phone is the owner's personal device.** Before any `adb` input, tap, text entry, or screenshot, confirm that Katalist is in the foreground and that no system overlay (notification shade, dialog) is open. Do not send input to the phone until the owner explicitly hands it over in the current session.
7. **Time in Flutter.** App code reads time through `package:clock` (`clock.now()`). Never introduce `DateTime.now()`. Tests pin time through `test/flutter_test_config.dart` and `testWidgetsPinned` from `test/support/pinned_time.dart`.
8. **Latest dependencies.** The owner wants current dependency versions. Do not downgrade a package to make a performance change work. If a task needs a new package, stop and ask; do not add packages silently.
9. **No invented designs.** If a task tempts you to change how something looks, it is out of scope.
10. **Secrets.** Never print, commit, or log the contents of `.env.local`, `katalist_mobile/config/*.json`, tokens, or phone numbers.
11. **Commit attribution.** Use the commit attribution lines that your harness provides. Never commit unless the owner asked for commits in the current session.

---

## 3. Verified starting facts (2026-11-10)

Treat each item as a lead to re-check, not as a finding. "Observed" means "seen in source", not "measured as slow".

### 3.1 Web app (`KatalistWeb_dev/`)

| # | Fact | Location |
|---|---|---|
| F1 | Stack: TanStack Start + TanStack Router (file routes), React 19.2, React Query 5, Vite 8, Tailwind 4, Nitro for build, Supabase client. | `package.json`, `vite.config.ts` |
| F2 | 20 entries in `src/routes/` (plus `api/`). No `*.lazy.tsx` route files exist. Whether the router plugin auto-splits routes is **not verified**; Task W1.1 checks the build output. | `src/routes/` |
| F3 | Existing in-component lazy loading: `CodeActivityRoot`, `DesignsRoot`, `QaRoot` in `src/routes/lists.$listId.tsx` (lines 76–80); `AssistantAnswerGroups` in `MagicBoxAssistant.tsx:44`; `CompactThingReferenceCard` in `MagicBox.tsx:86` and `thing-references/lazy-card.tsx`. Dynamic imports already used for `pdfjs-dist`, `docx-preview`, `firebase/app`, `firebase/messaging`. | listed files |
| F4 | `@tiptap/react` is imported statically by `ThingDescription.tsx`, `DescriptionReadView.tsx`, `description/document.ts`, `BucketNotesWorkspace.tsx`, and as a type in `domain/thing.ts:46`. | listed files |
| F5 | `gsap` is imported statically by `MagicBox.tsx`, `CourtLaneStack.tsx`, `CourtFocusView.tsx`, `CompactThingReferenceCard.tsx`, `routes/buckets.index.tsx` (21 call sites to `gsap.to/from/fromTo/timeline/set`). | listed files |
| F6 | `html-to-image` is imported by `catchup/brief-genie-warp.ts`. `tus-js-client` by `buckets/use-bucket-note-files.ts`. | listed files |
| F7 | `recharts`, `matter-js`, and `cmdk` are in `dependencies` but no file under `src/` imports them (grep on 2026-11-10). Report only; do not uninstall without owner approval. | `package.json` |
| F8 | Zero uses of `React.memo` / `memo(` in `src/**/*.tsx`. No list virtualization library. | grep |
| F9 | Large components: `MagicBox.tsx` 1585 lines, `ThingDetailContent.tsx` 1332, `routes/me.tsx` 1322, `CourtLaneStack.tsx` 1218, `routes/lists.$listId.tsx` 1208, `CourtDesktop.tsx` 1049, `ListCallPanel.tsx` 1030. | `wc -l` |
| F10 | Per-second or periodic timers that call `setState`: `ListCallPanel.tsx:292` (1 s), `use-otp-sign-in.ts:259` (1 s), `CatchUpNavCapsule.tsx:102`, `use-list-meetings.ts:55` (30 s), `use-nudges.ts:60` (30 s), `CodeActivityWorkspace.tsx:48` (60 s). | listed lines |
| F11 | Files that combine `useEffect` with direct `supabase.from/rpc` or `fetch(` (rough grep, may include false positives): `BucketNotesWorkspace.tsx`, `CourtDesktop.tsx`, `AssistantAnswerGroups.tsx`, `DesignsRoot.tsx`, `AppContextProvider.tsx`, `QaRoot.tsx`, `TestLibrary.tsx`, `HistoryWorkspace.tsx`, `RunsWorkspace.tsx`, `PDFViewer.tsx`, `WorkingTimeSettings.tsx`, `ThingDetailContent.tsx`, `AssignedThingAlerts.tsx`, `NotificationPanel.tsx`, `routes/index.tsx`, `routes/bridge.$token.tsx`, `routes/lists.$listId.tsx`. | grep |
| F12 | React Query defaults: only `retry: retryReadOnce` is set. No global `staleTime`. Router sets `defaultPreloadStaleTime: 0`. Realtime invalidation goes through `src/features/realtime/RealtimeInvalidationProvider.tsx` with an `invalidation-batcher.ts`. | `src/router.tsx` |
| F13 | Fonts: one render-path stylesheet from Google Fonts loading DM Sans, Inter, Poppins, Roboto, Work Sans with `display=swap`; a self-hosted `Mona Sans` variable font in `src/styles.css`. All Google families are user-selectable font preferences. | `src/routes/__root.tsx:102-120`, `src/hooks/use-font-preference.ts` |
| F14 | `public/` is 7.5 MB. Largest: `welcome-hero.png` 1.4 MB, `coey-preproduction/coey-poses.png` 1.3 MB, `coey-preproduction/coey-original.png` 1.2 MB, avatar JPEGs 459–508 KB each (`arjun`, `sarah`, `mike`, `neha`, `priya`), `images/home/home-approved-room-4k.webp` 271 KB, `katalist-mark.png` 256 KB. Avatars are referenced by demo fixtures. | `public/` |
| F15 | `dist/_headers` (Netlify output) sets `cache-control: public, max-age=31536000, immutable` for `/assets/*`. The Vercel path is not verified; Task W2.5 checks it. | `dist/_headers` |
| F16 | CSS: `src/styles.css` 20 KB, `auth-gate.css` 17 KB, `magic-box-motion.css` 14 KB, 136 KB total across feature CSS files. `thing-status-capsule.css:46` animates `height`; `:215` animates `padding-top`. These are **red list** (rule 1.3). | `src/**/*.css` |
| F17 | Visual test infrastructure exists: Playwright projects `preview-desktop` (1440×900), `preview-tablet-portrait`, `preview-tablet-landscape` (1024×768), `preview-full-hd` (1920×1080), optional `preview-mobile` (`KATALIST_INCLUDE_PHONE_VIEWPORT=true`). A demo sign-in helper exists at `tests/e2e/preview/demo-sign-in.ts` (persona "Priya Sharma"). No spec uses `toHaveScreenshot` yet. Local runs use `workers: 1`. | `playwright.config.ts` |
| F18 | Unit tests: `npm test` runs Node's test runner over `scripts/**/*.test.mjs` with an alias loader. `npm run typecheck`, `npm run lint`, `npm run build` exist. | `package.json` |

### 3.2 Flutter app (`../katalist_mobile/`)

| # | Fact | Location |
|---|---|---|
| M1 | Melos 7 + Dart pub workspace. Packages: `kt_core`, `kt_models`, `kt_api`, `kt_cache` (drift, no codegen), `kt_design_system`. App: `apps/katalist` (Riverpod 3, go_router). Flutter SDK on this Mac: 3.49.0-1.0.pre-79, stable channel. | `pubspec.yaml` |
| M2 | Gate command: `dart run melos run verify` = format check + `flutter analyze --fatal-infos` + all tests. | `pubspec.yaml` melos scripts |
| M3 | 23 golden PNGs exist. Golden comparison in `flutter_test` is pixel-exact by default. | `find -path '*goldens*'` |
| M4 | 44 sites use `ListView(`, `ListView.builder`, `SliverList`, `CustomScrollView`, `GridView`, or `.map(...).toList()` in non-test code. Plain `ListView(children:)` at: `buckets_screen.dart:337`, `bucket_detail_screen.dart:140`, `with_others_screen.dart:164`, `lists_screen.dart:120`, `new_list_screen.dart:105`, `list_detail_screen.dart:206/319/440`, `group_info_screen.dart:71`, `contact_profile_screen.dart:85`, `team_screen.dart:61/257/294`, `shared_files_screen.dart:364/463`. | grep |
| M5 | Only 3 `.select(` calls against 167 `ref.watch(` calls in `apps/katalist/lib`. | grep |
| M6 | 7 `RepaintBoundary` uses in non-test code. | grep |
| M7 | `Opacity` rebuilt per frame inside `ValueListenableBuilder` during drags: `court_screen.dart:1349` (`_NextCard`-style next-card fade), `court_screen.dart:1377` (`_IncomingCard`), `card_stack.dart:375` (swipe hint layer). Also `Opacity` at `court_screen.dart:781`, `profile_sheet.dart:98`, `group_info_screen.dart:95/155`, `call_screen.dart:285`, `chat_widgets.dart:338/382`, `kt_page.dart:30`. | listed lines |
| M8 | `BackdropFilter` with `ImageFilter.blur(sigmaX: 12.4, sigmaY: 12.4)` in `kt_bottom_nav.dart:51`. It sits over scrolling content on every tab. | `packages/kt_design_system` |
| M9 | `ShaderMask` in `kt_brand_header.dart:54`. | `packages/kt_design_system` |
| M10 | `Image.network` without `cacheWidth` or `cacheHeight`: `lists/widgets/list_widgets.dart:268` (square list cover avatar, `BoxFit.cover`), `attachments/file_preview.dart:258` (full preview; leave as is, the user may zoom). Other image sites already pass `cacheWidth`. | listed lines |
| M11 | `DateTime.now()` appears once in `apps/katalist/lib`. Locate it in Task M1.1 and record it; do not change it in this plan unless it is in a hot path. | grep |
| M12 | Target device: the owner's Pixel 8 Pro (120 Hz display). Frame budget: 8.33 ms at 120 Hz, 16.67 ms at 60 Hz. Debug install id `com.empover.katalist.dev`. | memory and device |
| M13 | Phone run command: `flutter run -d <usb id> --dart-define-from-file=../../config/pixel.json` from `apps/katalist`. After reinstall, re-run `adb reverse tcp:8080 tcp:8080`. | `katalist_mobile/README.md` |

### 3.3 Not established (do not claim these)

- Any measured slowness on any screen, web or mobile.
- Real-user Web Vitals for production.
- Whether route-level code splitting is active.
- Which lists grow large in real accounts.
- Whether the Flutter app drops frames on the Pixel.

Phase 1 exists to establish these. Until Phase 1 evidence exists, every candidate in Section 3 is labelled `suspected`.

---

## 4. Evidence vocabulary and the performance-audit checklist

Label every finding with exactly one evidence level:

- `measured` — you have numbers from a repeatable run (at least 5 samples per side for comparisons).
- `source-confirmed` — the code proves the behavior (for example, a library is in the initial chunk), but the user-facing impact is not measured.
- `suspected` — a heuristic or pattern match only.

Tag each web finding with the check IDs from the `performance-audit` skill checklist (repository `nitishkitz/performance-agent`, file `skills/performance-audit/references/checklist.md`). The IDs used in this plan:

| ID | Check | ID | Check |
|---|---|---|---|
| 1 | Skeleton/loading states | 26 | Expensive React re-renders |
| 2 | Image formats and sizing | 27 | Browser asset caching |
| 3 | Duplicate API reads | 29 | Font delivery and weights |
| 4 | Search debouncing | 31 | Constrained devices/networks |
| 9 | Text compression | 32 | Request waterfalls |
| 11 | Unused shipped dependencies | 33 | Render-blocking resources and resource hints |
| 15 | Offscreen lazy-loading | 35 | Non-tree-shakeable imports |
| 21 | Third-party script timing | 36 | Main-thread long tasks |
| 22 | Route-level code splitting | 37 | Layout shift sources |
| 23 | Long-list virtualization | 39 | Memory leaks and unbounded growth |
| 41 | Navigation prefetching | 44 | Production build configuration |
| 45 | Animation and compositing cost | | |

The skill itself (scripts `scan.mjs`, `bundle-size.mjs`, `measure-http.mjs`, `compare-runs.mjs`) is **optional** and is third-party code. Use it only after the owner approves installation (Task P0.5). Every task in this plan can run without it; manual equivalents are given.

---

## 5. Phase 0 — Safety net (must finish before any optimization)

### Task P0.1 — Choose a clean, isolated web starting point

**Goal:** Work without touching the owner's uncommitted changes.

**Steps:**
1. Run `git status --short | wc -l` in `KatalistWeb_dev/`. If the count is greater than 0, **ask the owner** which option they want, and wait:
   - (a) The owner commits or finishes their current work first, then you branch from that commit.
   - (b) You create a separate git worktree from a commit the owner names: `git worktree add ../KatalistWeb_perf -b perf/zero-visual-diff-20261110 <commit>`. All web work then happens in `../KatalistWeb_perf/`.
2. Never run `git stash`, `git checkout -- .`, `git reset`, or `git clean` in `KatalistWeb_dev/`.
3. In the chosen tree, run `npm ci` (or `bun install` if the owner uses Bun there; `bun.lock` and `package-lock.json` both exist; ask if unclear), then `npm run typecheck`, `npm test`, and `npm run build`. Record pass or fail for each in `docs/performance/web-baseline.md` under "Starting health".

**Done when:** You have a tree with no foreign uncommitted changes, and the four starting-health results are recorded.

**Stop if:** `npm run build` fails on the untouched starting commit. Report it; do not fix unrelated build failures inside this plan.

### Task P0.2 — Create a recovery point for the Flutter tree

**Goal:** Make every Flutter edit reversible.

**Steps:**
1. In `katalist_mobile/`, run `git status --short | head` and `cat .gitignore`. Confirm that `config/*.json` (secrets) and build output are ignored. If they are not ignored, stop and ask.
2. Ask the owner to choose:
   - (a) Approve an initial local commit: `git add -A && git commit -m "chore: baseline before performance work"`. Local only; no remote push.
   - (b) No commit: copy the tree with `rsync -a --exclude build --exclude .dart_tool ./ ../katalist_mobile_baseline_20261110/`.
3. Run `dart run melos run verify` and record the result (counts of tests passed per package) in `katalist_mobile/docs/performance/mobile-baseline.md`.

**Done when:** A recovery point exists and the starting `verify` result is recorded.

**Stop if:** `verify` fails before any edit. Record the failures; do not start Flutter optimization work until the owner decides.

### Task P0.3 — Build the web visual-regression harness

**Goal:** A pixel-exact screenshot suite that fails on any visual change.

**Files:** Create `tests/e2e/visual/visual-baseline.spec.ts`, `tests/e2e/visual/README.md`, and `tests/e2e/visual/freeze.ts`. Modify `playwright.config.ts` only to add one project named `visual-desktop` (and, if the owner agrees, `visual-tablet-landscape` and `visual-mobile`) that points `testDir` at `./tests/e2e/visual`. Do not change existing projects.

**Steps:**
1. In `freeze.ts`, write a helper `freezePage(page)` that:
   - calls `await page.clock.setFixedTime(new Date('2026-11-10T09:30:00+05:30'))` **before** the first navigation, so relative timestamps ("2 hours ago") are stable;
   - sets `page.emulateMedia({ reducedMotion: 'no-preference' })` explicitly, so the setting is not left to machine defaults;
   - after navigation, waits for `document.fonts.ready` and for the network to go idle (`page.waitForLoadState('networkidle')`);
   - waits two animation frames (`await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))`).
2. In `visual-baseline.spec.ts`, sign in with `signInPreview(page)` from `tests/e2e/preview/demo-sign-in.ts`, then capture `await expect(page).toHaveScreenshot(name, { fullPage: true, animations: 'disabled', caret: 'hide', maxDiffPixels: 0, threshold: 0 })` for each surface in this list:
   - `/auth` (signed out), `/welcome`
   - `/` (Court / Home) default state
   - `/` with the Magic Box focused and empty
   - `/` with one Thing detail open (click the first Thing card)
   - `/lists` index; `/lists/<first list>` on each tab that exists (Things, Chat, Files, Designs, QA, Code Activity — only the ones visible to the demo persona)
   - `/buckets` index; `/buckets/<first bucket>`
   - `/team` index; one conversation
   - `/me`
   - `/nudges`
   - the Catch Up / Morning Brief overlay, if the demo persona can open it
   - the notification panel open
   Use visible roles and labels to open things (`getByRole`), not CSS classes.
3. Masks: allowed only for regions that are random per load (for example, a live presence dot fed by Realtime). Every mask must have a code comment explaining why it is nondeterministic. Target: zero masks.
4. Capture the baseline on the untouched starting commit: `npx playwright test --project=visual-desktop --update-snapshots`.
5. **Determinism check:** run `npx playwright test --project=visual-desktop` three more times without changes. All three must pass with zero differing pixels. If any run differs, find the nondeterminism (time, randomness, animation, font load race, data order) and fix it **in the test harness only**, then recapture.
6. Commit the spec, helpers, and baseline PNGs together (one commit, after owner approval for commits).

**Verify:** Three consecutive clean passes on the unchanged tree.

**Done when:** The suite is deterministic and covers every surface in step 2 that the demo persona can reach. Record unreachable surfaces in the README.

**Stop if:** A surface needs real Supabase credentials that are not available. Record it as "not covered" and continue; do not create accounts.

### Task P0.4 — Build the web motion-sampling check

**Goal:** Prove that CSS animations and transitions look the same at fixed points in time.

**Files:** Create `tests/e2e/visual/motion-sampling.spec.ts`.

**Steps:**
1. For each interaction below, trigger it, then immediately pause all Web Animations and seek them to fixed fractions:
   ```ts
   await page.evaluate((fraction) => {
     for (const a of document.getAnimations()) {
       const timing = a.effect?.getComputedTiming();
       const end = Number(timing?.endTime ?? 0);
       a.pause();
       a.currentTime = end * fraction;
     }
   }, fraction);
   ```
   Capture `toHaveScreenshot` (with `animations: 'allow'`, `maxDiffPixels: 0`) at fractions 0, 0.25, 0.5, 0.75, 1.0.
2. Interactions: open the Magic Box; open and close a Thing detail; open the notification panel; open the Catch Up overlay; open the thing-status capsule; hover a Court card.
3. GSAP-driven motion (`MagicBox.tsx`, `CourtLaneStack.tsx`, `CourtFocusView.tsx`, `CompactThingReferenceCard.tsx`, `routes/buckets.index.tsx`) is not reachable through `document.getAnimations()`. For those files, the protection is the rule in Section 1.3: no change to any `gsap.*` argument. Any diff that touches a line containing `gsap.` fails review automatically.
4. Capture the baseline and run the determinism check exactly as in Task P0.3 steps 4–5.

**Done when:** Motion samples are deterministic across three runs.

**Stop if:** A sampled animation is non-deterministic after two fixing attempts. Exclude that interaction, document it, and treat its component as "no lazy loading, no re-render changes".

### Task P0.5 — (Optional, needs approval) Install the performance-audit skill

**Steps:**
1. Ask the owner: "May I install the third-party `performance-audit` skill from `nitishkitz/performance-agent` into `.claude/skills/performance-audit/` in the perf worktree?"
2. If approved, clone into the scratchpad first, read every file in `skills/performance-audit/scripts/` and confirm that only `measure-http.mjs` makes network calls and that no script writes files outside its output. Then copy the folder.
3. If not approved, skip. Every later task lists a manual method.

### Task P0.6 — Flutter golden coverage for the screens this plan touches

**Goal:** Pixel-exact protection for every Flutter widget that a later task edits.

**Steps:**
1. List the 23 existing goldens and map each to its screen.
2. For each screen named in Phase 4 tasks (Court, Lists, List detail, Buckets, Bucket detail, Team, Shared files, With others, Group info, Contact profile, bottom nav, brand header), confirm a golden exists. If one is missing, add a golden test that uses the existing pinned-time and fixture helpers. Follow the existing golden test style in `apps/katalist/test/`.
3. For screens that contain long lists, add a second golden that renders the list **scrolled** to a fixed offset (`await tester.drag(...)`, then `pumpAndSettle`), because conversions to builders affect off-screen content.
4. Generate the new goldens once on the untouched tree (`flutter test --update-goldens <new test files only>`), then run `dart run melos run verify` twice to confirm determinism.

**Done when:** Every screen that a later task edits has a static golden and, where relevant, a scrolled golden.

---

## 6. The verification gate (run after every single task)

Run all applicable gates. A task is not done until every applicable gate passes.

### 6.1 Web gate

```bash
npm run typecheck
npm run lint
npm test
npm run build
npx playwright test --project=visual-desktop            # must pass with 0 differing pixels
npx playwright test tests/e2e/visual/motion-sampling.spec.ts --project=visual-desktop
npx playwright test --project=preview-desktop           # existing behavior suite
```

Also run `git diff --stat` and `git diff` and check this list by reading the diff:

- [ ] No `.css` file changed (this plan never edits CSS).
- [ ] No `className=` value changed.
- [ ] No line containing `gsap.`, `transition`, `animation`, `duration`, `ease`, `delay` changed.
- [ ] No user-visible string changed.
- [ ] No `Suspense` fallback added or changed in a place that renders on first paint.
- [ ] No file deleted.

If any box cannot be ticked, revert the task.

### 6.2 Flutter gate

```bash
cd ../katalist_mobile
dart run melos run verify                               # format + analyze --fatal-infos + all tests incl. goldens
```

Also read the diff and check:

- [ ] No `KtColors`, `KtText`, `Kt*` token, `Duration` used for motion, `Curve`, or gesture threshold changed.
- [ ] No `Semantics` label changed.
- [ ] No `DateTime.now()` introduced.
- [ ] No golden file changed.

### 6.3 Device gate (Flutter tasks marked "device")

Only after the owner hands over the phone in the current session:

1. Confirm focus: `adb shell dumpsys window | grep -E 'mCurrentFocus|mFocusedApp'` shows `com.empover.katalist.dev`.
2. Install the profile build: `flutter run --profile -d <usb id> --dart-define-from-file=../../config/pixel.json`.
3. Take before and after screenshots of the edited screen at the same scroll position: `adb exec-out screencap -p > <path>.png`.
4. Compare them pixel by pixel (for example, with a small Node or Python script that reports the number of differing pixels; run Python with `-I`). Dynamic content (clock in the status bar) may differ; crop the status bar before comparing.
5. Record frame timings (Section 7.2) before and after.

### 6.4 Improvement gate

A change that passes the visual gates but shows **no measured improvement** is still reverted, unless it is a pure measurement or test change. Use at least 5 samples per side and the comparison method in Section 7.3. "No improvement" includes "within noise".

---

## 7. Phase 1 — Measure before changing anything

### Task W1.1 — Web bundle baseline (checks 11, 22, 35, 44)

**Steps:**
1. `npm run build`. Locate the client output directory (inspect the build log; with the Vercel preset it is under `.vercel/output/static/` or similar; with `vite build` alone it may be `dist/client/` or `.output/public/`). Record the actual path.
2. For every JavaScript and CSS file in the client output, record raw, gzip, and Brotli size. Manual method:
   ```bash
   for f in $(find <client-dir> -name '*.js' -o -name '*.css'); do
     printf '%s\t%s\t%s\t%s\n' "$f" "$(wc -c <"$f")" "$(gzip -9c "$f" | wc -c)" "$(brotli -c "$f" 2>/dev/null | wc -c)"
   done | sort -t$'\t' -k3 -rn > docs/performance/web-bundle-baseline.tsv
   ```
   (If `brotli` is not installed, record gzip only and note it.)
3. Determine route-level splitting: open the preview server (`npm run preview`), load `/` in Chromium with DevTools Network (or Playwright `page.on('request')`), and list every JS file requested for the first paint of `/`, `/lists`, `/buckets`, `/team`, `/me`. If navigating from `/` to `/me` downloads a new chunk, splitting is active.
4. For the five largest chunks, find which modules they contain. Manual method: search each chunk for distinctive strings, for example `ProseMirror`, `tiptap`, `gsap`, `GreenSock`, `pdfjs`, `html-to-image`, `tus`, `Radix`, `lucide`, `date-fns`, `zod`. Optional: temporarily add `rollup-plugin-visualizer` **only in the perf worktree, uncommitted**, and remove it after the run.
5. Write findings to `docs/performance/web-baseline.md` under "Bundle", with evidence labels.

**Done when:** You know the initial JS and CSS bytes for each main route and which heavy libraries ship on first load.

### Task W1.2 — Web runtime baseline (checks 26, 36, 37)

**Steps:**
1. Use `npm run preview` (production build), not `npm run dev`.
2. For `/`, `/lists/<id>`, `/buckets/<id>`, `/team`, `/me`, run Lighthouse 5 times each in a clean Chromium profile with desktop settings, and 5 times with mobile throttling (`npx lighthouse <url> --preset=desktop --output=json --output-path=...`). Authenticated pages need the demo session; use a Playwright script that signs in, then calls Lighthouse through `playwright-lighthouse` **only if already installed**; otherwise record Performance traces with Playwright (`page.context().tracing` plus `chrome.tracing` categories) and read LCP, CLS, and long tasks from them.
3. Record interaction latency for these interactions, 5 runs each, using the Event Timing API in the page (`new PerformanceObserver(...).observe({ type: 'event', buffered: true, durationThreshold: 16 })`):
   - typing 20 characters into the Magic Box;
   - opening a Thing detail from the Court;
   - switching list tabs;
   - opening the notification panel;
   - dragging a Court card to a bucket (if automatable).
4. Record React commit counts and durations with the React Profiler for the same interactions. Method: in the perf worktree only, wrap the app root in `<Profiler id="app" onRender={...}>` behind `import.meta.env.VITE_PERF_PROFILE === 'true'`, log to `window.__perf`, and read the log from Playwright. This wrapper may be committed because it is inert unless the flag is set; ask the owner first.
5. Count renders per second while idle on `/` for 10 seconds (detects timer-driven re-render storms, F10).
6. Write everything to `docs/performance/web-baseline.md` with medians and min/max.

**Done when:** Each listed page and interaction has median numbers from at least 5 runs.

### Task W1.3 — Web network baseline (checks 3, 32, 41)

**Steps:**
1. With the demo session on the preview build, record every request during the first 10 seconds of `/`, `/lists/<id>`, `/buckets/<id>`.
2. Group requests by URL and query. Mark duplicates (same URL and body within the same page load) and waterfalls (request B starts only after request A ends, but B does not use A's result).
3. Write a table: endpoint, count, start time, end time, initiator component (use DevTools initiator or React Query devtools query key), duplicate yes/no, waterfall yes/no.

**Done when:** Duplicates and waterfalls are listed with evidence. Backend-side fixes go to the companion backend plan, not here.

### Task M1.1 — Flutter baseline (device; needs phone handoff)

**Steps:**
1. Locate the single `DateTime.now()` (M11) and record its file and purpose.
2. Build and install a **profile** build (Section 6.3).
3. For each scenario, record frame build and raster times with `flutter run --profile` plus DevTools Performance view, or with an `integration_test` driver that uses `binding.traceAction` and `FrameTiming` callbacks (`SchedulerBinding.instance.addTimingsCallback`). Scenarios:
   - Court: 10 slow swipes right (Catch), 10 swipes left (Snooze hint only, cancel before release), 10 vertical drags through the deck;
   - Lists screen: fling scroll top to bottom and back, 5 times;
   - List detail: scroll each tab;
   - Team screen and Shared files: fling scroll;
   - switching bottom-nav tabs 20 times (the blurred bar, M8).
4. Record per scenario: average and 90th/99th percentile build time, raster time, and the count of frames over 8.33 ms (120 Hz budget) and over 16.67 ms.
5. Record cold start time: `flutter run --profile --trace-startup` and read `build/start_up_info.json`.
6. Record memory after 5 minutes of use (DevTools Memory) to check for growth (check 39).
7. Write everything to `katalist_mobile/docs/performance/mobile-baseline.md`.

**Done when:** Every scenario has numbers from at least 5 runs. If the phone is not handed over, mark the task "blocked — device" and run only the non-device Flutter tasks later in this plan; they must then pass on golden and analyzer evidence alone and stay labelled `suspected` until device numbers exist.

### Task P1.9 — Rank and confirm the work list

**Steps:**
1. Combine W1.1–W1.3 and M1.1 into `docs/performance/findings.md`. One row per finding: ID, platform, check ID, evidence level, measured cost, candidate fix, task reference in this plan.
2. Sort by measured user impact. Remove from execution any later task whose target shows no measurable cost; mark it "not needed — no measured cost".
3. Show the ranked list to the owner before starting Phase 2 if any planned task touches more than three files.

---

## 8. Phase 2 — Web delivery (bytes and loading)

Before each task: re-read rule 1.4. After each task: run the Section 6.1 gate, then re-run the relevant W1 measurement 5 times and compare.

### Task W2.1 — Route-level code splitting (check 22)

**Run only if** Task W1.1 showed that all routes share one large entry chunk.

**Steps:**
1. Read the TanStack Router documentation for the installed version of `@tanstack/router-plugin` and `@tanstack/react-start` (check `node_modules/@tanstack/router-plugin/package.json` for the version) to learn how automatic code splitting is enabled in TanStack Start. Do not guess the option name; confirm it in the installed package's types or docs.
2. Enable automatic route splitting through the documented option. Do not rename route files by hand.
3. Rebuild and confirm per-route chunks exist.
4. Confirm that navigation does not show a blank frame: run the visual suite and the existing `preview-desktop` suite. Add one Playwright check that navigates `/` → `/lists` → `/buckets` → `/me` and asserts that the previous screen stays visible until the next screen renders (take a screenshot right after click and assert it equals either the old or the new screen baseline, never a blank page).
5. If the router supports intent preloading (`defaultPreload: 'intent'`), consider it only as a separate follow-up task, because it adds network requests; measure them.

**Done when:** Initial JS for `/` drops by a measured amount, visual suites pass, and navigation never shows a blank frame.

**Stop if:** Splitting changes `<head>` output, SSR markup, or causes hydration warnings in the console.

### Task W2.2 — Defer heavy, interaction-only modules (checks 11, 22, 35)

**Candidates (verify each with W1.1 data first):**

| Module | Current static importers | Visible on first paint? | Action if it ships on first load |
|---|---|---|---|
| `@tiptap/*` (editor) | `ThingDescription.tsx`, `BucketNotesWorkspace.tsx`, `description/document.ts` | The **read view** (`DescriptionReadView.tsx`) may be visible inside Thing detail; the **editor** appears only after the user clicks to edit | Split only the editor component. Keep the read view synchronous unless it is also only shown after a click. Prefetch the editor chunk on `pointerenter`/`focus` of the description area. |
| `gsap` | `MagicBox.tsx`, `CourtLaneStack.tsx`, `CourtFocusView.tsx`, `CompactThingReferenceCard.tsx`, `routes/buckets.index.tsx` | Yes, motion runs on Court | **Do not defer.** First-motion frames could be lost. Record only. |
| `html-to-image` | `catchup/brief-genie-warp.ts` | Used during a Brief Genie warp effect | Convert to `await import('html-to-image')` inside the function that captures, **only if** the capture already runs asynchronously after a user action and you start the import earlier (when the Catch Up overlay mounts). Motion sampling (P0.4) must still pass. |
| `tus-js-client` | `buckets/use-bucket-note-files.ts` | Never; used only during upload | Convert to a dynamic import inside the upload function. Safe: upload already shows progress UI after the user selects a file. |
| Call stack (`features/calls/*`, `ListCallPanel.tsx`, `call-room.ts`) | check importers | Only during a call | If statically imported into the list route, lazy-load the call panel; prefetch on hover of the call button and on incoming ring. The ring UI (`CallRingProvider.tsx`) must stay synchronous so that an incoming call is never delayed. |
| `react-day-picker` | `components/ui/calendar.tsx` | Only in date pickers | Lazy-load the popover content; prefetch on trigger focus/hover. |
| `@electric-sql/pglite`, `pg`, `kysely`, `better-auth` server parts, `firebase-admin` | `src/lib/db.ts`, `src/lib/auth/*`, `src/lib/fcm.server.ts` | Server only | **Verify they are not in any client chunk** (search client output for `PGlite`, `pg-protocol`, `firebase-admin`). If one is, fix the import boundary (for example, ensure the file name ends in `.server.ts` or is only imported from server code). This is a correctness and size issue. |

**Steps for each candidate (one commit per candidate):**
1. Confirm from W1.1 that the module is in a first-load chunk. If not, skip it.
2. Make the smallest edit: dynamic `import()` inside an event handler, or `React.lazy` plus an explicit `preload()` function called on intent.
3. Keep the original component name and props. Keep `fallback={null}` only where the old code rendered nothing at that moment.
4. Run the Section 6.1 gate and the motion sampling for the affected interaction.
5. Measure first-load JS again.

**Done when:** Each deferred module is out of the first-load chunk, no visual or motion diff exists, and first-load bytes dropped by a measured amount.

### Task W2.3 — Lossless image optimization (check 2)

**Goal:** Fewer bytes with byte-identical decoded pixels.

**Steps:**
1. Find which public images the app actually renders: grep `src/` for each file name in `public/` (F14). Images not referenced (for example, possibly `coey-preproduction/*`) are reported in `findings.md` as "unreferenced — owner decision". Do not delete or move them.
2. For referenced PNGs: losslessly recompress with `oxipng -o max --strip safe` (or `zopflipng` if installed). For referenced JPEGs: `jpegtran -copy none -optimize -progressive`. Do not install tools without asking; check with `which oxipng jpegtran zopflipng` first.
3. Prove pixel identity for each file: decode old and new to raw RGBA and compare hashes. Example with ImageMagick if available: `magick old.png rgba:- | shasum` vs `magick new.png rgba:- | shasum`. Hashes must match exactly. If a tool is missing, write a small Node script with an existing dependency, or stop and ask.
4. Note that `--strip safe` and `-copy none` remove metadata such as color profiles. If a file has an embedded ICC profile other than sRGB, keep the profile (`--strip none` / `-copy icc`), because removing it can change displayed colors.
5. Run the visual suite.
6. Record before and after bytes per file.

**Out of scope (needs owner approval with a side-by-side report):** resizing the 460–510 KB avatar JPEGs to their maximum displayed size, or converting `welcome-hero.png` to AVIF/WebP. Prepare the proposal in `findings.md` with the largest rendered size of each image (measure `naturalWidth` vs the element's rendered width × device pixel ratio) and the projected savings.

**Done when:** Every referenced image is losslessly minimized with matching pixel hashes.

### Task W2.4 — Offscreen image attributes (checks 2, 15, 37)

**Steps:**
1. List every `<img>` rendered in the visual-suite surfaces (Playwright: `page.$$eval('img', ...)` collecting `src`, `loading`, `decoding`, `width`, `height`, `fetchpriority`, bounding box, and whether it is in the first viewport).
2. For images **below the first viewport** that lack `loading="lazy"`: add `loading="lazy"` and `decoding="async"` only if the element already has explicit width and height (or its size is fixed by CSS), so that no layout shift occurs.
3. For the largest image **in** the first viewport (the LCP candidate, for example `welcome-hero.png` on `/welcome`): do not lazy-load it. If W1.2 shows it is the LCP element and loads late, add `fetchpriority="high"`. This does not change pixels.
4. Run the visual suite and confirm CLS did not increase (W1.2 method).

**Done when:** Offscreen images are lazy without layout shift, and the LCP image is never lazy.

### Task W2.5 — Static asset caching and compression on the deployed host (checks 9, 27)

**Steps:**
1. Find how the Vercel build sets cache headers for hashed assets. Inspect the build output (`.vercel/output/config.json` if present) for `headers` or `routes` entries covering `/assets/*`.
2. Run `npm run preview` and fetch one hashed JS asset with `curl -sI -H 'Accept-Encoding: br, gzip' http://localhost:8080/assets/<file>.js`. Record `cache-control`, `content-encoding`, `vary`.
3. Do **not** edit `vercel.json` or hosting configuration in this plan (Section 2, rule 2). If hashed assets are not `immutable` on Vercel, or are not compressed, write the finding with evidence and a proposed change for the owner.

**Done when:** The caching and compression state of hashed assets is documented with evidence.

### Task W2.6 — Fonts (checks 29, 33) — report only

**Steps:**
1. Measure the Google Fonts stylesheet request in W1.2 traces: blocking time and bytes.
2. Note that browsers download only font files actually used on the page, so the five families cost mainly CSS bytes and one render-blocking round trip.
3. Write options for the owner in `findings.md`, each with its visual risk:
   - Self-host the same font files with the same `@font-face` descriptors and `font-display: swap` (removes a third-party origin; same glyphs; risk: subtle differences if versions differ — must compare pixels).
   - Load the non-default families only when the user selects them (risk: a swap flash when the user changes preference).
4. Do not implement any option.

---

## 9. Phase 3 — Web rendering and interaction

Before each task: run the React Profiler measurement from W1.2 for the affected interaction. After each task: run the Section 6.1 gate and re-measure.

### Task W3.1 — Isolate periodic timers (checks 26, 36)

**Targets (F10):** `ListCallPanel.tsx:292`, `use-otp-sign-in.ts:259`, `CatchUpNavCapsule.tsx:102`, `use-list-meetings.ts:55`, `use-nudges.ts:60`, `CodeActivityWorkspace.tsx:48`.

**Steps for each target:**
1. Determine which components re-render on each tick (React Profiler "Why did this render?" or commit logs from W1.2).
2. If the tick re-renders a large tree (for example, the whole `ListCallPanel` every second just to update the elapsed time), extract a small leaf component (for example, `<CallElapsed startedAt={...} />`) that owns the timer and renders the same text node with the same element type, class names, and position.
3. The rendered DOM must be identical: same element, same classes, same text. Confirm with the visual suite and, for screens not in the suite, a one-off Playwright DOM snapshot comparison (`page.locator(...).innerHTML()` before and after).
4. Do not change tick intervals.

**Done when:** Each tick re-renders only the leaf, with measured fewer component renders per tick.

### Task W3.2 — Targeted memoization of list rows and cards (check 26)

**Candidates:** `components/katalist/ThingRow.tsx` (used by `routes/index.tsx` and `BucketThingsTable.tsx`), `features/court/CourtThingCard.tsx`, `features/court/ThingStackCard.tsx`, `features/catchup/CatchUpStackCard.tsx`, rows in `features/code-activity/workspace/WorkspaceList.tsx`, `features/hub/components/HubSidebar.tsx`.

**Steps for each candidate:**
1. Use W1.2 Profiler data: does the row re-render when its own data did not change (for example, when the parent's search text, hover state, or selection changes)? If no, skip.
2. Find why props change identity. Common causes: inline arrow callbacks (`onSelect={(t) => setSelectedId(t.id)}` at `routes/index.tsx:544`), object literals created each render, derived arrays rebuilt each render.
3. Fix in the parent first: `useCallback` for callbacks, `useMemo` for derived arrays, stable keys. Then wrap the row in `memo`.
4. Never pass a custom comparison function that ignores a prop the row reads. If you write a comparator, list every prop it compares in a comment, and add a unit test in `scripts/` that renders the row twice with each prop changed and asserts it re-renders.
5. Watch for stale closures: a memoized row must still call the latest handler. Prefer passing an ID plus a stable handler.

**Done when:** Measured re-render counts drop for the target interaction, and visual plus behavior suites pass.

**Stop if:** Memoization requires restructuring state ownership across more than two files. Record it and move on.

### Task W3.3 — Context and store fan-out (check 26)

**Targets:** `features/context/AppContextProvider.tsx` (also listed in F11), the identity and realtime providers in `features/realtime/`, any `zustand` store selected without a selector (search `useStore()` patterns with no argument, or `useXStore((s) => s)`).

**Steps:**
1. For each provider, check whether its `value` is a new object every render. If yes, wrap it in `useMemo` with the correct dependencies.
2. If one context mixes fast-changing and slow-changing values, and Profiler data shows unrelated consumers re-rendering, split it into two contexts **while keeping the existing hook API** (the old hook returns the merged value) so that call sites do not change unless you migrate them one by one.
3. For zustand, replace whole-store subscriptions with field selectors; use `useShallow` (from `zustand/react/shallow`, available in zustand 5) for multi-field selections.

**Done when:** Measured consumer re-renders drop; no consumer reads a stale value (behavior suite passes).

### Task W3.4 — Duplicate reads and effect-driven fetching (checks 3, 32)

**Inputs:** W1.3 duplicate/waterfall table and the F11 file list.

**Steps for each confirmed duplicate:**
1. Identify both requesters. If both use React Query with different keys for the same data, unify the key through a shared query factory in the feature's existing hooks module.
2. If a component fetches in `useEffect` and another uses React Query for the same data, move the effect fetch to the same `useQuery` **only if** the loading UI stays identical: the component must show exactly the same skeleton or empty state for the same duration class. React Query returns cached data synchronously on remount, which can **remove** a skeleton that used to flash. Removing a flash is a visible change. Ask the owner whether removing a redundant skeleton flash is acceptable before doing it; the default answer is "no, keep it identical".
3. Do not change `staleTime` globally. A per-query `staleTime` is allowed only when realtime invalidation (`RealtimeInvalidationProvider.tsx`, `event-invalidation-map.ts`) already covers that table, so freshness is unchanged. Verify the table is in `WATCHED_TABLES`.
4. For waterfalls where the second request does not depend on the first: start both in parallel (`Promise.all` or two `useQuery` calls instead of `enabled` chaining). Keep error handling identical.

**Done when:** Measured request count or critical-path time drops; loading sequence is unchanged; visual and behavior suites pass.

### Task W3.5 — Magic Box typing latency (checks 4, 26, 36)

**Run only if** W1.2 shows typing interactions above 100 ms median or long tasks during typing.

**Steps:**
1. Profile 20 keystrokes. Identify work done per keystroke (parsing, Coey interpretation in `magic-box-entry.ts`, `domain/coey/*`, entity matching, re-rendering `MagicBox.tsx` 1585 lines).
2. Options, smallest first:
   - Move expensive derived values behind `useMemo` keyed on the input.
   - Use `useDeferredValue` for **non-input** derived UI (suggestion lists). The input itself must stay synchronous. Note: `useDeferredValue` can show a stale suggestion list for a frame; that is a visual timing change. Prove with the motion/visual suite and a recorded typing trace that the final rendered state per keystroke is identical once idle, and ask the owner if any intermediate frame differs.
   - Split the input subtree from the result subtree so typing does not re-render the results panel.
3. Do not add debouncing that delays any visible feedback. Debouncing **network** calls is allowed only if the UI already waits for the network result before showing it.

**Done when:** Measured INP for typing drops with no visual change.

### Task W3.6 — React Compiler evaluation (check 26) — optional, owner approval required

React 19 supports the React Compiler as a Babel plugin. It may change render timing in components that rely on unusual patterns. Ask the owner first. If approved:

1. Read current React Compiler documentation for setup with `@vitejs/plugin-react` and for opt-in by directory.
2. Enable it for **one** directory first (for example, `src/features/court/`).
3. Run every gate plus Profiler comparison.
4. Expand directory by directory, one commit each.

---

## 10. Phase 4 — Flutter rendering and smoothness

Before each task: confirm golden coverage from P0.6. After each task: run the Section 6.2 gate; for tasks marked **device**, also the Section 6.3 gate and re-measure the M1.1 scenario.

### Task M2.1 — `const` constructors and analyzer-guided cleanup

**Steps:**
1. Check `analysis_options.yaml` for `prefer_const_constructors`, `prefer_const_literals_to_create_immutables`, and `prefer_const_constructors_in_immutables`. If these lints are not enabled, ask the owner before enabling them (they change lint output for all packages).
2. If approved, enable them, then fix with `dart fix --apply` per package, reviewing the diff. `const` does not change pixels.
3. Run `dart run melos run verify`.

**Done when:** Lints pass with zero infos and all goldens are unchanged.

### Task M2.2 — Riverpod `select` for wide providers (M5)

**Steps:**
1. Find screens where a large widget watches a provider but uses one or two fields (search `ref.watch(` in files with `build` methods over 100 lines: `court_screen.dart`, `shared_files_screen.dart`, `thing_detail_sheet.dart`, `list_detail_screen.dart`, `nudges_screen.dart`, `profile_sheet.dart`, `team_providers.dart` consumers).
2. Confirm with DevTools "Track widget rebuilds" (device) or a widget test counting builds that the widget rebuilds when unrelated fields change.
3. Replace with `ref.watch(provider.select((s) => s.field))`. For multiple fields, select a record `(s.a, s.b)`; records compare by value.
4. Add a widget test that changes an unrelated field and asserts the widget does not rebuild (count builds with a test-only callback or `debugOnRebuildDirtyWidget` where practical).

**Done when:** Measured rebuild counts drop; goldens unchanged.

### Task M2.3 — Builder lists for long data lists (M4, rule 1.5)

**Steps for each `ListView(children:)` in M4:**
1. Read the file. Classify the list: fixed content (forms, profile sections) or data rows (lists, files, members, messages).
2. Skip fixed-content lists and lists that normally have fewer than ~15 rows. Expected skips: `new_list_screen.dart:105` (form), `group_info_screen.dart:71`, `contact_profile_screen.dart:85` (profile sections) — confirm by reading.
3. Check for a `Scrollbar` or `RawScrollbar` ancestor. If present, skip and record (scrollbar thumb size would change).
4. For data lists: convert to `CustomScrollView` with `SliverToBoxAdapter` for the fixed header parts (same widgets, same padding — move the `ListView` padding to a `SliverPadding` with identical `EdgeInsets`) and `SliverList.builder` (or `SliverList.separated` if separators exist) for the rows. Keep `physics` identical (for example, `AlwaysScrollableScrollPhysics` at `lists_screen.dart:120`). Keep `RefreshIndicator` wrappers identical.
5. Keep keys: if rows had `key:` values, keep them; if rows are reorderable or animated, keep `ValueKey(id)`.
6. Run the static and scrolled goldens. Both must be pixel-identical.
7. (Device) Re-measure the fling scenario.

**Done when:** Each converted list passes static and scrolled goldens, and the device fling scenario shows fewer janky frames or lower build times. Revert conversions with no measured benefit.

### Task M2.4 — Court drag frame cost (M7) — device

**Context:** During a drag, `ValueListenableBuilder` rebuilds an `Opacity` + `Transform.translate` + `Padding` subtree per frame (`court_screen.dart:1349`, `:1377`; `card_stack.dart:375`). The `child` is passed through correctly, so the card content itself is not rebuilt. The cost may already be small.

**Steps:**
1. Measure first (M1.1 Court scenario). If 99th percentile build plus raster is under the 8.33 ms budget, record "no action needed" and stop this task.
2. If over budget, use DevTools to find whether the cost is build (widget rebuild) or raster (opacity layer, card shadows).
3. Build-side options that keep pixels identical:
   - Wrap the moving card `child` in `RepaintBoundary` so that translating it does not repaint its contents (check whether one of the 7 existing boundaries already covers it).
   - Replace `Opacity` driven by a `ValueListenable` with `FadeTransition` driven by an `Animation<double>`: only possible if you can adapt the listenable into an `Animation<double>` without changing the value curve. One way: a small `Animation<double>` subclass that wraps the `ValueListenable<double>` and maps it through the same `DeckMotion.fromShift(...).nextFullOpacity.clamp(0, 1)` function. Add a unit test that the mapped value equals the old expression for 100 sample shifts in [-1, 1].
   - Replace `Transform.translate` inside the builder with `Transform` using the same offset; no benefit — skip.
4. Raster-side options are **red list** if they change shadows, blur, or clipping. Do not touch them.
5. Run goldens for the Court screen (static and mid-drag goldens if they exist; add a mid-drag golden in P0.6 if missing).
6. Device: re-measure. Keep only changes with measured improvement.

**Done when:** Court drag frames meet the 120 Hz budget at the 90th percentile, or measured improvement is recorded and the remaining cost is documented.

**Stop if:** Any change alters swipe thresholds, release labels ("Release to catch/sort/snooze"), haptics, or card motion. Those are owner-specified behaviors.

### Task M2.5 — Bottom navigation blur cost (M8) — device

**Steps:**
1. Measure tab switches and list scrolling with the bottom nav visible (M1.1). Record raster time.
2. If raster time is over budget, check whether the installed Flutter SDK provides `BackdropGroup` and `BackdropFilter.grouped` (search the SDK: `grep -rn "class BackdropGroup" $(dirname $(which flutter))/../packages/flutter/lib`). These share one backdrop pass among filters and are designed to render identically.
3. If available and if there is more than one `BackdropFilter` on screen at once, adopt the grouped form. If there is only one, grouping has no benefit — skip.
4. Wrap the scrolling content under the nav (not the nav itself) in `RepaintBoundary` only if DevTools shows the content repaints unnecessarily; a boundary does not remove the blur's backdrop read.
5. Never change `sigmaX`, `sigmaY`, tint, or opacity of the bar.
6. Golden for the bottom nav must be pixel-identical.

**Done when:** Measured raster improvement with identical goldens, or documented "no safe improvement available".

### Task M2.6 — Decode-size hint for list cover avatars (M10) — device

**Context:** `list_widgets.dart:268` decodes a network image at full resolution into a small square with `BoxFit.cover`.

**Steps:**
1. Measure memory and raster time on the Lists screen with several covers (M1.1).
2. A `cacheWidth` alone can blur landscape images under `BoxFit.cover`, because the decoded height would be smaller than the box. To stay sharp for any aspect ratio, the shorter decoded side must be at least `size × devicePixelRatio`. Because the aspect ratio is unknown before download, the safe option is `ResizeImage(NetworkImage(url), width: px, height: px, policy: ResizeImagePolicy.fit)` **only if** you verify in the installed SDK what `fit` does when both sides are given (it fits inside the box, which makes the shorter side too small for `cover`). If no policy guarantees a shorter side ≥ target, do not change this site.
3. Alternative that is always sharp: decode at `2 × size × devicePixelRatio` on the width only. This still reduces memory for large covers. Verify on device with before/after screenshots at the same scroll position (Section 6.3); any differing pixel in the cover area fails the task.
4. Leave `file_preview.dart:258` unchanged (full-screen preview with zoom).

**Done when:** Measured memory reduction with zero differing pixels on device screenshots, or "no safe change" is documented.

### Task M2.7 — Startup work (device)

**Steps:**
1. From `start_up_info.json` (M1.1), record time to first frame.
2. Read `apps/katalist/lib/main.dart` and providers that initialize at startup (Supabase init, drift database open in `kt_cache`, realtime subscription in `app/realtime.dart`, fonts).
3. Allowed: start independent async initializations in parallel (`Future.wait`) when neither depends on the other; defer non-first-screen work (for example, realtime subscription for tabs not visible) to after the first frame **only if** the first screen does not show any data from it. The splash and first screen must look identical and appear no later than before.
4. Forbidden: changing the splash, changing what the first screen shows, removing cache-first reads.

**Done when:** Measured time to first frame drops; first-screen golden unchanged; device screenshot of the first screen identical.

---

## 11. Phase 5 — Regression protection and hand-off

### Task P5.1 — Keep the gates

1. Ensure `tests/e2e/visual/` runs locally with one command and document it in `tests/e2e/visual/README.md`.
2. Add `docs/performance/README.md` explaining how to re-run W1.1, W1.2, W1.3 and M1.1, where baselines live, and the rule that baselines are only re-captured on purpose with owner approval.

### Task P5.2 — Final report

Write `docs/performance/2026-11-zero-visual-diff-report.md` (web) and `katalist_mobile/docs/performance/report.md` (mobile) using this template:

```markdown
# Performance results — <platform>

## Summary
- Changes shipped: <n> (list task IDs)
- Changes reverted (no measured gain or visual diff): <n> (list task IDs with reason)
- Deferred for owner decision: <n> (list)

## Visual integrity
- Visual suite: <n> screenshots, 0 differing pixels (command and run date)
- Motion samples: <n>, 0 differing pixels
- Flutter goldens: <n>, 0 changed
- Device screenshot comparisons: <n>, 0 differing pixels (or "not run — device unavailable")

## Measured changes (median of >= 5 runs; min–max in brackets)
| Metric | Before | After | Change | Evidence file |
|---|---|---|---|---|

## Findings not acted on
| ID | Check | Evidence level | Reason |
|---|---|---|---|

## Limitations
- <what was not measured and why>
```

Never write a speedup that is not in the measured table. Never round "within noise" into "faster".

---

## 12. Task ledger

Tick only when **Done when** is met. Add the evidence path after each tick.

**Phase 0 — Safety net**
- [ ] P0.1 Clean isolated web starting point —
- [ ] P0.2 Flutter recovery point —
- [ ] P0.3 Web visual-regression harness (3 clean runs) —
- [ ] P0.4 Web motion sampling (3 clean runs) —
- [ ] P0.5 (Optional) performance-audit skill installed —
- [ ] P0.6 Flutter golden coverage for touched screens —

**Phase 1 — Measure**
- [ ] W1.1 Web bundle baseline —
- [ ] W1.2 Web runtime baseline —
- [ ] W1.3 Web network baseline —
- [ ] M1.1 Flutter device baseline —
- [ ] P1.9 Ranked findings approved —

**Phase 2 — Web delivery**
- [ ] W2.1 Route-level code splitting —
- [ ] W2.2 Deferred interaction-only modules (one line per module) —
- [ ] W2.3 Lossless images —
- [ ] W2.4 Offscreen image attributes —
- [ ] W2.5 Asset caching and compression documented —
- [ ] W2.6 Font options documented —

**Phase 3 — Web rendering**
- [ ] W3.1 Timers isolated —
- [ ] W3.2 Row and card memoization —
- [ ] W3.3 Context and store fan-out —
- [ ] W3.4 Duplicate reads and waterfalls —
- [ ] W3.5 Magic Box typing —
- [ ] W3.6 (Optional) React Compiler —

**Phase 4 — Flutter**
- [ ] M2.1 `const` cleanup —
- [ ] M2.2 Riverpod `select` —
- [ ] M2.3 Builder lists —
- [ ] M2.4 Court drag frame cost —
- [ ] M2.5 Bottom nav blur —
- [ ] M2.6 Cover avatar decode size —
- [ ] M2.7 Startup —

**Phase 5 — Hand-off**
- [ ] P5.1 Gates documented —
- [ ] P5.2 Final reports —

---

## 13. Questions that must go to the owner (ask, then wait)

Ask these only when the related task is reached. Ask at most three at once.

1. P0.1: Which starting commit, and worktree or same tree?
2. P0.2: Initial local commit in `katalist_mobile/`, or a copied backup?
3. P0.3: Which viewports for the visual suite (desktop only, or also tablet and phone)?
4. P0.5: Install the third-party `performance-audit` skill?
5. P0.6 / any commit: Permission to commit, and to which branch?
6. M1.1: Phone handoff for device measurements.
7. W2.3: Lossy image work (resizing avatars, converting `welcome-hero.png`) — proposal attached.
8. W2.5 / W2.6: Hosting header changes and font loading options — proposals attached.
9. W3.4: May a redundant skeleton flash be removed? (Default: no.)
10. W3.6: Enable React Compiler for one directory?
11. M2.1: Enable `prefer_const_*` lints?
12. Findings F7 (unused `recharts`, `matter-js`, `cmdk`) and unreferenced `public/` images: remove or keep?

---

## 14. Common mistakes to avoid (read before each phase)

1. **Measuring the dev server.** `npm run dev` and Flutter debug mode are much slower than production and distort results. Use `npm run preview` and `flutter run --profile`.
2. **One sample.** A single run proves nothing. Use at least 5 per side; report medians and ranges.
3. **Updating snapshots to make a test pass.** That hides a visual change. Never update snapshots or goldens after Phase 0.
4. **Lazy-loading something visible.** It causes a blank or fallback frame. Re-read rule 1.4.
5. **Memo with a wrong comparator.** It shows stale data. Prefer stable props over custom comparators.
6. **Changing React Query freshness.** It changes when data appears. Do not change global `staleTime`.
7. **`ListView.builder` under a scrollbar.** The thumb size changes. Re-read rule 1.5.
8. **Lossless tools that strip color profiles.** Colors shift on wide-gamut screens. Keep non-sRGB profiles.
9. **Fixing unrelated problems.** Record them in `findings.md`; do not fix them in this plan.
10. **Touching the backend.** It belongs to `2026-11-03-backend-performance.md`.
11. **Sending input to the phone without checking focus.** It is the owner's personal device.
12. **Claiming success without numbers.** Every "faster" needs a row in the measured table.
