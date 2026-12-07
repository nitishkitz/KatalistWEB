# Katalist web and mobile code review (7 December 2026)

**Scope:** KatalistWeb_dev (branch `chore/repo-cleanup-20261103`, including about 170 uncommitted files) and katalist_mobile (`main`, commit `ec07214`).

**Method:** the review covered five areas, read-only:
1. Web structure and hygiene.
2. Web Magic Box and Coey correctness.
3. Web automated checks.
4. Mobile code review.
5. Web and mobile parity.

The headline findings were then re-checked by hand. Findings marked **[verified]** were confirmed directly in code or build output. Severity reflects reviewer judgement and the team may weigh it differently.

**Path prefixes:** `W:` is KatalistWeb_dev and `M:` is katalist_mobile.

---

## 1. Executive summary

Both apps are functionally rich, and their core logic is well tested: web 1,936 of 1,937 tests pass, and mobile 2,686 of 2,687 pass. The mobile analyzer is clean. The problems are concentrated in five areas:

1. **Production does not run the code that development runs.** Three web API endpoints are served by older, unguarded handlers in production. **[verified]**
2. **Magic Box routing and recovery bugs on both platforms.**
   - Tosses get misrouted to Coey.
   - Mobile ignores the List or Bucket you toss from.
   - Text typed while a toss is sending is lost.
   - Retries silently drop attachments.
3. **The web and mobile apps disagree on shared behaviour.** The disagreements cover Catch lane defaults, due-date semantics, quiet hours, the session limit and device-token cleanup.
4. **Nothing is enforced.**
   - The CI workflow is not on `main` or `dev`, and `main` is unprotected.
   - Lint fails on HEAD, and typecheck fails on the working tree.
   - Several migrations exist only on UAT or are untracked.
5. **Repository disorder.**
   - About 10.4 GB of local artefacts, plus a 7 GB `.git`.
   - Four sibling copies of the web repo.
   - About 75 planning documents in six places.
   - API handlers in three places.
   - A dormant second database stack.
   - Demo fixtures shipped in production code.

| Area | Health | Main concern |
|---|---|---|
| Web unit tests | Good (1 flaky) | 14% of test files only grep source text |
| Web typecheck / lint | Failing | 2 type errors (uncommitted); 2 lint errors on HEAD |
| Web CI | Not active | Workflow is absent from `main` and `dev` |
| Mobile analyze / tests | Good (1 flaky) | Fixed real-time waits make tests timing-dependent |
| Magic Box (web) | Fragile | Misrouting, stuck drafts, request size limits |
| Magic Box (mobile) | Fragile | List/Bucket context ignored, lost edits, offline drops |
| Parity | Partial | 14 contract drifts; push is missing on mobile |
| Organisation | Poor | See section 7 |

---

## 2. Critical and high-priority fixes (do these first)

