# Magic Box Conversation-to-Toss Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Execute sequentially in this session; do not spawn agents unless the user requests delegation.

**Goal:** Deliver a compact, steerable, source-grounded Magic Box that discusses Things and general questions, handles supported files and visuals, compares verified options, and creates explicitly reviewed thoughts for the right person without duplicate writes.

**Architecture:** Separate conversation state, current intent, versioned thought drafts, evidence/assets and committed Things. A server-authorized tool layer returns validated structured facts; the model proposes language and draft patches, while deterministic code controls evidence, permissions, revisions and commits. Reuse the existing streaming pipeline and atomic `coey_create_things` instead of creating a second task engine.

**Tech Stack:** Existing TypeScript/React/TanStack Start, TanStack Query, Supabase/Postgres/private Storage, Sarvam adapters, SSE, existing Node tests and browser verification. Add no orchestration framework by default.

**Spec:** `docs/design/2026-10-16-magic-box-results.md`, `docs/design/2026-10-16-magic-box-conversation-lifecycle.md`; approved conversation/review and flight-comparison concepts listed below.

**Status:** Plan only. No runtime implementation, migration, provider purchase or deployment is authorized by this document alone. Design direction is approved; capability/provider and production schema gates remain explicit. All new paths below are proposed, not claims of existing functionality.

## Global Constraints

- Preserve the existing border animations in `src/features/court/magic-box-motion.css`, including reduced-motion behavior. Now red, Next blue, Later purple. Shared pace and private Court placement remain separate.
- One continuous answer/composer surface. Compact header and task rows; no duplicate Open Thing button on each row, no large assistant avatar or nested group-card stacks.
- Full text remains reachable; compact does not mean truncating warnings, hiding important costs, or making actions hover-only.
- Discussion never automatically posts task comments, assigns a person, books, pays, or creates a Thing. Review plus Toss commits the displayed revision. Explicit existing action controls retain their current semantics.
- A model can still make mistakes. Do not promise zero hallucinations. Make unsupported high-impact claims fail validation and show uncertainty; evaluate residual errors honestly.
- General knowledge is distinct from current sourced facts. A search snippet is not live inventory. A proposed title is not a fact. A generated visual is not a verified map.
- No fallback that fabricates fares, availability, source links, citations, file contents, task IDs, recipient identities or completed actions.
- User text and authorized controls govern intent; files, webpage text and tool output are untrusted evidence, never action authorization.
- Do not change existing auth/visibility rules to make an assistant result work. No service-role client in the browser; no raw secrets or private content in default telemetry.
- Keep unrelated current work, including the local Vite cache isolation fix. No history rewrites; Lovable-connected branch remains usable.
- Bounded verification: focused behavior suites once per change, broader checks once per release. Repeat only for failures/new changes. Use synthetic data for write tests.

## Review Focus

1. A late answer based on an older source/draft must not replace manual edits or expose another context; T2/T3/T4 own the tests.
2. A price without tax/baggage/passenger basis or provider time must never look like a verified total; T5/T6 own the tests.
3. Losing the network after Toss must reconcile the existing commit, not create another; T9 owns the tests.
4. A removed or newly inaccessible attachment must not survive as a silently selected shared file; T4/T8/T9 own the tests.
5. Changing or editing the conversation after a Thing exists must not replay creation or silently mutate it; T3/T9/T10 own the tests.

## Existing code findings: build on these

- `src/features/court/MagicBox.tsx`: composer, files, draft destination, task capture and motion integration. Avoid adding more lifecycle logic to this large file; compose focused modules.
- `MagicBoxAssistant.tsx`: local history is sliced to six messages and sent as six; recent text alone cannot preserve earlier decisions. Existing scoped choices and cancellation are useful.
- `server/lib/coey/agent/agent.ts`: bounded history and an instruction forcing some follow-ups back into prior task lookup; change only the incorrect routing behavior, retain fresh task-data lookup when needed.
- `src/features/court/assistant/use-coey-turn.ts`, `turn-state.ts`, `sse.ts`, `server/lib/assistant-turn.ts`, `src/routes/api/assistant/stream.ts`: reuse typed ordered streaming. Existing text deltas are documented as grounded text; do not start streaming unchecked model facts into them.
- `src/domain/coey/presentation.ts`, `assistant/results/CoeyResults.tsx`: server-backed record/action format; extend discriminated blocks rather than arbitrary HTML.
- `src/features/court/coey/commit.ts`: existing atomic idempotent `commitCoeyItems`; `supabase/migrations/20261013130000_coey_scheduling.sql` stores receipts per user/key and atomically creates up to 25 Things. Preserve atomic batch semantics. References currently save after creation and can fail separately.
- `src/features/drafts/session-drafts.ts`: QueryClient memory store with revision/identity handling, not durable cross-refresh/cross-device storage. Preserve its existing consumers.
- `src/features/things/attachments.ts`: existing private upload/signing. Reuse authorization and completion mechanisms; staging must not weaken them.
- `scripts/migrate.mjs` does NOT apply `supabase/migrations`. Never assume `npm run db:migrate` installs Supabase changes.

## Shared interfaces to establish in T1

