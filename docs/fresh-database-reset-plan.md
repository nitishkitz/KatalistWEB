# Fresh database and scheduler reset — first implementation phase

Status: plan only. No project provisioned, users deleted, jobs disabled, or environment variables changed.

## Decision and scope

Create a new Supabase project for the fresh Production backend, with a separate development/test backend. A new project provides a clean boundary for database, Auth and Storage. Do not clone old application data. Keep the old environment isolated only for a documented recovery window, then retire it through a separate explicit destruction step.

The user requested a complete fresh start. The new live backend must contain zero old Auth accounts, profiles, connections, tasks, chats, files, notifications, device tokens and queued user jobs. Preserve application schema, policies and necessary system configuration. New users will create new accounts and reconnect explicitly.

Moving to a new project does not delete the old project's records or provider backups. Report those separately; do not describe a cutover as permanent erasure. Provisioning and destructive retirement are execution steps, not actions performed by this plan.

## 1. Identify every active backend and writer

- Map localhost, Vercel Preview, Vercel Production and the production domain to their actual database/auth/storage targets. Cross-check client and server configuration without printing secrets. The locally linked Supabase project alone is not sufficient evidence.
- Check plan capacity, region and provisioning requirements before creating projects; report any cost or account constraint.
- Inventory Supabase schemas, Auth providers, buckets and policies, extensions, triggers, functions, realtime configuration, queues, webhooks and external integrations.
- Determine whether `DATABASE_URL`, the separate `migrations/` directory, local PGlite or another auth provider is active. `scripts/migrate.mjs` targets `migrations/`, not `supabase/migrations/`; do not assume one runner builds both systems or trust its build-time comment without checking wiring.
- Inventory every scheduler in deployed infrastructure, not just repository definitions. Repository `vercel.json` contains `/api/jobs/daily-maintenance` at 03:15 UTC and `/api/jobs/escalate-nudges` at 03:30 UTC. Also inspect database cron, external schedulers and manual job endpoints.

Deliverable: old/new environment manifest, writer list and cleanup scope. No user data contents or secret values in the manifest.

## 2. Stop old work before clearing or switching

- Put the old application in maintenance and disable signup and mutations. Stop direct backend writers as well as browser controls.
- Disable deployed scheduler triggers and guard the job handlers against execution. Removing cron configuration from a local file alone does not stop live jobs or authenticated manual calls.
- Disable delivery workers, user-linked webhook processing and bootstrap/demo routes; cancel pending notification work and wait for in-flight jobs to finish or fence them out.
- Keep the old backend inaccessible to normal users during preparation. Old cached deployments and direct API requests must not continue writing or sending pushes.

Exit: verify jobs are inactive and no old notification can be delivered. Keep this state during the reset phase; this can mean planned downtime while the rebuild proceeds.

## 3. Produce a clean, reproducible schema

- Rehearse migration into a disposable empty database before provisioning the final backend.
- Review migrations for environment-specific IDs, data changes, test helpers and test invocations. The repository includes auth-user seed helper definitions and references; determine which are merely definitions and which execute. Never replay fixtures blindly.
- Produce a reviewed bootstrap procedure for tables, indexes, foreign keys, functions, triggers, grants and row-level security. Apply required non-user reference data only.
- Do not overwrite managed Auth/Storage schemas from an old dump. Let Supabase provision those and use supported interfaces.
- Preserve existing migration history; add a documented new-project bootstrap manifest or forward migrations rather than rewriting previously deployed history.
- Keep all automatic Coey jobs and outbound deliveries disabled. Exclude Google Contacts functionality and replace the Google-match condition in connection creation with the agreed discovery/acceptance model before enabling connections.
- Do not expose dangerous seed/test functions to ordinary application roles.

Exit: clean bootstrap is reproducible, the selected application build can use it, and no old users or content appear.

## 4. Provision and configure the new environments

