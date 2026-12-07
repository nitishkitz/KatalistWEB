# Backend Performance Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking. This document authorizes planning only; it does not start implementation or production changes.

**Goal:** Reduce backend latency and resource consumption while preserving authorization, data freshness, and reliable delivery.

**Architecture:** Measure critical paths first, then reduce database round trips and move suitable side effects into durable workers. Build on the existing Supabase jobs, code-activity leases, PostgreSQL pool, and client invalidation policies. Split execution into independently reviewable work packages below.

**Tech Stack:** TypeScript, TanStack Start, Nitro, Supabase/PostgREST/PostgreSQL, node-postgres/Neon, PGLite preview, React Query.

**Spec:** The user's sixteen performance areas, reproduced by the coverage table below.

## Global constraints

- Preserve RLS, actor checks, reset controls, and user/workspace isolation. Service-role execution must not broaden access.
- Preserve Lovable history: no rewriting published commits.
- Add business-schema changes under `supabase/migrations/`; `migrations/` currently contains the separate local/auth schema. Confirm the actual owning database before each migration.
- Do not edit generated Supabase clients directly; instrument through an owned wrapper or generator source.
- Use staging for load tests and query-plan experiments. No production load generation or migrations are part of this plan.
- Existing working-tree changes belong to ongoing work; isolate implementation and do not overwrite them.
- All numerical limits below are initial proposed budgets, subject to baseline evidence and documented adjustment.

## Evidence and uncertainties

Confirmed through source inspection:

- `src/lib/db.ts` already memoizes one `pg.Pool` per process, including HMR reuse; it currently passes only the connection string to Pool. Calling `getSql()` per request is not itself a pooling defect.
- `src/integrations/supabase/client.server.ts` already shares an admin HTTP client. Supabase HTTP clients do not each open a direct PostgreSQL pool. User-scoped clients must retain separate credentials.
- `src/routes/api/hub/notify-message.ts` performs sequential lookups and awaits push delivery in the handler; it already calls `claim_list_message_push`, so any queue conversion must replace/preserve its deduplication contract.
- `src/features/code-activity/server/drain.server.ts` already implements durable claims, lease fencing, retry outcomes, and bounded run budgets. Reuse these principles; do not replace it with a second general queue without evidence.
- `src/features/code-activity/server/github.server.ts` already declares provider and whole-operation deadlines. Audit coverage rather than assuming all calls lack timeouts.
- `src/routes/api/jobs/coey-followups.ts` reads schedule pages of 1,000 into an array until exhaustion or 50,000 rows, selects all schedule/calendar columns, then builds holder maps. Pagination here does not bound total memory or guarantee processing beyond that cap.
- Attachment completion exists in `server/api/things/complete-attachment.post.ts` and a Vite dev plugin. Changes must keep deployed and preview behavior aligned.
- `src/lib/read-request.ts`, `src/lib/query-policy.ts`, and `src/features/realtime/` already provide timeout/retry/invalidation machinery.

Not established: production bottlenecks, actual query plans/index gaps, deployed regions, traffic volume, connection limits, load-balancer topology, or a slow email/export path. Inventory these before creating new infrastructure.

## Proposed acceptance budgets

| Measure | Initial target |
| --- | --- |
| Ordinary authenticated reads | p95 ≤500 ms, p99 ≤1.5 s at agreed peak load; report cold starts separately |
| Durable job acceptance | p95 ≤300 ms excluding identity-provider time, after authorization |
| Notification queue age | p95 ≤30 s when workers/providers are healthy |
| List APIs | default 50, maximum 100 rows; target ≤256 KiB uncompressed per normal page |
| Query growth | Enrichment database call count stays constant from 10 to 100 rows |
| HTTP failure rate | <1% at agreed peak, excluding deliberate validation/auth failures |
| Pool/compute headroom | ≥20% reserved database connections; normal CPU below 70% sustained |
| Memory | No sustained upward post-GC trend over a 60-minute steady-load test |

Do not force AI streams, large downloads, or provider-bound workflows into ordinary-read latency budgets. Record separate time-to-first-byte, completion, and cancellation targets for them.

## Review focus

1. Two users requesting the same resource ID never share unauthorized cached data (Task 5).
2. Worker crash after provider success does not silently discard delivery; duplicates are bounded and documented (Task 2).
3. Concurrent inserts and equal timestamps do not create pagination gaps (Task 4).
4. An aborted or timed-out request does not leave retries consuming the full budget again (Task 3).
5. Backlogs beyond 50,000 schedules eventually drain without starvation or memory growth (Task 6).