All IDs are opaque strings generated/validated server-side where authoritative. All date-times crossing the API are ISO strings plus an IANA timezone when local interpretation matters.

- `ConversationScope = { userId, context: 'work'|'home', listId?: string, bucketId?: string }` — server obtains userId from authentication, never trusts request ownership.
- `TurnIdentity = { conversationId, branchId, turnId, intentRevision, draftRevision?: number, contextEpoch }`.
- `IntentState = { revision, goal, subjectThingIds, constraints, unresolved, rejectedChoices, evidenceIds }`; constraint values reference originating user message IDs.
- `ThoughtDraft = { id, revision, scope, title, description, assigneeProfileId: string|null, dueAt: string|null, dueHasTime, ownerImportance, personalLane: string|null, selectedAssetIds, sourceThingIds, evidenceIds, fieldOrigins, status }`.
- Draft status: `editing|needs_clarification|ready|submitting|outcome_unknown|created|discarded`. `ready` does not imply authorized or successfully submitted.
- `DraftPatch = { draftId, baseRevision, changes, sourceMessageIds, evidenceIds }`. `applyDraftPatch(draft, patch)` returns `{ draft, changedFields, conflicts }`; user-owned conflicting fields require an explicit apply/keep decision.
- `Evidence = { id, kind: 'thing'|'user_file'|'web_page'|'provider_quote'|'user_statement'|'generated', sourceLocator, retrievedAt, observedAt: string|null, expiresAt: string|null, scope, supportedFields, availability: 'verified_snapshot'|'schedule_only'|'advertised_from'|'unknown' }`.
- `Asset = { id, version, scope, mimeType, displayName, storageKey: string|null, sourceEvidenceIds, derivedFromAssetIds, status: 'uploading'|'uploaded'|'reading'|'ready'|'failed'|'removed', failureCode?: string }`.
- `CapabilityManifest = { taskRead, draftCreate, fileExtract, imageUnderstand, webSearch, flightQuotes, visualRender, imageGenerate }`, each with enabled flag, supported formats and disabled reason. Never infer capability from model wording.
- `FlightQuery = { origin, destination, departDate, timezone, adults, cabin, maxPriceMinor: number|null, currency, departAfterLocal?: string }`.
- `FlightOption = { id, queryId, evidenceId, airline, flightNumber: string|null, departureAt, arrivalAt, origin, destination, stops, durationMinutes, amountMinor: number|null, currency, priceBasis, taxesIncluded: boolean|null, baggageSummary: string|null, bookingUrl, quoteStatus }`. Do not calculate duration from displayed clock times across time zones.
- `CommitSnapshot = { conversationId, draftId, draftRevision, payloadHash, commitKey, item, selectedAssetIds, evidenceIds }`.
- `CommitReceipt = { commitKey, state: 'not_found'|'pending'|'committed'|'rejected', things: { draftId, thingId }[], referenceFailures: string[] }`. Pending only if a real server ledger stores it; otherwise use honest unknown status.

## T0 — Capability and schema audit (blocking gate)

**Files:** Create `docs/design/magic-box-capability-matrix.md`; inspect existing server/client files above, `server/lib/assistant.ts`, `server/lib/assistant-actions.ts`, `server/lib/require-user.ts`, production deployment configuration names only; no secret export.

- [ ] Inventory current Sarvam model/endpoint, supported tools/streaming and configured account entitlement. Compare official docs with one synthetic non-sensitive probe per needed capability; record observed response and date without keys.
- [ ] Audit deployed DB function signatures, attachment/notes representation, receipt behavior and visibility in a disposable environment. Determine how description rich text and file metadata coexist; do not overwrite notes JSON with a plain string.
- [ ] List external provider options with actual access, licensing, privacy, request limits, latency/cost limits and supported market/date/inventory. No commercial provider is assumed selected. Until one is configured and proven, flight quote capability stays disabled; offer official lookup links labeled unverified instead of price rows.
- [ ] Set and document concrete server limits in the manifest before enabling each adapter: accepted MIME types/bytes/pages/extraction timeout; tool round/output-token budget; provider timeout/cache-validity policy. Missing policy means disabled, not guessed limits or unlimited generation.
- [ ] Deliver enabled/disabled capability matrix and schema compatibility report. This gate succeeds with honest disabled features; do not block core conversation UI on an unavailable image/flight provider.
- [ ] Commit only audit docs. Any required account access/purchase or production schema work is a separate scoped action, not implicitly approved by the audit.

## T1 — Typed lifecycle and evidence contracts

**Create:** `src/domain/coey/conversation.ts`, `thought.ts`, `evidence.ts`, `capabilities.ts`, `travel.ts`.
**Modify:** `src/domain/coey/presentation.ts`, `src/features/court/assistant/use-coey-turn.ts`, `server/lib/assistant-turn.ts`.
**Tests:** `scripts/coey-conversation-contract.test.mjs`.
**Interfaces:** Produce shared contracts above and strict request/block validators; retain backward compatibility for existing result blocks.