| # | Platform | Issue | Location |
|---|---|---|---|
| 1 | Web | **Production uses the wrong API handlers.** Nitro registers `server/api/assistant/query.post.ts` (23 lines, no rate limit, no body bound), `nudge.post.ts` and `link-preview.get.ts` as exact routes that take priority over the richer TanStack routes in `src/routes/api/`. Development and production therefore behave differently. **[verified]** in `.output/server/index.mjs:1941-2042` | W:server/api/assistant/*, W:vite.config.ts:698-712 |
| 2 | Web | **Tosses get hijacked into Coey.** Any line starting with check/find/compare/show/get that mentions flights or photos becomes an Ask. "Check flights for the Pune visit with @Rohit by Friday" creates no Thing. **[verified]** | W:src/domain/coey/research-request.ts:2-13 |
| 3 | Web | **Work questions get answered as a "leadership" lookup.** "Who is handling the CEO deck?" returns "I can't verify the current holder of that office". **[verified]** | W:server/lib/coey/public-leadership.ts:3-9 |
| 4 | Web | **Private phrases are sent to Wikimedia.** "Show me Ramesh salary slip" auto-searches Wikimedia without a click. | W:research-request.ts:22, W:conversation/ReferenceImages.tsx:49-60 |
| 5 | Mobile | **"Toss into <List/Bucket>" ignores the List or Bucket.** `MagicBoxSheet` has no list parameter, and the route does not read query parameters. **[verified]** | M:lib/app/router.dart:105-125, M:lists/screens/list_detail_screen.dart:504, M:buckets/bucket_detail_screen.dart:330 |
| 6 | Both | **Catch pace differs.** The web sends `"next"`; mobile sends null, so the server falls back to the owner's importance. The same Catch lands in different lanes. **[verified]** | W:src/features/things/rpc.ts:253, M:lib/data/repositories/court_repository.dart:331 |
| 7 | Backend | **`device_tokens` has no DELETE policy.** Sign-out token removal silently does nothing, so pushes continue to signed-out devices. **[verified]** | W:supabase/migrations/20260917100000_device_tokens.sql:13-20 |
| 8 | Both | **The two-session limit (`enforce_device_limit(2)`) can sign the phone out.** Mobile then deletes queued offline writes on sign-out. | W:src/hooks/useSession.ts:163, M:app/data_lifecycle.dart:43-46 |
| 9 | Mobile | **Push notifications are not configured** (no Firebase). Calls ring only while the app is open. There is no Android foreground service for calls. | M:notifications/push/push_registration.dart:22 |
| 10 | Process | **No enforced quality gate.** `quality.yml` exists only on feature branches, `main` is unprotected, and lint fails on HEAD. **[verified]** | W:.github/workflows/quality.yml |

---

## 3. Magic Box: web findings

All six "important" findings were traced in code.

1. **Misrouting to Coey.** See items 2–4 above.
2. **Requests grow past the 64 KB body cap.**
   - Conversation history keeps 32 messages of 1,200 characters each.
   - Telugu or Hindi text (about 3 bytes per character) reaches roughly 115 KB.
   - After about 17 long turns, every follow-up fails with "The request is too large".
   - Locations: `W:src/domain/coey/conversation-history.ts`, `W:server/lib/assistant-limits.ts`.
3. **A thought draft can get stuck permanently in `outcome_unknown`.**
   - Any error code outside 22xxx, 23xxx, P0001 or 42501 locks the fields and hides Discard and New discussion. Only "Check / retry" remains.
   - Location: `W:src/features/court/conversation/ThoughtReview.tsx:140-150`.
4. **A retried Toss drops attachments, the Bucket link and references.**
   - When `replayed: true`, uploads, `rpcAddToBucket` and references are all skipped, but the success toast still shows.
   - Locations: `W:MagicBox.tsx` mutationFn, `W:court/coey/commit.ts:120`.
5. **The composer stays in Toss mode during a Coey discussion.**
   - Each keystroke calls `/api/coey/interpret`, and task chips overlay the conversation.
   - "Keep it to myself" turns a follow-up into a private Thing.
   - Location: `W:MagicBox.tsx:230, 643, 917, 1546`.
6. **Typing `#list` mid-discussion remounts the assistant.**
   - The running turn is cancelled, the question is re-run under the new scope, and the history switches slots.
   - Location: `W:MagicBox.tsx:524-531`.
7. **Minor issues:**
   - Duplicate turns are sent to `/prepare-thought` (`MagicBoxAssistant.tsx:505`).
   - The assignee check uses a substring match: "Raj" matches "Rajesh" (`server/lib/coey/prepare-thought.ts:56-61`).
   - There is no client `maxLength` for follow-ups over 800 characters.
   - The global host backdrop only covers the dock, because `fixed` sits inside a transformed parent (`GlobalMagicBoxHost.tsx`).
   - The legacy (non-agent) path ignores file sources and capability rules (`server/lib/assistant-stream.ts`).
8. **Auth is sound.**
   - Every `api/coey/*` and `api/assistant/*` route requires a user and uses the row-level-security client.
   - Remaining weaknesses: rate limits are per instance and in memory, `prepare-thought` returns raw error text, and owners can extend `expires_at`.

**Half-built:**
- **Durable discussions:** the migration `20261016120000_coey_conversation_drafts.sql` is untracked, both flags are off, and no expiry cleanup job exists.
- **Disabled capabilities:** flight quotes, web search and image generation or understanding are all off.
- **Leadership lookup:** supports only Japan's emperor.
- **File reading:** only `.txt`, `.csv`, `.md` and `.json`.

## 4. Magic Box: mobile findings

1. **List and Bucket context is ignored.** See item 5 in section 2.
2. **Edits typed while a toss is sending are lost.** The field is not read-only during send. The older snapshot is committed, then the text is cleared. (`M:toss/magic_box_sheet.dart:442`, `M:toss/state/toss_controller.dart:791,869`)
3. **A write submitted during an outbox replay is stranded.** `_replay()` iterates a snapshot of the queue, so a write that arrives mid-replay waits for the next reconnect, even though the device is online. **[verified]** (`M:data/offline/outbox.dart:154-157,190-194`)
4. **An offline toss silently drops files and the Bucket link.** The warning is never shown. (`M:magic_box_sheet.dart:212`, `M:toss_controller.dart:825-832`)
5. **Wrong error message for long drafts.**
   - HTTP 400/413 is shown as "Update Katalist to keep using Magic Box".
   - The 12 s interpretation timeout is never used. The real limit is about 40 s (a 20 s timeout plus one retry).
   - Location: `M:toss_controller.dart:497-499`, `M:domain/coey/config.dart:23`.
6. **A failed people load is never retried.** Every toss fails until the sheet is reopened. (`M:magic_box_sheet.dart:135`)
7. **Minor issues:**
   - Drafts are not scoped to the account, so they leak between users.
   - An asked question reappears as a draft.
   - `_runHintFix` has no error handling.
   - Mobile ignores `replayed` and does not route research requests to Ask the way the web does.

**Confirmed matching:** the `/api/coey/interpret` request body and the commit items match the web. `coey_create_things` is idempotent per profile and key.

---

## 5. Other mobile logic findings

| Severity | Issue | Location |
|---|---|---|
| Important | 35 of 39 `.family` providers lack `autoDispose`. After opening N Things, each resume triggers about 5×N refetches. | M:thing/data/thing_detail_state.dart:109+, M:lists/data/lists_providers.dart:120+ |
| Important (DST regions) | Due "Today/Past" uses `inHours ~/ 24`. A 23-hour day yields wrong labels. It also uses the device time zone, while the planner uses the profile time zone. | M:domain/due.dart:17-21 |
| Minor | Calls: when peer creation fails, the watchdog re-arms forever and timers accumulate. | M:calls/domain/call_room.dart:419-423 |
| Minor | Demo avatars (196 KB) ship in release builds. | M:pubspec.yaml assets, assets/images/fixtures/ |
| Minor | Dead providers: `quietStretchPrefixProvider`, `unreadNotificationCountProvider`, `conversationsResourceProvider`. | various |

**Checked and found sound:**
- Router redirects cannot loop.
- Database errors are guarded.
- Realtime channels are disposed.
- `js_semantics.dart` is faithful apart from two edge cases.

---

## 6. Web and mobile parity

### 6.1 Contract drift between the apps

| ID | Drift | Impact |
|---|---|---|
| D1 | Catch pace default differs (see section 2, item 6) | High |
| D2 | Catch is two non-atomic RPCs on both apps | A half-applied Catch |
| D3 | `device_tokens` has no DELETE policy | Pushes reach signed-out devices |
| D4 | Quiet hours: SQL treats "no row" as not quiet and uses the profile time zone; mobile assumes 21:00–08:00 and uses the device time zone | Inconsistent nudges |
| D5 | Date-only dues: the personal-dues SQL and `coey-status-summary.ts:92` call them overdue all day; `court-view-model.ts` and mobile call them "today" | Contradictory labels |
| D6 | Attachments: DB 20 MiB, web 50 MiB, mobile 20 MiB with a 5-file cap; the web never calls `abandon_pending_attachment` | Failed uploads, orphaned rows |
| D7 | Only mobile sends a comment `client_token` | Duplicate web comments on retry |
| D8 | Two-session limit evicts the phone | Sign-outs, lost offline writes |
| D9/D10 | The web ignores the notification `payload` and does not watch reactions in Realtime | Web is behind mobile |
| D11 | Mobile Ask sends no list/bucket scope and does not handle `scope_candidates` or `person_candidates` | Mobile cannot answer "which List?" |
| D12 | Next-day snooze uses wall-clock time on web and a fixed duration on mobile | Differs across daylight-saving changes |
| D13 | Mobile depends on UAT-only or untracked migrations (`cover_url`, replies, reactions, comment payload, personal dues) | Breaks on any database other than UAT |
| D14 | `M:docs/API_MAP.md` misstates which RPCs the web uses | Documentation drift |

### 6.2 Feature gaps

- **Missing in both apps:**
  - Accepting email or List invites.
  - A quiet-hours editor.
  - Unblock, the block list, and rotating the connect handle.
  - Server-side read state and search.
  - A scheduled escalation cron: `vercel.json` has `"crons": []`, so none of the four `/api/jobs/*` routes run.
  - A TURN credentials endpoint.
  - BRD items: Figma OAuth, the general secrets vault, project-wide search.
- **Web-only (needs a mobile decision):**
  - Bridge (assign outside Katalist), voice, link previews, reference images.
  - Thing-reference creation, linked designs, demo personas.
  - Code Activity, Designs and QA (probably web-only by design).
- **Likely missed on mobile:** cancelling meetings; renaming, pinning, moving and deleting shared files; drag-to-bucket on Court.
- **Mobile-only (web lacks):**
  - Chat replies and reactions, location sharing.
  - Cover photo upload, Bucket pinning.
  - Ask a person by DM, the attention rail, moments.
- **Mobile moments are partly wired:** `MomentHost` is mounted, but no screen uses `MomentSlot` and no events are emitted.

### 6.3 Logic implemented more than once

| Logic | Implementations | Status |
|---|---|---|
| Court view model, toss planner, calculations | Web TypeScript and mobile Dart, kept aligned by generated parity fixtures | Matching today, but nothing re-runs the fixtures when the web changes |
| Due-date semantics | 4 copies | Disagree |
| Escalation and quiet hours | 3 copies | Disagree |
| Catch Up dedupe | 3 copies | Actions match |
| Push deep links | Mobile parses web URLs | A web URL change breaks mobile routing |

---

## 7. Repository organisation

### 7.1 Clutter (local disk)

**Large local folders and files:**

| Item | Size | Notes |
|---|---|---|
| `output/` | 10 GB | 9.8 GB of it is `output/one-ball-film`. 49 files are tracked despite the ignore rule. |
| `design-previews/` | 540 MB | Not ignored |
| Root zip and jpg files | 79 MB | Not ignored |
| `.git` | 7 GB | Mostly reachable only through 5 local `refs/codex/turn-diffs/*` refs |

**Duplicated or stale set-up:**
- **Sibling copies:** `KatalistWeb_codeactivity` and `KatalistWeb_perf` are worktrees of about 950 MB each. `KatalistWeb_prod` and a Codex worktree are detached-HEAD worktrees.
- **Two lockfiles:** `bun.lock` is stale; `package-lock.json` is the real one.
- **Two deploy configs:** `netlify.toml` and `vercel.json`.
- **Stale build output:** `dist/` and `.output/`.

### 7.2 Code structure (web)

1. **API handlers live in three places:**

   | Location | Used in | Contents |
   |---|---|---|
   | `src/routes/api/**` | dev and prod | 51 files |
   | `server/api/**` | production only | 21 files |
   | Dev middleware in `vite.config.ts` | development only | Copies of five Nitro handlers; this is why `vite.config.ts` is 27 KB |

   In addition, `/api/qa/*`, `/api/things/sign-attachments` and `/api/lists/resolve-names` exist only in Nitro.
2. **Client code imports server modules.**
   - `src/features/court/assistant/sse.ts:1` and `MagicBoxAssistant.tsx:36` import from `server/lib/`.
   - `server/lib/coey/agent/agent.ts` imports from `src/domain` in the other direction.
3. **Domain types live in fixture files.** `ListRow`, `BucketCard` and `NudgeGroup` sit in `features/*/fixtures.ts`. `features/things/local-state.ts:3-10` statically imports demo fixtures and the 681-line `demo/arjun-workspace.ts`.
4. **Coey code is spread across four folders:** `court/assistant/`, `court/coey/`, `court/conversation/` and `domain/coey/`.
5. **Five Thing card or row variants exist.** `CourtThingCard.tsx` is never imported but is still being edited.
6. **16 files are never imported**, including `CourtThingCard.tsx`, `HomeArrival.tsx`, `brief-genie-warp.ts`, `lib/multiplayer/*`, `lib/auth/*`, `hooks/use-mobile.tsx` and `integrations/supabase/auth-*.ts`.
7. **About 25 dependencies are unused**, including react-hook-form, 13 Radix packages, recharts, zustand, matter-js, cmdk and vaul.
8. **Oversized files (over 1,000 lines):**
   - `MagicBox.tsx` 1,585
   - `routes/me.tsx` 1,339
   - `ThingDetailContent.tsx` 1,339
   - `CourtLaneStack.tsx` 1,218
   - `routes/lists.$listId.tsx` 1,208
   - `server/lib/assistant.ts` 1,070

   Route files should stay thin.
9. **A dormant second database stack** (Neon, BetterAuth, PGLite: `migrations/`, `scripts/migrate.mjs`, `src/lib/db.ts`, `src/lib/auth/*`) still boots PGLite on every `vite dev` and ships four production dependencies. `build` does **not** run it.
10. **`scripts/` mixes four kinds of file:**
    - 304 unit tests.
    - 7 database and operations scripts.
    - 34 live probes.
    - 4 files of build-time code that `vite.config.ts` imports (`grok-pwa-*`).
11. **Documentation is spread out:** about 75 planning documents across `docs/`, `docs/superpowers/`, `.lovable/plan`, `reports/`, `output/*.md` and the root BRD. Flutter plans that describe the code deleted on 5 December are still present.
12. **Migration ordering risk:** two untracked migrations (dated 16 and 21 October) sort earlier than the committed December migrations.
13. **Debug hygiene is clean:** 0 `console.log`, 0 TODO, 3 `as any`.

### 7.3 Code structure (mobile)

- **Mobile is in much better shape than the web repo.**
- **Oversized files:**
  - `thing_widgets.dart` 1,437
  - `thing_screen.dart` 1,122
  - `people_contacts_sheet.dart` 1,017
  - `toss_controller.dart` 916
- **Cross-feature imports:** 53 in total, with cycles between `lists` and `team` and between `auth` and `start`.
- **Misplaced design component:** the design-system input `kt_text_input.dart` lives in `features/buckets`.
- **Duplicated sheet grabber:** drawn by hand in three places.
- **Duplicated skeletons:** about 14 private skeleton widgets alongside the shared `KtSkeleton`.
- **Hard-coded design values:** 60 hard-coded colours, plus 419 numeric `EdgeInsets` against 675 token uses.

### 7.4 Proposed target layout (web)

```
/                    one lockfile, one deploy config, vite.config.ts (~80 lines, plugins only)
src/
  routes/            thin route files; routes/api/ is the ONLY HTTP layer
  components/{ui,layout,shared}
  domain/            shared pure types and logic (coey/, assistant-protocol, list/bucket/nudge types)
  features/<name>/{components,hooks,api,model,server}
  demo/              fixtures and seeds, dynamic import only behind demoEnabled()
  lib/ hooks/ integrations/ assets/
server/
  lib/{assistant/,coey/,qa/,auth/}
  routes/            Nitro-only: voice WebSocket, Supabase proxy
  middleware/
tooling/vite/        grok-pwa plugin and install page
supabase/migrations/
scripts/{ops,dev,acceptance}/
tests/{unit,support,e2e}/
docs/{product,architecture,design,coey,runbooks,reviews,plans/active,plans/archive}/
```

Do not rename `src/routes/*`, `src/router.tsx`, `src/routeTree.gen.ts` or `.lovable/`. Lovable sync depends on them.

---

## 8. Tests and quality gates

**Web results:**

| Check | Result |
|---|---|
| `npm test` | 1,937 tests, 1 flaky failure (`scripts/code-activity-workspace-ui.test.mjs:285`, passes alone); about 13 minutes |
| `npm run typecheck` | 2 errors at `src/routes/index.tsx:348-349`, caused by the uncommitted `refreshError` change in `use-court.ts`; HEAD passes |
| `npm run lint` | 2 errors on HEAD (`magic-box-calculations.ts:176`, `no-useless-escape`), plus 82 warnings, 31 of them from the ignored `.work/` folder |
| Unchecked code | `scripts/` is neither linted nor typechecked |

**Web test quality:**
- **Source-grep tests:** 43 files (14%) only check source text with regexes. This includes a security claim in `phone-sms-otp.test.mjs`.
- **Tombstone tests:** 3 files test removed features.

**Mobile results:**
- `flutter analyze`: clean.
- `flutter test`: 2,687 tests, 1 flaky failure (`toss_controller_test.dart:238`, caused by a fixed 20 ms wait used in 12 places).

**Untested high-risk areas:**
- **Database layer:**
  - The `snooze_thing` and `thing_snooze` SQL.
  - The Catch Up migrations.
  - The `catch_and_start` and `sort_thing` RPCs.
  - The recent migrations: reactions, replies, comment payload, and the profile and list cover storage policies.
- **Server jobs and push:**
  - The escalation job's working path and `CRON_SECRET` rejection.
  - The FCM enabled path and the outbox.
- **Auth and API:**
  - The auth routes, `find-phone-user`, and a real `require-user` check (currently mock-only).
  - Five `api/coey/*` routes.
- **Calls:** the offer/answer/ICE signalling flow.
- **Magic Box:**
  - The routing rules from section 3.
  - The body-size limit.
  - The stuck-draft path.
  - Replayed-toss side effects.
- **Mobile:**
  - Outbox concurrency.
  - Sign-out with pending writes.
  - Magic Box opened with List or Bucket context.
  - Due dates across daylight-saving changes.

**Migration verification:** `scripts/lib/supabase-replay.mjs` replays all 127 migrations into PGLite, which is a good base. However, nothing compares them with the remote schema, so the known drift goes undetected.

---

## 9. Recommended plan

These are recommendations for the team to confirm. Several items involve schema, auth or deployment changes.

**Phase 0: stabilise (about 1 day)**
1. Commit or park the about 170 uncommitted web files. Commit the three untracked migrations together with the tests that depend on them.
2. Fix the `use-court` type errors, the two lint errors, and the two flaky tests.
3. Merge `quality.yml` into `main` and `dev`, add `.work/**` to the ESLint ignores, and protect `main`.

**Phase 1: correctness (about 1 week)**
1. **Web API layer:** delete the three overriding `server/api` handlers, port the Nitro-only routes to `src/routes/api`, and remove the dev middleware from `vite.config.ts`.
2. **Web Magic Box:**
   - Tighten `isResearchRequest`, `referenceImageQuery` and `isCurrentLeadershipQuestion`, with tests.
   - Bound history by bytes.
   - Give the stuck-draft state an exit.
   - Make replayed tosses complete their side effects.
   - Suspend Toss interpretation during a discussion.
   - Stop `#tag` remounts.
3. **Mobile Magic Box:**
   - Pass List and Bucket context.
   - Lock the field while sending.
   - Fix the outbox replay loop (re-scan until empty).
   - Warn before sign-out deletes pending writes.
   - Surface the offline file and Bucket drops.
   - Map 400/413 correctly and honour the 12 s timeout.
   - Retry the people load.
4. **Backend:**
   - Add a `device_tokens` DELETE policy.
   - Replace the two Catch calls with one atomic `catch_and_start` RPC with a single pace default.
   - Raise or exempt the two-session limit for mobile.
   - Fix date-only due semantics in SQL and `coey-status-summary.ts`.
5. **Migration ledger:** apply the UAT-only and untracked migrations to every target database together, and record where each is applied.

**Phase 2: parity and features (2–3 weeks)**
1. **Mobile push:** set up Firebase, add `android` and `apns` blocks in `W:src/lib/fcm.server.ts`, and add a foreground service for calls.
2. **Quiet hours:** one rule and one editor.
3. **Contacts:** unblock and a block list in both apps.
4. **Mobile Ask:** scope, candidates and file sources.
5. **Web catch-up with mobile-only data:** replies, reactions, payload previews and cover upload.
6. **Mobile catch-up with web:** shared-file management and meeting cancel.
7. **Background jobs:** schedule the escalation and maintenance jobs.
8. **Server-side read state.**
9. **Mobile scope:** decide whether mobile gets Bridge, references, link previews and voice.
10. **Parity check:** add a CI job that regenerates the mobile parity fixtures from the web domain code.
11. **Mobile providers:** add `autoDispose` to family providers, and fix the due-date day calculation.

**Phase 3: organisation (in small forward commits; never force-push)**
1. Delete local artefacts and extend `.gitignore` (section 7.1). Remove the `refs/codex/turn-diffs/*` refs and run `git gc`. Prune unneeded worktrees.
2. Remove the 16 dead files and the unused dependencies.
3. Move domain types out of `fixtures.ts`, move the shared assistant protocol into `src/domain`, and load demo data dynamically.
4. Consolidate the Coey folders, and split the files over 1,000 lines and the large route files.
5. Restructure `scripts/` and `tests/`, convert the grep tests to behaviour tests, and delete the tombstone tests.
6. Archive stale documentation under `docs/plans/archive/`.
7. Mobile: move `kt_text_input` into `lib/design`, unify the sheet grabber and skeletons, and break the import cycles.

## 10. Decisions needed from the product owner

1. Remove the Neon, BetterAuth and PGLite stack? First confirm that the Lovable preview does not depend on `/auth/popup`.
2. Keep Netlify or Vercel as the deploy target?
3. Keep `bun.lock` (Lovable) or `package-lock.json` (CI)?
4. Which pace should Catch default to on both apps?
5. Which mobile features stay web-only: Bridge, voice, link previews, references, Code Activity, Designs, QA?
6. How should the two out-of-order Supabase migrations be applied?
7. Which local folders (the 10 GB `output/`, `design-previews/`, sibling worktrees) may be deleted or moved to external storage?
