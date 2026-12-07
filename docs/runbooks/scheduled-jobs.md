# Scheduled jobs

Last updated 7 December 2026.

| Job | Route | Runs from | Schedule (UTC) | Notes |
| --- | --- | --- | --- | --- |
| Daily maintenance | `/api/jobs/daily-maintenance` | Vercel Cron (`vercel.json`) | 03:15 daily | |
| Nudge escalation | `/api/jobs/escalate-nudges` | Vercel Cron (`vercel.json`) | 03:30 daily | Sends pushes only when outbound delivery is on |
| Coey follow-ups | `/api/jobs/coey-followups` | Supabase pg_cron + pg_net | Every 5 minutes | URL in `app_config.coey_followups_url`, secret in Vault |
| Code Activity drain | `/api/jobs/code-activity-drain` | Not scheduled | | Manual or external trigger only |

## Switches

Each job answers 503 until both of these are set on the deployment:

- `KATALIST_BACKGROUND_JOBS_ENABLED=true`
- `CRON_SECRET` (Vercel sends it as `Authorization: Bearer …`)

Pushes also need `KATALIST_OUTBOUND_DELIVERY_ENABLED=true` and `FIREBASE_SERVICE_ACCOUNT`.

## Limits

- The Vercel Hobby plan runs each cron at most once a day. Anything more frequent belongs on the Supabase pg_cron tick.
- The two Vercel entries were removed in the 13 October release and restored on 7 December. They only take effect after the next deployment, which needs approval.