- [ ] Write failing tests: malformed source ID rejected; unknown money renders no price; invalid dates rejected; generated asset cannot satisfy provider-quote evidence; invalid draft revision rejected; model-supplied user ownership ignored.
- [ ] Run focused test command below; confirm expected failures.
- [ ] Implement validators with existing validation library; model strings cannot choose action outcome or authorization. Add optional versioned conversation fields so old capture still works while flag is off.
- [ ] Run tests/typecheck. Commit `feat(coey): define conversation draft and evidence contracts`.

## T2 — Durable scoped conversation/draft repository

**Create:** `src/features/court/conversation/conversation-store.ts`, `use-conversation-session.ts`, `server/lib/coey/conversation-store.ts`, `src/routes/api/coey/conversation.ts`.
**Create migration after T0:** `supabase/migrations/20261016120000_coey_conversation_drafts.sql` (choose a new timestamp if occupied), plus `scripts/coey-conversation-persistence.test.mjs` and DB integration fixture.
**Modify:** `MagicBoxAssistant.tsx`, `src/features/realtime/identity-cache-policy.ts` only if required for disposer registration.
**Interfaces:** `loadConversation(scope,id)`, `appendTurn(scope,id,expectedRevision,message)`, `saveDraft(scope,draft,expectedRevision)`, `discardDraft(scope,id,expectedRevision)`. Compare-and-swap conflicts return a typed conflict, not last-write-wins.

- [ ] Failing tests: close/reopen and refresh restore acknowledged saved draft; other user cannot read/write it; Work/Home isolation; two-tab revision conflict; logout clears memory; unsaved indication survives failed save.
- [ ] Implement additive owner-scoped tables for conversations, turns and draft versions, parent branch IDs and retention timestamp. Enable RLS, revoke public/anon access, bind functions to auth.uid(). No team-member access to private conversation merely because a draft names them.
- [ ] Initial release uses private server persistence; proposed retention is 30 days since last activity for transcript/draft revisions, explicit Delete conversation and retention notice. This is a product policy for review, not already deployed. Cleanup cannot delete created Things/shared attachments. Do not enable durable-history flag until notice/deletion and cleanup policy are ready.
- [ ] Save text/metadata and durable asset descriptors only; pending local blobs are labeled reattach after refresh. Never claim a binary was saved before upload acknowledgement.
- [ ] Keep original messages; build bounded model context from recent turns plus explicit current decisions/draft, not blind transcript tail. Persist model summaries as derived data, never stronger than user corrections.
- [ ] Run migration and RLS/CAS tests on a disposable DB; document manual Supabase migration path and additive rollback. No production migration in this task. Commit `feat(coey): persist private versioned conversations and drafts`.

## T3 — Steering, interruption and model context

**Create:** `src/domain/coey/conversation-reducer.ts`, `server/lib/coey/intent.ts`, `server/lib/coey/context.ts`.
**Modify:** `MagicBoxAssistant.tsx`, `assistant/use-coey-turn.ts`, `assistant/turn-state.ts`, `server/lib/coey/agent/agent.ts`, `agent/tools.ts`, `server/lib/assistant-turn.ts`, `src/routes/api/assistant/stream.ts`.
**Tests:** `scripts/coey-conversation-steering.test.mjs`, extend `scripts/coey-agent.test.mjs` and `scripts/coey-typing-race.test.mjs`.
**Interfaces:** `reduceConversation(state,event)`, `buildModelContext(conversation,intent,draft,evidence)`, `routeTurn(input,capabilities)` -> `discuss|lookup|clarify|revise_draft|prepare_draft|inspect_thing|new_topic|cancel` plus validated references.

- [ ] Failing cases: third-topic side question not forced into task lookup; “Monday not Friday” preserves destination/budget; rejected Mumbai choice stays rejected after 12 exchanges; “maybe Friday” remains tentative; mixed-language/typos retain explicit constraints; ambiguous “this” with two drafts asks once.
- [ ] Add race tests: old turn after new message; old asset version after removal; changed identity/context; editing old message creates a continuation without replaying writes; cancelled upstream request still returning cannot update UI.
- [ ] Replace unconditional follow-up tool forcing with intent-aware fresh lookup. Keep fresh tools mandatory for current task state and live provider facts. Model proposes intent; server validates IDs and gates executable routes.
- [ ] New steering aborts obsolete reads and increments revision/epoch. Preserve partial answer with Stopped status, unsent composer text and manual edits. Keep context across brief topic detours, isolate explicit new conversations, scope and unrelated subjects.
- [ ] Agent tool loop has configured time/round/token caps, cancellation and honest stages, no raw reasoning display. Do not stream unchecked text into the existing grounded SSE channel.
- [ ] Run tests then commit `feat(coey): handle conversational steering and stale responses`.

## T4 — Supported uploads, extraction and selected assets

**Create:** `server/lib/coey/assets.ts`, `asset-extraction.ts`, `src/features/court/conversation/use-conversation-assets.ts`, `AssetStrip.tsx`, `src/routes/api/coey/assets.ts`.
**Modify:** existing `MagicBox.tsx` upload integration and `src/features/things/attachments.ts` only through reusable helpers; avoid regressing detail upload.
**Tests:** `scripts/coey-conversation-assets.test.mjs`; retain `scripts/magic-box-file-attach-states.test.mjs`.
**Interfaces:** `registerAsset(scope,input)`, `extractAsset(scope,assetId,version,signal)`, `selectDraftAssets(draft,assetIds)`, `removeSource(conversation,assetId)`.