## Task 1 — Establish tracing and a repeatable baseline (P0; 1–2 days)

**Files:** Create `server/lib/performance.ts`, `scripts/performance/baseline.mjs`, and `docs/performance/baseline.md`; modify `src/server.ts`, `src/lib/db.ts`, and selected API handlers. Inspect `src/lib/telemetry.ts` before deciding whether to reuse its event sink.

**Interface:** `withSpan<T>(name: string, attributes: Record<string, string | number | boolean>, run: () => Promise<T>): Promise<T>`; request context carries a request ID and monotonic start time.

- [ ] Inventory runtime handler ownership, Supabase RPCs, direct SQL, email/export/upload paths, provider calls, schedulers, database owners, and hosting limits. Pick five representative critical journeys: court read, list/message history, code-activity read, notification acceptance, attachment completion.
- [ ] Add bounded-cardinality route metrics and spans for authentication, pool wait, SQL/RPC/HTTP, serialization, response bytes, status, and total duration. Track queue age, event-loop delay, active workers, and heap/RSS separately. Do not emit tokens, message bodies, raw SQL parameters, or raw user IDs into metric labels.
- [ ] Test span nesting, concurrent request isolation, failure/cancellation closure, and redaction in `scripts/performance-tracing.test.mjs`.
- [ ] Seed representative staging data and capture warm/cold latency, query counts, payloads, pool pressure, and error rates at 1, 10, and 50 concurrent users. Record host/database/provider regions and timestamped deployment identifiers.
- [ ] Save baseline commands and artifacts; rank actual time consumers. Commit this package separately.

**Exit:** Reproducible baseline and traces explain where each journey spends time. No inferred production defects are reported as confirmed.

## Task 2 — Make suitable side effects durable background jobs (P1; 2–4 days)

**Files:** Modify notification routes under `src/routes/api/hub/`, `src/routes/api/nudges/`, and `src/routes/api/things/` where inventory proves synchronous delivery; inspect `src/lib/fcm.server.ts`, `src/routes/api/jobs/`, existing push-outbox migrations, and code-activity drain. Create `server/lib/jobs/notification-worker.ts` and a new job route only if the existing outbox cannot support the work.

**Interfaces:** Job envelope `{ id, kind, actorId, resourceId, idempotencyKey, status, attempts, availableAt, leaseToken, leaseUntil }`; acceptance response `{ jobId, status: 'queued' }` with HTTP 202. Update callers that currently consume `{ sent }` explicitly.

- [ ] Write failure tests in `scripts/background-delivery.test.mjs`: duplicate submission, two workers claiming concurrently, expired lease, stale-worker completion, disabled outbound/reset controls, provider timeout, crash after delivery, and unauthorized job lookup.
- [ ] Persist a job/outbox record atomically with the relevant business mutation when feasible. Reconcile existing persisted notifications after enqueue failure; do not create a dual-write loss window. Preserve the existing message push claim semantics through a migration/compatibility strategy.
- [ ] Use short claim transactions and lease-fenced acknowledgements; perform network calls outside transactions. Start with batch 50, worker concurrency 4, at most 5 attempts, exponential jittered backoff, and terminal failed state plus controlled replay. Fit run time below the measured host limit.
- [ ] Recheck relevant access/state before delivery. Document at-least-once semantics: use provider idempotency where available; external delivery cannot be promised exactly once after a crash.
- [ ] Queue verified email/export work only where it exists. Keep upload bytes going directly/resumably to object storage; queue expensive scanning/derivatives after upload, and expose pending/ready/failed states. Preserve authorization and integrity checks on completion.
- [ ] Verify queue age, retries, recovery after worker termination, existing consumers, and disabled-worker behavior. Roll out behind a flag with old-path rollback and no dual delivery. Commit separately.

**Exit:** Accepted work survives process loss, ordinary handlers stop waiting for provider delivery, and clients accurately display queued/completed/failed status.

## Task 3 — Bound external calls and remove measured waterfalls (P1; 1–2 days)

**Files:** Create `server/lib/outbound-request.ts`; inspect/modify `src/features/code-activity/server/github.server.ts`, `src/lib/fcm.server.ts`, provider modules under `server/lib/`, and measured route hotspots.

