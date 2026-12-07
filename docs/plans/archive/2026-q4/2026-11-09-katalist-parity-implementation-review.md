# Katalist parity implementation review

Compared the current web worktree and mobile source with the November 9 handoff. The mobile repository has no commit baseline, so recent file timestamps and the fifth-session ledger identify the reported change set. Statuses below distinguish source findings from live evidence.

| Ticket | Review outcome |
| --- | --- |
| PAR-01 Court deck | Implemented in Court. Signed progress handles next and previous, keyed children preserve gesture state when paint order changes, and the promoted card reaches the front geometry. The current tests exercise geometry and gesture safety. Physical midpoint, rapid reversal, reduced motion and lane boundary evidence is still due. |
| PAR-02 Covers and avatars | List index and detail sign private covers and retain a fallback. The cache-hit refresh bug below keeps this open. Profile image resolution was added at the data layer. Verify actual avatars and membership navigation using a permitted UAT fixture and a missing image fixture. |
| PAR-03 Navigation and loading | The fifth-session ledger leaves route shells and skeletons open. Full-height background, nested navigation and measured route/gesture performance still need acceptance evidence. |
| PAR-04 Calls | Flutter has a CallEngine interface and local controller. A real mobile WebRTC transport and live mobile/web audio and video evidence are still open. |
| PAR-05 Thing details | Inline lane picker and star removal are present in the reported scope. The four Thing sheet snapshots fail, and a web test still expects the removed Starred filter. The timeline, keyboard-safe messaging layout and cache/realtime acceptance on both clients remain open. |
| PAR-06 With Others, Mentions and Nudges | The ledger leaves With Others lanes open. The requested Mentions simplification and spacing, example content and Nudge feedback have no new acceptance evidence. |
| PAR-07 Magic Box, Lists and Buckets | Prior mobile streaming Ask and Toss provide a base. The web worktree also changes Coey conversation and proposal flows. Mobile confirmed actions, Ask attachments, voice and remaining supported List/Bucket actions are open. Deferred backend work stays tracked separately. |
| PAR-08 Morning Digest, Profile and notifications | Web Catch Up has changes for personal dues. No equivalent Flutter Morning Digest implementation was found. Profile destinations, notifications and cross-client deep links still require verification. |
| PAR-09 Chat and files | Previous mobile attachment and Shared Files work is present in the ledger. Shared Files move, view-only affordances, Pixel preview and first-attempt cold link checks remain open. |
| PAR-10 Visual audit | No complete 33-frame comparison or live cross-client acceptance is recorded. Four Thing sheet comparisons already report mismatches. |

## Actionable findings

1. **List cover can expire while the reopened screen stays mounted.** In mobile `lists_providers.dart:32`, a cache hit returns before the refresh timer is registered. The original timer is canceled on provider disposal. Schedule both paths from the original signing time and test open, close, reopen before expiry, and remain open across renewal.
2. **Web test still asserts a removed filter.** `scripts/court-desktop-empty-states.test.mjs:58` requires `filters.starredOnly` in the active filter predicate. Update the expectation to match the intentional removal and verify all remaining filter dimensions still affect the empty state. The type and default also retain the obsolete field in `court-view-model.ts`.
3. **The four Thing sheet baselines need visual review.** Court, List and Nudge differ by 2.95% each and Bucket by 2.30%. Compare actual output to each reference before accepting new baselines. A mismatch alone cannot distinguish intended layout changes from regressions.

No live Pixel or web UI result is claimed in this review.