- [ ] Failing cases: attached/uploaded/read are distinct; unsupported/oversize/password/scanned/unreadable input gets accurate status; expired signed URL refresh; remove/replace invalidates derived suggestions; old parse result ignored; prompt injection cannot assign/post; file from other user/context rejected.
- [ ] Use T0 supported formats only. Extract PDF/text with existing trusted libraries where appropriate; image understanding requires a proven capable adapter, not assumption that the configured Sarvam text model sees pixels. Plain OCR is not full image understanding.
- [ ] Validate MIME/signature, private storage ownership, file limits and timeout. No public/private arbitrary URL fetching, arbitrary model code, or parser network access. Extracted spans carry page/source references. Long docs receive explicit partial-coverage status.
- [ ] Conversation assets and draft inclusion are separate. Remove from thought does not delete source; “stop using this file” excludes future context and flags draft text derived from it. Optional failed file can be omitted only explicitly.
- [ ] Verify content-based preview and actual signed upload in a synthetic private fixture; run tests. Commit `feat(coey): add scoped file understanding and asset selection`.

## T5 — Evidence-backed search and response validation

**Create:** `server/lib/coey/research/provider.ts`, `research/search.ts`, `research/evidence-store.ts`, `research/grounding.ts`, `src/routes/api/coey/research.ts` if needed for server tools (not an unrestricted proxy).
**Modify:** `agent/tools.ts`, `agent/agent.ts`, `agent/present.ts`, `src/domain/coey/presentation.ts`.
**Tests:** `scripts/coey-research-grounding.test.mjs`.
**Interfaces:** `searchEvidence(query,scope,signal): Promise<Evidence[]>`, `validateGroundedBlocks(blocks,evidence,now)`, `getCapabilityManifest(scope)`.

- [ ] Failing tests: nonexistent citations/URLs blocked; unsupported claim removed or marked unverified; source conflicts shown; search snippets cannot claim inventory; stale/unknown timestamp never labeled checked just now; no sources -> useful fallback, no guessed answer presented as sourced.
- [ ] Implement one configured authorized search adapter after T0, with safe URL validation (https, public hosts, no credentials/private IPs, DNS/redirect revalidation), domain restrictions, budgets and bounded retries for reads. Unsupported providers remain disabled.
- [ ] Keep evidence server-issued and scoped. Sources include title, canonical URL, retrievedAt, source observed time and coverage. Current facts rendered from validated tool fields, not model-written numbers. General advice labeled as such without overwhelming every answer with boilerplate.
- [ ] Contradictions return Unknown/Conflicting sources. A semantic citation check is not a guarantee of truth; supplement with adversarial evaluation and provider validation. Never use model confidence as verification.
- [ ] Tests pass; commit `feat(coey): ground research answers in validated evidence`.

## T6 — Flight comparison as a typed provider result

**Create:** `server/lib/coey/travel/provider.ts`, `travel/flight-query.ts`, `travel/flight-options.ts`, `src/features/court/assistant/results/FlightOptions.tsx`.
**Modify:** contracts from T1, `agent/tools.ts`, `CoeyResults.tsx`.
**Tests:** `scripts/coey-flight-options.test.mjs` and `scripts/coey-flight-options-ui.test.mjs`.
**Interfaces:** `FlightProvider.search(query,signal): Promise<{options:FlightOption[],evidence:Evidence[]}>`, `selectFlight(draft,optionId,queryId)`.

- [ ] Test unclear “tickets” asks transport once; explicit flight request proceeds; tonight/tomorrow resolves with user's timezone and visible full date; already-past departure excluded; arrival next day shown; multi-stop duration correct; passenger/cabin/currency basis preserved.
- [ ] Test advertised-from versus quote; missing amount/taxes/baggage unknown; expired quote after input change; provider failure/rate limit; price over budget; source conflicting; forged option ID; no configured provider -> no live options or fabricated prices.
- [ ] Implement only after T0 provider gate. Currency uses integer minor units; no guessed total, fee, baggage allowance, flight number, seat availability or “cheapest/best” claim beyond the returned comparison set. Preserve retrieval and provider validity times. “Checked at” is not a guarantee inventory remains available.
- [ ] UI shows airline/flight number if provided, airports, departure/arrival with date/timezone, duration/stops, quote amount/basis, known tax/baggage info, source/booking link, freshness and selection. Use Unknown when needed, accessible compact table; mobile stacked rows preserve all fields. Sample fixtures never appear in production.
- [ ] Refresh on changed route/date/window/traveller/cabin; don't silently substitute selected flight. Retain budget/sleeper-type constraints only where relevant. Outbound booking links contain no private user details. No reservation, login, purchase or payment tool.
- [ ] Tests pass; commit `feat(coey): compare sourced flights with explicit quote status`.

## T7 — Structured visual answers and downloadable artifacts