**Interface:** `outboundFetch(input: RequestInfo | URL, init: RequestInit, policy: { deadlineMs: number; maxAttempts: number; idempotent: boolean; signal?: AbortSignal }): Promise<Response>`.

- [ ] Add fake-clock/fake-provider tests in `scripts/outbound-request.test.mjs` for hanging calls, caller abort, Retry-After, 429/503, permanent 4xx, non-idempotent writes, and whole-operation deadline exhaustion.
- [ ] Propagate caller cancellation and a total deadline; clear timers/listeners. Start ordinary provider calls at an 8-second total budget with no more than two attempts including the first; retain deliberate existing workflow-specific budgets. Streaming operations need explicit idle and total budgets.
- [ ] Retry only safe/idempotent transient failures within the remaining budget. Respect Retry-After; defer longer retries to jobs. Never retry uncertain writes without an idempotency contract.
- [ ] Trace dependency graphs. Run independent lookups concurrently using bounded concurrency, initially 4; retain authorization and data dependencies. Decide all-or-fail versus partial results explicitly.
- [ ] Verify overlap with delayed fakes and unchanged failure behavior. Ensure combined work stays within pool/provider capacity. Commit separately.

**Exit:** No unbounded provider wait on audited paths; parallelism improves the measured critical path without multiplying load unchecked.

## Task 4 — Reduce database calls, over-fetching, and response size (P1; 2–3 days)

**Files:** Modify measured feature read modules/RPCs, `src/routes/api/code-activity/feed.ts`, relevant history endpoints and callers; inspect `src/lib/history-pages.ts`. Create `scripts/read-performance.test.mjs` and `docs/performance/query-inventory.md`.

**Interface:** Paged reads return `{ rows, nextCursor }`; each endpoint defines a versioned opaque cursor from its immutable ordering fields, with a unique ID tie-breaker.

- [ ] Count calls per request and inventory columns, filters, joins, sort keys, row counts, RLS costs, large JSON/text/blob fields, and returned bytes. Compare 10 versus 100 parent records to expose actual N+1 growth.
- [ ] Replace confirmed per-row enrichment with set-based SQL/RPC or chunked `.in()` reads and maps; avoid cartesian join multiplication. Keep request-local deduplication scoped to actor and permissions.
- [ ] Define explicit projections matching response DTOs, retaining cursor and authorization fields. Fetch full diff/body/attachment details only on detail paths.
- [ ] Add bounded cursor pagination: default 50/max 100, deterministic tie-breaker, validation and filter binding. Avoid deep offset scans and unnecessary exact counts. Cover equal timestamps, inserts, deletes, malformed cursors, and access revocation in behavior tests.
- [ ] Configure response compression at the actual hosting/proxy layer if absent, verify Content-Encoding/Vary, and measure wire bytes. Exclude unsuitable binary/already-compressed payloads and assess secret-bearing responses before compression. Preserve streaming behavior.
- [ ] Verify constant enrichment call counts, response contracts, authorization, page boundaries, and payload targets against the baseline. Commit separately.

**Exit:** Measured N+1 paths are bounded, ordinary list payloads meet the page contract, and query/byte reductions are recorded.

## Task 5 — Add measured caching with explicit freshness (P2; 2–3 days)

**Files:** Inspect `src/lib/query-policy.ts`, `src/features/realtime/identity-cache-policy.ts`, `src/features/realtime/event-invalidation-map.ts`, and `src/features/realtime/invalidation-batcher.ts`. Create `server/lib/read-cache.ts`, `scripts/read-cache.test.mjs`, and `docs/performance/cache-policy.md`; modify only proven expensive read paths.

**Interface:** `cachedRead<T>({ key, ttlMs, maxStaleMs, signal }, load): Promise<T>` with bounded entries/bytes and single-flight misses. Loader executes after authorization; aborted first callers must not poison other waiters.

