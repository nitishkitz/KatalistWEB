# Magic Box implementation status — 16 October 2026

This is an implementation audit, not a claim that every item in the larger T0–T12 plan has shipped. No deployment or production migration was performed for this change.

## Available locally

- Compact conversation panel attached to the composer; existing border animation styles remain intact. Grouped task results use quieter rows and clickable titles.
- Follow-ups stay in discussion mode. Explicit flight/photo research such as “check flights from hyd to benguluru” opens Ask rather than creating a Thing. Explicit task instructions retain direct capture.
- Stop/late-response guards, session-scoped history, parked drafts, new/recent discussions. History sent to the model is bounded to 32 messages; this is not unlimited or perfect memory.
- Prepare an editable thought; review title, description, visible assignee, deadline, pace and selected original files before Toss. Assistant suggestions preserve manual edits unless explicitly replaced.
- Assignee, ISO deadline and pace suggestions require supporting user evidence. Relative dates are left for review; a travel date is not automatically a booking deadline.
- Existing atomic server idempotency keys are reused after an uncertain Toss. Submitting and uncertain drafts cannot be silently replaced by switching discussions. Separate description/file failures are reported as enrichment warnings after creation.
- Explicit reading of TXT/CSV/Markdown/JSON originals up to 1 MB, with at most three 6,000-character excerpts. Partial coverage is labeled. Unsupported PDF/image contents are not claimed as understood.
- Real Wikimedia Commons reference images: authenticated, bounded metadata lookup; exact thumbnail/source/license hosts; attribution; timeout; failure/zero-results states. Explicit public-photo requests auto-search. Private/attached/task-photo requests do not auto-search publicly. Other answers expose a manual public-topic search. These references do not prove a fare, schedule, reservation or generated image.
- Photo-only requests use a deterministic response, with visible outcomes owned by the image lookup component. This avoids the contradiction “I can't fetch photos” under successfully loaded photos.

## Prepared but inactive

Owner-only RLS/CAS conversation storage migration and authenticated APIs are implemented and tested in disposable Postgres. Durable history stays disabled until migration, retention notice/deletion UX and cleanup activation are complete. Session-only status is displayed meanwhile; refreshing can lose unacknowledged text/files. No transcript is placed in localStorage (only optional opaque IDs when persistence is enabled).

## Still outside the enabled release

- Live flight quote/inventory adapter, web research adapter and AI image generation/vision. No provider entitlement or working adapter was inferred from the Indus screenshot. The UI never fabricates options to fill this gap.
- Durable conversation list/delete/cleanup deployment and full multi-device reconciliation.
- Payload-hash-bound commit receipts/read-only receipt lookup. Current retry protection uses the existing server-enforced idempotency receipt and locked revision.
- Full branch/split/merge/reorder UI, explicit structured long-term decision memory, general visual artifact exports, and comprehensive mobile/screen-reader rollout checks. No controls claiming those capabilities are exposed.
- Attaching a fetched public reference image to a Thing as a transferred binary. Reference images currently link to their source; selected original user files use the existing private upload path.

## Hyderabad → Bengaluru test investigation

Read-only UI inspection found KT-1110, “Check flights from hyd to benguluru,” with no due date, ticket file, flight number, departure/arrival or fare saved. This exposed the capture-versus-research routing defect fixed above. The original Thing was not edited or deleted.

User clarified travel is today, 16 October 2026. Public schedule page https://www.flight.info/6E6405 lists a valid 1–24 October schedule of 14:30 HYD → 15:50 BLR. This is a published schedule, not verified live status/seat availability, and was not inserted into the app as a quote. Official airport timetable returned no flight data in the accessible response; airline marketing fares are explicitly not live inventory. A booking-data integration remains necessary for verified in-app options.

## Verification

- Earlier focused integration run: 49 tests passed (contracts, steering, commit retry, file sources, actual Postgres RLS/CAS, agent and result UI).
- Follow-up review tests cover untouched draft recovery and preventing discussion replacement during pending/uncertain Toss.
- Photo provider/routing tests cover exact allowed hosts, attribution, fixed provider, provider errors, explicit public requests and private-photo exclusions.
- A real synthetic Wikimedia query returned four attributed images. Browser confirmed Bengaluru thumbnails, source/Creative Commons links and Ask mode. No real task or comment was created by verification.
- Typecheck passed before the last photo presentation adjustment; final typecheck/build results are recorded in the execution ledger.

## Final user-requested refinements and Japan test

Routine session/status and general-answer disclaimer text are hidden by default; actual failures remain visible. Image filenames, counts and attribution prose were removed from the main view; Source disclosures preserve attribution/licence access.

The exact Japan test exposed the model inventing a presidency and giving an obsolete office-holder. Current-office identity questions now require a verified adapter rather than model memory. The implemented authoritative Japan adapter reads the emperor's name from the Imperial Household Agency's current biography heading (not a hardcoded name), corrects the nonexistent presidency, and retrieves a real attributed portrait. Other unconfigured current-office questions abstain. This is deliberately not represented as a general web/leader lookup capability.

Final code: typecheck and production build passed; current-facts/agent tests 18/18 passed. Browser rendered the corrected answer with Naruhito's portrait; screenshot output/coey-conversation-20261016/japan-answer.png. Screenshot is actual app output. No task/comment created and no production deployment performed.