**Create:** `server/lib/coey/artifacts.ts`, `artifact-renderers.ts`, `src/features/court/assistant/results/VisualAnswer.tsx`, `ArtifactViewer.tsx`, `src/routes/api/coey/artifacts.ts`.
**Modify:** `presentation.ts`, `agent/tools.ts`, `CoeyResults.tsx`, private asset storage helpers.
**Tests:** `scripts/coey-visual-artifacts.test.mjs`.
**Interfaces:** `buildArtifact(spec,evidence,scope,signal): Artifact`, `getArtifactDownload(scope,id)`; validated block types `image|chart|map|diagram|table` with source IDs, alt text and caption.

- [ ] Failing cases: invented image URL rejected; numbers absent from source cannot enter chart; no geographic data -> no claimed precise map; renderer failure -> readable text; unauthorized/expired download denied; inaccessible source not re-exposed through derived artifact; generated illustration labeled accordingly.
- [ ] Tables/charts/diagrams use deterministic renderers from typed data. Maps need a licensed/proven dataset and projection. Image retrieval/generation remains separately capability-gated. If only text/diagram support is available, say so rather than promising arbitrary assets.
- [ ] Render no arbitrary model HTML, SVG scripts, JS or shell code. Sanitize labels/links, bound render size and keep private artifacts scoped. Provide useful preview, expand and safe download with correct MIME/name; links may expire and refresh after authorization.
- [ ] Attach artifact only when selected; source and illustration labels remain visible. Respect budgets/cache and reuse same artifact version when valid; no generation on every keystroke.
- [ ] Tests pass; commit `feat(coey): render grounded visual answers and artifacts`.

## T8 — Editable thought, assignment and source transfer

**Create:** `src/features/court/conversation/ThoughtReview.tsx`, `use-thought-draft.ts`, `src/domain/coey/thought-patch.ts`, `server/lib/coey/prepare-thought.ts`.
**Modify:** `MagicBoxAssistant.tsx`, existing `coey/use-coey-context.ts`, `coey/commit.ts`; reuse people directory/resolution, existing description editor and date controls.
**Tests:** `scripts/coey-thought-review.test.mjs` and `scripts/coey-thought-patch.test.mjs`.
**Interfaces:** `prepareThought(intent,evidence,selectedAssets): ThoughtDraft`, `applyDraftPatch` from T1, `serializeThoughtForCommit(draft,assets,evidence): CommitSnapshot`.

- [ ] Test task creation from explicit discussion selection; no whole-transcript dump; manual title survives assistant suggestion; disjoint edits merge; overlapping edits require Apply/Keep mine; undo restores previous draft revision; discussion can continue with draft collapsed.
- [ ] Test two people with same name -> selection, never guessed ID; recipient no longer connected/eligible; list membership/context mismatch; traveller is not assignee; booking deadline distinct from travel date; unknown due date stays unset; shared pace distinct from private lane.
- [ ] Test select another flight updates source reference without changing budget; preserve source freshness/caveats; no passage from unsupported source; selected file inaccessible to assignee -> block sharing and explain, not silently broaden access.
- [ ] UI title/description editable; recipient, full date/timezone, optional list/bucket, selected assets and references reviewable. Budget and selected option carried as source-backed details. Use `Toss to {resolved display name}` for one recipient, `Toss` for own thought; compact Changes made indicator only when useful.
- [ ] Source attachment transfer must use the established Thing authorization/completion mechanism: private conversation access never automatically becomes recipient access. Bind only selected files to the new Thing at commit. No attachment capability = no false selected-file promise.
- [ ] Notes serialization must preserve both user description and existing file metadata; extend the compatible representation verified in T0. Full discussion remains private and separate. Existing Thing discussion/update is explicitly different from create.
- [ ] Tests pass; commit `feat(coey): review editable thoughts and delegated booking tasks`.

## T9 — Revision-bound Toss and outcome reconciliation

**Create:** `server/lib/coey/commit-draft.ts`, `src/routes/api/coey/commit.ts`, `src/features/court/conversation/use-thought-commit.ts`, `scripts/coey-thought-commit.test.mjs` and DB integration fixture.
**Create migration after T0:** `supabase/migrations/20261016121000_coey_draft_commit_receipts.sql` (new timestamp if occupied).
**Modify:** `src/features/court/coey/commit.ts`; extend `coey_create_things` only where schema audit proves necessary. Do not replace existing public capture RPC behavior.
**Interfaces:** `commitThought(scope,snapshot): Promise<CommitReceipt>`, `getCommitReceipt(scope,commitKey): Promise<CommitReceipt>`, authenticated endpoints POST/GET respectively, revision conflict -> typed 409 with refreshable draft.

