# Thing reference ID placement — proposal

Source: Jira web via Mobbin https://mobbin.com/apps/jira-web-44836c63-3482-4c8e-858e-f4fde56445e4/1d2b1cae-2167-4a78-851e-4092d934ff9c/screens
Reviewed list, calendar, detail, dashboard and board references. Board reference: https://mobbin.com/screens/5b0595ae-11b8-4f2f-b056-3a3721184842

Observed: Jira board cards prioritize the title and put a quiet issue key in card metadata below it. Detail places the key in the breadcrumb above the title. Lists and linked-item rows keep key and title together.

Katalist recommendation (adaptation, not a direct copy):
- Expanded Court card: muted 11px monospace KT-1042 under the task title, above actions. Preserve owner/name and due-date row.
- Compact stacked card: muted ID prefix on the title line; no added row or height. Keep task text prominent.
- With Others: ID right-aligned on the avatar/name row; title and due/status stay below.
- Thing detail: ID above heading, click to copy, accessible label and copied feedback.
- IDs stay stable across lane changes and reassignment, remain searchable and appear in copied links/references.
- No colored ID badges; lane colors belong to pace/dates/actions.

Next: revised visual mockup using these placements. No code or schema changes approved by this research task.
