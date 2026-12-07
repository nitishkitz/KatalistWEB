# Magic Box: a compact answer surface

Status: proposed for approval. No application changes made for this proposal.

## Research references

Reviewed these Mobbin web screens visually:
- Claude response and composer: https://mobbin.com/screens/62554846-ab6f-4d72-b509-7389df69716e
- Claude response typography: https://mobbin.com/screens/66d10150-9b13-4062-b96f-84e50ec10fc1
- Grok response, next-step suggestions, composer: https://mobbin.com/screens/f061623a-7466-4dcc-8a5f-e90f7af63007
- Grok plain-text response: https://mobbin.com/screens/63043aa5-5075-4f3d-a57c-8db181c9884a
- ChatGPT response actions and composer: https://mobbin.com/screens/1f5b6970-6b98-470b-9253-0fe0d9046396

These references show content-led response columns, restrained action toolbars, and composers aligned with the answer. They are observations of these screens, not a claim about every product state. Codex was mentioned by the user but not separately verified in this research.

## Diagnosis of the supplied Katalist screenshot

The 12px gap between the two panels is only one issue. A lavender header with a large icon, repeated question and scope, a bold summary plus paragraph, a separate Showing chip, rounded group containers, bright avatars and two action buttons on every row collectively make the surface feel like another dashboard. Too much visual hierarchy appears before the first useful result.

## Recommended layout

Use one continuous answer-and-composer surface above the Court. Neutral white background, 14px radius and one restrained shadow. Preserve the existing Magic Box purple/blue border animation and its state transitions; keep it on the unified perimeter/composer without adding new broad glow. This user requirement supersedes the earlier neutral-border proposal. Keep the Court context visible with a lighter scrim. Retain close/Escape/outside dismissal and draft preservation.

Desktop width: preferred 680px, maximum 720px, constrained to available Court width and viewport minus 32px. Same width for result and input. Avoid covering With Others. On narrow viewports use the available width and safe-area inset. Content height is intrinsic for short answers, capped at min(60dvh, 520px) for long ones with one internal scroll area. No fixed minimum height. Loading and result states share the same horizontal alignment.

Header: 32px high. Small `Coey · Work` scope label on the left; retry and close icons on the right with accessible names. User question shown once in muted 13px text, wraps to at most two visible lines with an expansion affordance. No oversized assistant emblem.

Answer: 16px semibold heading, 14px body, 20px line height. One succinct summary line for task searches. Long descriptions remain available through an explicit More details disclosure; do not discard substantive caveats or warnings. Do not show redundant Showing chips when scope is already explicit.

Groups: plain small headings with existing lane-colored dots and counts. No enclosing rounded card per group. Retain collapsible groups and expose aria-expanded. Small groups can remain open; long results initially show 5 rows per group with Show remaining N. Do not imply hidden results are absent.

Task rows: 52–64px target for ordinary content, intrinsic height for long titles. Title is the Open Thing action. Second line carries sender, status and due date in quiet 12px text; overdue remains red. Use the existing real avatar only when it helps identify another person; no pink Y avatar for every own task. Optional file count stays inline. One compact outlined Catch / Mark Sorted / Nudge action per row; no separate repeated Open Thing button. Pending, disabled, failure and completed states remain visible and accurately labeled. Existing confirmation semantics remain unchanged.

Composer: attached below a subtle divider, not a second floating glowing box. 48px minimum single-line height, grows for multi-line text. Attachment on left, send/stop on right. Keyboard shortcut appears as a quiet hint only when useful. Follow-up input remains text-safe through loading, error, cancel and retry.

Suggestions: up to three short text rows with a small arrow, rather than purple pill clusters. Show only relevant suggestions; preserve keyboard navigation and show all affordances on touch/focus, not hover alone.

Searching: one small spinner and an honest stage label such as Searching your Things. No fabricated progress percentages. Empty state: one sentence and a useful adjustment. Error: one concise message plus Retry, keep draft and previous useful results when appropriate. General answers use readable text rather than task-row chrome. Calculation cards retain working and breakdowns.

## Example content hierarchy

Coey · Work                                      Retry  Close
what's on my court

21 Things in your court
7 now · 7 next · 7 later

[red dot] Now · 7
Have a call                            [Catch]
Your own · Waiting for Catch · Overdue Oct 13
-------------------------------------------------------
Submit all the findings            [Mark Sorted]
Sudheer · In progress · Overdue Oct 13 · 1 file

Show remaining 5

What needs attention? →
-------------------------------------------------------
+ Ask a follow-up…                                Send

Example is illustrative; live results and actions must come from current server data.

## Implementation scope after approval

MagicBoxAssistant.tsx: shared frame, compact header, loading/error and suggestion chrome.
assistant/results/CoeyResults.tsx: summary hierarchy, plain groups, compact rows and accessible open/title action.
MagicBox.tsx and relevant Court placement: attached composer and available-width constraints.
Do not alter task filtering, owner visibility, AI routing, action authorization or comment posting.

## Bounded verification

Check empty, loading, one-result, grouped results, long titles, many results, errors, follow-ups and action pending states. Desktop Work and Home plus one narrow viewport. Run affected existing tests, typecheck and focused lint once. Add a behavior test only if interactions change. No broad repeat test loops.


## User amendment: preserve motion and support visual general answers

The existing border animations must remain across this redesign, including their reduced-motion behavior. Static mockups illustrate an edge highlight, not actual motion. Earlier neutral-edge mockups must not be interpreted as approval to remove existing animation.

General questions should use the representation that makes the answer easiest to grasp: a sourced image when identification matters, a map for place relationships, a diagram for process/structure, a chart for quantitative comparisons, and concise text for answers that need no visual. Prefer one useful visual plus a short takeaway over decorative image galleries. Expand/download opens a larger artifact view without forcing it on every response. Keep supporting detail accessible. Visual failure falls back to usable text, not a broken image.

The supplied Indus screenshot demonstrates that application's interface, not the capabilities of Katalist's current Sarvam API integration. Before implementation, verify available API/tools and add an explicit structured visual/artifact result path if necessary. Never render arbitrary model HTML/code or invent image URLs. Factual maps/charts need valid source data; generated mockups are illustrative only.

Four concept images have been shown: grouped task results, searching and suggestions, short answer, and a general visual answer with preserved border identity. Generated task/background details are sample content, not database evidence. No application implementation has been made for these concepts.