- Create the new Production project and an isolated development/test backend with new credentials. Do not copy old service-role keys or old user sessions.
- Create empty storage buckets with reviewed private/public policies, upload limits and access rules. Copy no user files. Static product assets must be classified separately.
- Configure verified signup and login, approved redirect URLs, session settings, email/SMS providers and authorized domains. Verify actual phone OTP delivery; a shared fixed code is not a production login solution.
- Keep signup closed until ready. Disable auto-seeding and profile creation from stale external identities.
- Preserve server-only Sarvam chat configuration; voice remains disabled. Do not carry over Google Contacts sync configuration or imported matches. Google sign-in is a separate decision and configuration if retained.
- Leave scheduled maintenance, nudges and delivery integrations off. The later Coey rebuild will explicitly enable the verified replacement scheduler.

Exit: isolated configuration works with no existing user identities, storage objects or active scheduled delivery.

## 5. Connect one controlled release candidate

- Update client and server Supabase URL/key pairs together, including proxies and upload URL handling. Check every fallback path for old references.
- Rebuild the frontend because Vite client settings are bundled; changing only runtime server variables is insufficient.
- Point local development and ordinary previews at the test backend, not fresh Production. If a protected release candidate uses fresh Production, keep it in maintenance and restrict it to controlled verification.
- Rotate/update application-specific webhook and cron credentials where relevant. Keep credentials out of Git, screenshots and logs.
- Version session and query caches. Reject old tokens against the new backend; clear stale account UI without a redirect loop. Do not replay cached writes from the old backend.

Exit: the release candidate consistently uses the intended new backend, with no client/server split between old and new projects.

## 6. Verify then return to zero

Use temporary controlled accounts to verify:

1. Real signup and phone login; logout and session isolation.
2. A connection request stays pending; only the recipient's explicit Accept establishes a mutual connection. Reciprocal sends do not auto-accept.
3. Pending users cannot message, call or assign directly through API/RPC bypasses. Acceptance alone does not expose private resources.
4. Basic creation, reading and private file access work; another user cannot read private content.
5. No Google Contacts import is required, no old users appear, and no automatic scheduler sends anything.
6. Old cookies/tokens, old notification links and stale integration callbacks cannot recreate accounts or reveal content.

Delete the temporary accounts through the verified cleanup procedure, including their storage, tokens and related rows. Count Auth users, profiles, relationships, owned records, files and queued work again. Expected result: zero user data; necessary system records remain.

Exit: recorded checks distinguish real provider calls from mocked tests. Do not claim phone login works if no actual OTP flow completed.

## 7. Cut over and preserve the clean starting point

- Promote the verified commit to the actual production domain. Verify both the release identifier and backend identity there.
- Keep registration and writes in maintenance if the Coey rebuild is not ready. A fresh backend can be prepared first without inviting people into unfinished behavior.
- Keep old schedules disabled and new schedules disabled. Explicitly record that scheduler reset is complete and replacement scheduling is pending implementation.
- When the agreed product release is ready, open signup. Zero users is the pre-opening condition, not a permanent constraint after people join.

Exit: main domain serves the correct build, all environments target the intended backends and old data is absent from the new live system.

## 8. Retire the old environment

- Inventory retained backups and any shared integrations before deleting the old project. An old project may be needed briefly for recovery; define who can access it and its deletion date.
- After cutover verification and the concrete retirement target are settled, revoke old application credentials, remove old user-linked external access, clear old user-owned storage/data or delete the dedicated old project using supported operations.
- Confirm no other app/environment still depends on it. Do not delete shared cloud resources or Google sign-in configuration simply because Google Contacts is removed.
- Record what was destroyed and any provider-managed backup retention that remains. New-project creation is not proof of old-data erasure.
- A code rollback cannot recover deleted accounts. If the new release fails, remain in maintenance or restore a reviewed environment deliberately; never silently merge old identities back into the fresh system.

## Completion report

Provide the new project identity and production domain; zero-user/data counts before opening; disabled scheduler inventory; tested signup/connection results; environment mapping; old-project retirement status; and any external provider limitation. No claim of a complete reset while an unidentified writer, old job or user-data store remains active.

Order: inventory → stop old writers/jobs → rehearse clean schema → provision/configure → controlled verification → remove test data → cut over in maintenance → rebuild/release → retire old environment on the recorded schedule.