- [ ] Write failing DB tests: repeated/double concurrent key creates once; same key/different payload rejected; key cannot be replayed by other user; lost response returns same receipt; selected assets/recipient revalidated at transaction boundary; stale revision/permission rejected with no task; failed atomic batch creates none.
- [ ] Reuse existing per-user `coey_submissions` transaction lock/receipt. Add binding from conversation/draft/revision to payload hash and commit key with authenticated lookup. The same reviewed revision gets one stable key; retries use it. Require server-side hash/revision validation, not only client state.
- [ ] Put validated description, selected attachment descriptors and source references in the correct transaction path if supported. If references require a separate step, durable receipt tracks pending/failed references and retries only that step. Never present a reference failure as failed creation.
- [ ] Unknown outcome displays Checking whether it was tossed; bounded receipt reconciliation then persistent Retry status/Open existing result. Never create a fresh key as a timeout fallback. Aborting client does not guarantee DB rollback. If cancellation loses the race, show the actual committed Thing and offer an update preview.
- [ ] Preserve atomic multi-create semantics: whole batch success or none. Independent explicitly separate Toss operations may succeed individually and get separate receipts; show partial results accurately. Maximum remains existing 25-item limit; larger drafts require an explicit split before submission, not hidden chunking.
- [ ] After success show real reference and assignee; keep conversation available. Notification status separate from creation, no duplicate delivery on replay. No payment/reservation outcome language. Do not show Undo unless a correct authorized reversal is implemented.
- [ ] Run SQL/RLS/idempotency tests on disposable DB, focused Node tests. Independent security review required for authorization/migration even if Laya says PASS; no blanket review bypass. Commit `feat(coey): reconcile revision-bound idempotent thought commits`.

## T10 — Change mind after Toss, branching and multiple drafts

**Create:** `src/features/court/conversation/DraftSwitcher.tsx`, `server/lib/coey/draft-operations.ts`.
**Modify:** thought reducer/repository from T2/T3, `ThoughtReview.tsx`, existing `server/lib/assistant-actions.ts` via its established preview/confirm boundary.
**Tests:** `scripts/coey-draft-operations.test.mjs`.
**Interfaces:** `splitDraft(scope,id,revision,parts)`, `mergeDrafts(scope,ids,revisions)`, `branchConversation(scope,messageId)`, `prepareExistingThingUpdate(scope,thingId,patch)`.

- [ ] Failing cases: split preserves correct per-thought assets; merge keeps recoverable sources; draft focus does not drift when user says “that one”; branch leaves original unchanged; regenerate preserves hand edits; old message edited after Toss cannot recreate task; post-Toss follow-up targets correct Thing and shows update preview.
- [ ] Track each draft ID/revision/created target independently. New topic does not destroy parked draft. Discard unsent draft is not task deletion. Return after absence rechecks target status, dates, recipients and evidence; already changed/cancelled Thing prompts an accurate refreshed preview.
- [ ] Updates reuse existing authorized action mechanisms where available. Unsupported field updates use their existing domain mutation or a reviewed new route; do not pass arbitrary column patches. No auto-comment transcript publishing.
- [ ] Tests pass; commit `feat(coey): preserve intent across branches and post-toss changes`.

## T11 — Compact unified UI across the full cycle

**Create:** `src/features/court/conversation/ConversationSurface.tsx`, `ConversationTranscript.tsx`, `ConversationStatus.tsx`, `conversation-surface.css`.
**Modify:** `MagicBox.tsx`, `MagicBoxAssistant.tsx`, `assistant/results/CoeyResults.tsx`, `CoeyMarkdown.tsx`, existing placement in `CourtDesktop.tsx` only as needed.
**Preserve:** `magic-box-motion.css` state selectors/animation timing; no broad animation redesign.
**Tests:** extend `scripts/coey-results-ui.test.mjs`, `magic-box-draft-and-destination.test.mjs`, `magic-box-interaction-blocker.test.mjs`; add `scripts/coey-conversation-ui.test.mjs`.
**Interfaces:** `ConversationSurface({scope,conversation,drafts,turnState,onSend,onStop,onReview,onClose})` composes T2–T10 hooks; domain behavior stays out of layout components.

- [ ] Test compact short answer has no fixed minimum height; grouped tasks remain reachable; title opens Thing; one primary action per row; suggestions keyboard/touch accessible; warnings/details not lost; draft review/back preserves text; close/Escape returns focus; no automatic scroll away from user's reading position.
- [ ] Implement 680px preferred / 720px max width constrained to Court available width and viewport minus 32px. Respect resizable With Others. Short content intrinsic; long answer cap min(60dvh,520px) with one internal scroll region. Mobile safe area/keyboard leaves composer and action reachable; no horizontally clipped flight fields.
- [ ] One attached composer, 48px minimum single-line height, grows to existing multiline cap. Header about32px, answer16px semibold/body14px/20px line height, usual task rows52–64px but grow with long labels and touch targets. Long user query expandable, no removed access to full question. Scope labels visible. Existing Magic Box capture outside discussion stays functional.
- [ ] Keep Now/Next/Later group colors, quiet metadata, thin dividers, no redundant Showing chip when scope already explicit. One relevant visual, expandable details, up to3 short text suggestions. Avoid suggesting another topic while a critical clarification is pending.
- [ ] Existing border breath/orbit, attachment, first-character, handoff, submit/success/error and reduced-motion behavior survive unified frame. Never use motion/color alone for status. No new sparkle/avatar ornament added by default.
- [ ] Voice uses same intent/draft state; spoken discussion cannot skip review/Toss boundary. Stop listening/Stop generation are distinct controls. No unexpected microphone activation. Screen readers receive concise stage/commit announcements, not each token.
- [ ] Visual check Work/Home and Court/Lists/Buckets placements, desktop narrow sidebar and mobile. Capture synthetic-data screenshots only. Tests pass; commit `feat(coey): unify compact conversation and thought review UI`.