- [ ] Record each candidate's cost, mutation sources, acceptable staleness, owner, and invalidation mechanism. Start reference-data TTL at 60 seconds and read-only derived summaries at 15 seconds only where product semantics allow it; security decisions remain uncached initially.
- [ ] Key by environment, authenticated actor, workspace, resource, filters, cursor, representation version, and permission generation where available. Never store credential-bearing responses or expose private reads through shared public CDN caching.
- [ ] Use request-local dedupe first, then a bounded process cache where cross-instance consistency is unnecessary. Introduce a shared cache only after measured benefit justifies it; process cache alone cannot guarantee distributed invalidation.
- [ ] Define invalidation after committed mutations, membership/permission changes, logout/identity changes, deletions, and realtime reconnect. If immediate distributed revocation cannot be guaranteed, bypass the cache for that data. Use private/no-store HTTP policy by default for authenticated responses.
- [ ] Test two-user separation, revocation, delete, missed events, TTL expiry, stampedes, loader failures, cancellation, entry eviction, and multi-instance behavior. Measure hit ratio, load reduction, and stale reads. Commit separately.

**Exit:** Every cached read has a documented freshness bound and invalidation contract; no cross-user leakage or unbounded cache.

## Task 6 — Bound follow-up processing, event-loop work, and memory (P1; 2–3 days)

**Files:** Modify `src/routes/api/jobs/coey-followups.ts`; inspect `server/lib/assistant-stream.ts`, upload/export handlers found in Task 1, `src/lib/owned-file-resources.ts`, and realtime subscription owners. Create `scripts/followup-bounds.test.mjs` and `scripts/performance/soak.mjs`.

- [ ] Test a backlog exceeding 50,000 schedules, calendar revision changes, two concurrent ticks, worker restart, same-holder page boundaries, and continuously arriving schedules. Assert eventual coverage without duplicate application or starvation.
- [ ] Replace full-array accumulation with bounded keyset/claim batches and persistent progress. Preserve `planFollowUps` holder grouping, timezone behavior, cadence, and atomic eligibility/calendar checks; a naive page-at-a-time conversion can change grouping semantics.
- [ ] Start with 500 schedules in memory per batch and a run budget below host timeout; project required columns and chunk holder queries. Define catch-up/fairness behavior so the old 50,000 cap never silently drops work.
- [ ] Profile event-loop delay and allocation before offloading. Replace confirmed synchronous filesystem work with asynchronous I/O; stream large exports; move significant CPU work to supported worker processes/threads or durable jobs. Queueing alone does not remove event-loop blocking within a worker.
- [ ] Audit bounded cache sizes, timers, subscriptions, abort listeners, retained request objects, and cleanup. Exercise reconnect/unmount cycles and early stream cancellation.
- [ ] Run a 60-minute constant-load soak after warm-up; compare post-GC heap, RSS, active handles, loop delay, and processed items. Investigate RSS separately from heap. Commit separately.

**Exit:** Backlogs drain eventually with bounded memory; no persistent resource growth or measured event-loop stalls on audited paths.

## Task 7 — Validate indexes, transaction scope, and lock contention (P1; 2–3 days)

**Files:** Create `docs/performance/query-plans.md`, targeted new `supabase/migrations/<timestamp>_performance_<purpose>.sql`, and `scripts/performance/database-contention.mjs`. Inspect existing migrations before adding any index.

- [ ] Rank normalized queries by total time, mean time, calls, rows, and buffer activity using permitted database statistics. Include RLS predicates and functions as well as application-visible SQL.
- [ ] Capture representative `EXPLAIN (ANALYZE, BUFFERS)` in staging with realistic cardinality. For writes, use safe rollback/test fixtures and account for triggers/external side effects. Plain EXPLAIN is safer when execution is unsuitable.
- [ ] Design only evidence-backed composite/partial/covering indexes aligned with equality filters, joins, sort order, and pagination. Candidate areas are eligible schedule scans, notification/outbox claims, memberships, and history feeds; these are investigations, not confirmed missing indexes.
- [ ] Measure before/after plans, write overhead, storage, and duplicate-index overlap. For large live tables, plan concurrent index creation through a non-transactional deployment step supported by the migration tooling, with invalid-index detection and rollback.
- [ ] Measure transaction duration, blocked sessions, lock waits, deadlocks, and hot rows. Remove external calls from transactions, use consistent lock order, and keep claims/updates atomic. Configure lock/statement limits per workload after observation.
- [ ] Test concurrent conflicting mutations and claimers. Retry deadlock/serialization failures only when the entire transaction is safe to replay, with a bounded attempt count. Commit query fixes and migrations in reviewable units.

**Exit:** Added indexes improve measured plans; transaction shortening preserves invariants and contention tests show no lost updates.

