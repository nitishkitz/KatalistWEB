# 05 · Backend, security and platform — manual and hosted checklist

Cases from `../catalogue/05-backend-security-platform.md` that the PGLite replay, the web unit tests, the
preview Playwright suite and the Flutter widget tests cannot show: hosted Supabase behaviour (PostgREST,
Storage API, Realtime authorisation, which migrations a project actually has), a real proxy in front of the
API, and real phones. Use test accounts on **Katalist_uat** only, never production. Do not run the web
reset-demo, `supabase db reset` or `supabase db push` against UAT. Record each run as date, target
(project ref or device and OS), build or deployment URL, result (pass, fail or blocked) and the exact text
or query output.

Before you start:

- Two UAT test accounts, A and B, whose display names start with `zz-test-`. A owns a List that B is not a
  member of. A third account C is a member of that List (view_only is enough).
- Read-only catalog checks run as `supabase db query --linked --file <file>` with a `select` only. Do not
  pass a file that contains any write.
- Phone: the Android debug build (`com.empover.katalist.dev`) and, where noted, an iPhone build, each
  signed in as A. Do not drive someone's personal phone with adb; run these cases by hand.

## Read-only and hosted checks

| ID | Catalogue rows | Steps | Expected |
| --- | --- | --- | --- |
| M-BSP-01 | BUILD-011, RLS-140 (B-17) | On UAT run `select id, public, file_size_limit, allowed_mime_types from storage.buckets order by id;` | `thing-attachments` and `list-covers` exist (no migration creates them; the PGLite test RLS-140 fails for that reason). Record the full list and both buckets' settings. Missing either bucket is a **fail** for attachments or List covers on that project. |
| M-BSP-02 | CONTRACT-001, BUILD-016 | On UAT run `select column_name from information_schema.columns where table_schema = 'public' and table_name = 'thing_comments' and column_name = 'mention_ids';` and `select to_regprocedure('katalist_priv.resolve_mention_profiles(uuid[])') is not null;` (adjust the argument list to the definition in `20261006150000_mention_notifications.sql` if it differs). Then open `docs/runbooks/pending-migrations.md`. | Either both exist on UAT, or the mobile app omits `mention_ids` when the column is missing (see the failing mobile test "Mismatch 1 … PGRST204"). The runbook lists every migration newer than the production baseline, including `20261006150000_mention_notifications.sql`, with its UAT and production status. |
| M-BSP-03 | RLS-111, CONTRACT-012 | In two browser profiles sign in to a UAT deployment as A (List owner) and B (not a member). As A, start a call on the List. As B, open the browser console and subscribe to the private channel `call:<listId>` with `supabase.channel('call:<listId>', { config: { private: true } }).subscribe(console.log)`, then try `channel.send({ type: 'broadcast', event: 'offer', payload: {} })`. Repeat as C (a member). | B's subscription is refused (`CHANNEL_ERROR` or an authorisation error) and B receives no broadcast; B's send is rejected. C joins and exchanges broadcasts. The PGLite test RLS-111 checks the same policies with a reduced `realtime.messages` shim; this run confirms the hosted Realtime service enforces them. |
| M-BSP-04 | API-025 (B-20) | Only on a preview deployment that you control, not production. Send 6 requests to `POST /api/auth/phone-login` with a wrong code, each with a different spoofed `X-Forwarded-For: 203.0.113.<n>` header, from the same client. Then repeat without the header. | The per-IP limiter counts the real client in both runs (the 6th attempt is limited either way). If the spoofed run is never limited, record a **fail** against `src/routes/api/auth/phone-login.ts:9-11`, which trusts the first XFF value. Note which proxy (Vercel or Netlify) fronted the deployment. |

## Real-device checks

| ID | Catalogue rows | Steps | Expected |
| --- | --- | --- | --- |
| M-BSP-05 | NAV-024 | On the Android phone, open the Court and note the newest Thing. Press Home and leave the app in the background for at least 10 minutes. Meanwhile, from the web as B, send A a new Thing. Bring the app to the foreground. | Within the Court read deadline (a few seconds), the new Thing appears without pulling to refresh, and no stale "offline" banner stays on screen. Repeat once on iPhone. Record the time to fresh data. |
| M-BSP-06 | A11Y-009 | Turn on TalkBack (Android) and then VoiceOver (iPhone). Swipe through the Court, open a Thing, then open the Magic Box and swipe through every control. | Every control is announced with a meaningful label and role (for example "Catch, button", not "button" or an icon name). Record each unlabelled control with the screen and its position. |

## Needs UAT approval (not run)

These cases need add-only writes on the shared UAT project. The coordinator has **not** approved UAT
add-only tests, so they are listed here and were not run. If approval is given later, follow the rules in
the catalogue section "How backend tests can run safely" (dedicated `zz-test-` accounts, run-prefixed rows,
cleanup through user-scoped RPCs only, no service-role key, gated behind an explicit approval variable).

| ID | Catalogue rows | What it would check on hosted Supabase | Why PGLite is not enough |
| --- | --- | --- | --- |
| U-BSP-01 | RLS-085 (B-24) | B re-registers a device token that A registered earlier through the real PostgREST upsert (`onConflict: token`). | Confirms the PostgREST upsert shape and error text the mobile app receives. |
| U-BSP-02 | RLS-142 to RLS-145 (B-03) | An outsider creates a signed URL for a `list-chat`, `hub-files` or `list-covers` object of another List, and uploads into that List's prefix through the Storage API. | The Storage API (signed URLs, upsert headers) is not in PGLite; the SQL policies are already shown to be too wide. |
| U-BSP-03 | RLS-146, RLS-147, RLS-150 | Staging upload, final-key read and Hub blob removal through the Storage API with real JWTs. | Same as above. |
| U-BSP-04 | CONTRACT-002, CONTRACT-003 | Call each mobile RPC once with its named parameters through PostgREST (as A) to confirm overload resolution and PGRST error codes. | PGLite has no PostgREST, so overload resolution by parameter name is not exercised. |
| U-BSP-05 | RLS-045, CONTRACT-005 (B-16) | Re-link an existing Bucket note link with the real `upsert(..., { onConflict })`. | Confirms the exact PostgREST error the web and mobile apps get. |
| U-BSP-06 | BUILD-010 | Apply one UAT-lag migration a second time on a disposable branch project (never on shared UAT). | Requires a hosted project; the PGLite test BUILD-010 already shows which files are not re-runnable. |