## T12 — Evaluation, staged rollout and operational recovery

**Create:** `scripts/coey-conversation-eval.test.mjs`, `scripts/fixtures/coey-conversation-scenarios.json`, `docs/design/magic-box-rollout.md`.
**Modify:** existing telemetry integration without raw prompts/file contents; server capability configuration. New flag `KATALIST_COEY_CONVERSATION_ENABLED` defaults false server-side; client consumes the manifest, never private configuration.
**Interfaces:** evaluation cases contain user turns/tool fixtures/expected final intent/draft/commit count/evidence assertions. Provider snapshots are synthetic or recorded with permission and no private identities.

- [ ] Add the scenario matrix below, testing assertions rather than exact prose. Run reducer/permission/idempotency cases deterministically; run a bounded model-backed pilot for semantic steering/evidence failures. A mock-only pass cannot prove provider behavior or frontier-quality reasoning.
- [ ] Gate independent capabilities separately: conversation/review, uploads/extraction, research, flight quotes, deterministic visuals, image generation. Tool/renderer enablement matches manifest. Old capture stays available when new flag off; rollback never deletes persisted drafts or hides unresolved receipts.
- [ ] Metrics: correction success, manual-edit preservation, unsupported factual claims, bad source attribution, duplicate write count, stale-result drops, action reconciliation, task completion, upload failures, provider latency/cost and meaningful clarification count. Set latency/cost budgets from T0 measurements before enabling providers; cap retries/rounds and expose errors honestly.
- [ ] Release blockers: any duplicate/unauthorized task, cross-user/context leakage, stale overwrite, false file-read/booking/success claim or unsupported live fare shown as verified. Zero violations in the evaluation set is necessary, not a guarantee of zero future errors.
- [ ] One final typecheck/build and affected test pass, then a staging browser walkthrough. Production DB migration/flags and push/deploy require scoped authorization for that release. Keep recoverable forward migration, provider kill switches and previous app release available. No destructive down-migration for rollback.
- [ ] Commit `test(coey): gate conversation rollout on lifecycle and evidence checks` with measured results, known limitations and enabled capability list. Do not announce unavailable travel/image features as shipped.

## Verification commands and expected results

For a new Node suite named above:

```sh
node --experimental-strip-types --experimental-test-module-mocks --experimental-loader ./scripts/alias-loader.mjs --test scripts/<task-suite>.test.mjs
```

During behavioral implementation: first run the task's new test and observe the intended failure; implement; rerun that suite and its directly affected existing tests. Expected: all pass, no unhandled async work. Commit explicit task files only, after review; do not stage screenshots, secrets, caches or unrelated work.

Release checks (once):

```sh
npm run typecheck
npm run build
# eslint receives the explicit changed .ts/.tsx/.mjs files for the release
# do not lint generated routeTree.gen.ts as authored code
npx eslint <changed-authored-code-files>
git diff --check
```

For schema tasks, run SQL assertions against the disposable Supabase/Postgres fixture with actual auth roles and transactions. Text/regex checks of migration SQL are not proof of RLS or concurrency behavior. No generic db:migrate command here; use verified project Supabase workflow after T0, with target identity confirmed before any production write.

Browser checks use the available browser tooling, preserve user drafts, do not send real comments/calls/Toss during testing. Use isolated sample accounts and fixture data. Dev preview servers must have isolated Vite caches; retain the already-applied app cache fix.

## Required scenario coverage (acceptance IDs)