## Task 8 — Budget pools, regions, and horizontal capacity (P2; 1–2 days plus observation)

**Files:** Modify `src/lib/db.ts` and owned auth pool configuration after inspecting `src/lib/auth/server.ts`; create `docs/performance/capacity.md` and `scripts/performance/load.mjs`. Update the actual deployment config identified in Task 1.

- [ ] Count every direct pool, including auth and workers; distinguish them from Supabase HTTP clients. Record database connection limits, other consumers, instance fan-out, process count, and provider pooling mode.
- [ ] Set explicit direct pool max/min, acquire timeout, idle timeout, and database statement timeout based on connection math: maximum instances × pools per instance × pool maximum + worker/admin reserve must fit usable capacity. Reserve at least 20%; do not guess one universal pool size.
- [ ] Expose active/idle/waiting connections and wait duration; test saturation, bounded acquisition failure, database restart, stale connections, and transaction cleanup. Do not call pool.end() per request. Confirm pooled endpoint compatibility with auth/transactions/prepared statements.
- [ ] Measure app-to-Neon and app-to-Supabase round-trip latency separately. Prefer compute near the primary business database when traces show material benefit; consider auth, storage, users, egress, failover, and data-location requirements before relocating.
- [ ] Verify actual instance concurrency, autoscaling caps, worker concurrency, load balancing, health/readiness, and graceful drain. If voice/WebSocket features use connection-local state, prove reconnect/session behavior before increasing instances.
- [ ] Run realistic traffic mix at baseline, 2× expected peak, and a brief burst. Observe throughput, p95/p99, errors, pool wait, queue age, CPU, and memory across instances; tune one constraint at a time. Commit separately.

**Exit:** Scaling stays within database/provider budgets; no connection exhaustion, backlog spiral, or instance-specific correctness failure at the agreed load.

## Task 9 — Regression gates and staged rollout (P0 throughout; final 1–2 days)

**Files:** Create `docs/performance/rollout.md`; update the existing CI workflow identified during inventory with focused deterministic tests. Keep load tests separate from normal CI.

- [ ] Run focused package tests, then `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build`. Record pre-existing failures separately rather than attributing them to the performance work.
- [ ] Exercise existing Playwright journeys for changed court/chat/code-activity/upload paths and two-account isolation. Database changes require staging database tests; PGLite alone cannot establish production planner or locking behavior.
- [ ] Compare identical datasets/traffic and deployment conditions with Task 1. Publish latency percentiles, query count/time, response bytes, queue lag, cache hit/staleness, pool wait, memory trend, and error deltas.
- [ ] Deploy in small cohorts using feature flags for jobs/cache/concurrency. Halt on increased authorization failures, duplicate/lost work, stale permission access, sustained errors, or missed queue/latency budgets. Prepare compatible schema and old-reader rollback before rollout.
- [ ] Observe at least one complete business/follow-up cycle and a peak-traffic window. Document owners, alerts, replay/rollback procedures, and any unmet targets before completion.

## Coverage and order

| Requested area | Task |
| --- | --- |
| Slow handlers/background email/export/upload | 1, 2 |
| N+1 database queries | 4 |
| Repeated expensive reads | 5 |
| Indexes and query plans | 7 |
| Over-fetching | 4, 6 |
| Connection pooling | 8 |
| External API timeouts/retries | 3 |
| Request waterfalls | 3, 4 |
| Large API responses | 4 |
| Event-loop blocking | 6 |
| Memory growth | 5, 6 |
| Long transactions/locks | 2, 7 |
| Backend tracing | 1 |
| App/database distance | 8 |
| Scaling/load balancing | 8 |
| Dynamic response caching | 5 |

Execute Task 1 first. Then prioritize Tasks 2–4, 6, and 7 according to measured impact. Task 5 depends on read contracts/invalidation inventory; Task 8 tuning follows query/job improvements and baseline capacity evidence. Task 9 applies to every package and closes the rollout. Estimated native execution: approximately 3–5 engineer-weeks including verification; hosting access, data volume, and baseline results may change this.

## Plan verification

All sixteen areas map to tasks; confirmed patterns are separated from hypotheses. This is a source-based implementation plan, not a completed performance audit. No production traces, query plans, load tests, migrations, or backend behavior changes were performed while preparing it. Laya classification and follow-up are unavailable because this session exposes no Laya tool.