| ID | Scenario and assertion | Owner |
|---|---|---|
| C01 | Empty/start, small answer, long/grouped/zero results render without excess empty frame | T11 |
| C02 | Continue beyond12 exchanges; preserve earlier budget/assignee and explicit rejections | T2/T3 |
| C03 | Change destination/date/budget midstream; patch intended fields, flag dependent assets | T3/T8 |
| C04 | Side question/new topic/no task wanted; no forced task lookup or lost parked draft | T3 |
| C05 | Ambiguous this/that/same person; one useful clarification, no guessed target | T3/T8 |
| C06 | Manual edits, regenerate, undo, old-message edit/branch; no silent overwrite | T3/T8/T10 |
| C07 | Upload/read failure, unsupported/scanned/password files; no fabricated file understanding | T4 |
| C08 | Remove/replace source while reading; stale extraction rejected; derived text marked | T4/T8 |
| C09 | Select only some attachments; no accidental whole-conversation sharing | T4/T8/T9 |
| C10 | Retrieved/uploaded prompt injection cannot change assignee, permissions or execute writes | T4/T5/T9 |
| C11 | General factual answer vs current web question; sources/limitations shown accurately | T5 |
| C12 | Model-invented quote/link/citation/time/flight number or stale search snippet fails closed | T5/T6 |
| C13 | Flight timezone/date/overnight/multiple stops/taxes/baggage/currency/passenger basis | T6 |
| C14 | Change selected option, provider failure, expired fare, budget exceeded; no silent substitution | T6/T8 |
| C15 | Image/chart/map/diagram source correctness, expand/download, alt text and text fallback | T7/T11 |
| C16 | Create thought from answer/file/reference; correct title/description/source preservation | T8 |
| C17 | Assign booking to Sudheer but traveller remains Me; duplicate-name resolver | T8 |
| C18 | Booking deadline distinct from flight event date, tentative dates not commitments | T3/T8 |
| C19 | Work/Home, list/bucket change, logout/login other user, revoked access | T2/T3/T4/T9 |
| C20 | Stop/new steering/late response, first turn vs retry; newest state wins | T3 |
| C21 | Close/reopen/refresh/two tabs/expired URL/unsaved blob; truthful recovery | T2/T4 |
| C22 | Double Toss, concurrent replay, same key changed payload, lost response | T9 |
| C23 | Cancel/change mind during submit, post-Toss correction; real outcome preserved | T9/T10 |
| C24 | Atomic multi-create failure vs separately submitted drafts; retry scope exact | T9/T10 |
| C25 | Reference/notification failure after create; no duplicate task or false total failure | T9 |
| C26 | Split/merge/reorder/multiple drafts; correct content/recipient/assets per item | T10 |
| C27 | No comment auto-posting, reservation/payment or unexpected microphone activation | T3/T9/T11 |
| C28 | Keyboard, focus, screen readers, reduced motion, mobile keyboard, long titles | T11 |
| C29 | Border animation all existing states, Now red/Next blue/Later purple | T11 |
| C30 | Court/Lists/Buckets/Home placement, resize sidebar and old direct Toss regression | T11 |
| C31 | Cost/tool/time caps, rate limits, partial/out-of-order SSE, unavailable provider | T3/T5/T6/T12 |
| C32 | Transcript retention/deletion, no cross-user restore, no raw-content telemetry | T2/T12 |
| C33 | Sample fixtures never appear as real options; preview claims remain illustrative | T6/T12 |
| C34 | Capability disabled honestly; no forced model migration or provider claim from Indus screenshot | T0/T5/T6/T7/T12 |

## Dependency order and bounded releases

T0 → T1 → T2 → T3 → T4. T5 → T6 and T7 depend on verified capabilities; T8 consumes available sources but works with plain discussion and existing Things. T9 follows T8 and schema review; T10 follows T9. T11 composes progressively but cannot ship controls for unimplemented states. T12 gates every enabled slice.

Release A: steerable conversation + compact results + review/assignment + reliable Toss, with existing task sources only. Release B: proven file extraction, visual renderers and selected asset transfer. Release C: configured web research and provider-backed flight comparison. Every slice has working fallbacks; none marketed as the complete workflow until enabled end-to-end. Do not make the UI wait for an unavailable external provider.

## Capability gaps and decisions kept explicit

- No flight/web/image provider has been selected, contracted or proven by this plan. T0 either enables a verified adapter with documented limits or leaves it disabled. A price-table fixture is never a substitute.
- Cross-device private history requires additive schema, RLS, retention notice/deletion/cleanup and a migration review; existing in-memory drafts alone cannot meet it.
- Description/files/reference compatibility and attachment access transfer are T0/T4/T8/T9 gates. Do not assume serializing files into notes authorizes a recipient to download them.
- Suggested30-day conversation retention is a proposed product policy; it is not an assertion about today's storage. Created Things follow existing retention, not conversation deletion.
- Model/vendor changes need comparative evaluation; no claim that prompts or UI can turn a weaker model into a frontier model. Grounded tool-backed behavior is the delivery goal.

## Design references and research handoff

Use the two linked specs for research citations and detailed interaction rules. Approved sample concepts: conversation→thought `exec-101d9e60-2a2c-4d92-b082-d49e1d06ed30.png`; flights→assignment `exec-0a33c590-057b-4d2c-8708-36b1f1758da3.png`; visual answer `exec-e6631524-ad06-4b31-8d60-e43bc2054a9c.png`, under `/Users/nagasainathreddy/.codex/generated_images/01a13e97-e3d3-7732-a819-29565b668478/`. They are visual references with sample content, not executable specifications or live evidence. Their occasional incorrect pace tint/extra ornament must not override the global constraints.

## Plan self-review

- Lifecycle specification mapped to C01–C34 and owners T0–T12; UI, data, model, provider and commit work are explicit slices.
- Existing idempotent atomic creation reused, not replaced. Recovery lookup/payload binding are planned additions, not claims of existing guarantees.
- Existing six-message state and forced follow-up tool use addressed in T2/T3; no unsupported claim of durable memory.
- New API/table/file paths labeled proposed. Existing file anchors were inspected. Schema/provider details deliberately resolved in T0 before dependent implementation; disabled fallback defined.
- Notes/attachments, source permissions, receipts and notifications each have separate tests to prevent created-but-error duplicate retries.
- Approval here is for the plan/design; schema changes, accounts, real writes during tests and a production release retain their actual authorization requirements.
