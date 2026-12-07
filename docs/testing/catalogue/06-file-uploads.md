# 06 · File uploads (all storage buckets) — test-case catalogue

Written 7 Dec 2026 from the code on branch `test/full-coverage-20261207` (web) and the current
`katalist_mobile` working tree. Each row is written for the intended behaviour. Where the code does
something else, the row says what it does today and the matching test is expected to fail (see
`../failures/06-file-uploads.md`). Where no document or code defines the intended behaviour, the row is
marked **decision needed**, records what the code does today, and the test checks only the
server-enforced safety floor (no multi-gigabyte objects, no cross-folder or cross-List writes).

## Scope: the storage buckets

| Code | Bucket | Public | Created by a migration | Server size / type limit | Web writer | Mobile writer |
| --- | --- | --- | --- | --- | --- | --- |
| AVA | `avatars` | yes | `20260819194000`, `20261005090000` | none | `src/features/me/use-profile.ts:91` (`useUploadAvatar`) | `you_repository.dart:288`, `onboarding_services.dart:89` |
| PCOV | `profile-covers` | yes | `20261206120000:15` | 2 MiB; JPEG, PNG, WebP | `src/features/me/use-profile-cover.ts:62` | `you_repository.dart:313` |
| CHAT | `list-chat` | no | `20260918100000:16`, `20261006140000:5` | none | `src/features/lists/use-list-messages.ts:239`; call whiteboard and "Present a document" `src/features/calls/ListCallPanel.tsx:334,352` | `lists_feature_repository.dart:377` |
| LCOV | `list-covers` | no | **no** (policies only: `20260916130000`, `20261006120000`) | none (bucket missing in a fresh project) | `src/routes/lists.index.tsx:410` | `lists_feature_repository.dart:246` |
| HUB | `hub-files` | no | `20260918210000:236`, `20261006140000:9` | none | `src/features/hub/use-hub-files.ts:143` | `team_hub_repository.dart:353` |
| THING | `thing-attachments` | no | **no** (policies `20261005100000`; header of `20260824122123:12` says provision by hand with a 20 MiB limit) | row CHECK and `reserve_thing_attachment`: 1 byte to 20 MiB | `src/features/things/attachments.ts:141` (+ `server/handlers/things/complete-attachment.post.ts`) | `thing_detail_repository.dart:446`, `toss_backend.dart:246` |
| NOTE | `bucket-note-files` | no | `20260930140000:70` | none | `src/features/buckets/use-bucket-note-files.ts:88` (tus resumable above 6 MiB) | `bucket_work_repository.dart:325` |
| DCOV | `design-covers` | no | `20261009110000:25` | 5 MiB; PNG, JPEG, WebP | `src/features/designs/covers.ts`, `covers-supabase.ts` | none (web only) |
| QA | `qa-evidence` | no | `20261009144940:1485` | 25 MiB (MIME enforced by `qa_begin_evidence`) | `src/features/qa/api.ts:270` via `server/handlers/qa/evidence/*` | none (web only) |

No other bucket is used: a search of `src/`, `server/` and `katalist_mobile/lib/` for `storage.from(`,
`upload(`, `uploadBinary`, `signUrls`, `remove(` and `*Bucket` constants finds only these nine. Coey
file sources (`src/domain/coey/*`, `lib/domain/coey/file_sources.dart`) are read locally and never
uploaded.

Two buckets have no creating migration (`list-covers`, `thing-attachments`); a fresh project built
from `supabase/migrations` cannot store List covers or Thing files (also BUILD-011 and B-17 in 05).

## Layers and test files

| Layer | Files written for this catalogue |
| --- | --- |
| web-unit | `tests/unit/upload-avatar-profile-cover.test.mjs`, `tests/unit/upload-list-chat.test.mjs`, `tests/unit/upload-hub-files.test.mjs`, `tests/unit/upload-bucket-note-files.test.mjs`, `tests/unit/upload-thing-attachments.test.mjs`, `tests/unit/upload-error-messages.test.mjs` |
| backend-sql | `tests/unit/backend/upload-bucket-inventory.test.mjs`, `tests/unit/backend/upload-profile-storage.test.mjs`, `tests/unit/backend/upload-thing-attachments-sql.test.mjs`, `tests/unit/backend/upload-bucket-note-files-sql.test.mjs`, `tests/unit/backend/upload-list-keys-sql.test.mjs` |
| web-e2e | `tests/e2e/preview/uploads.spec.ts` (demo mode; storage requests are intercepted) |
| mob-widget | `katalist_mobile/test/features/uploads/uploads_repository_test.dart` |
| mob-integration | `katalist_mobile/integration_test/uploads_test.dart` (analysed, not run on a device) |
| manual-device | `docs/testing/manual/06-file-uploads.md` |

Rows already covered by another catalogue's test name that test path. "GAP" means no automated test
exists yet and none was added here (usually because the case needs a real Storage API or a device;
those rows are in the manual checklist).

Storage-policy probes for `list-chat`, `hub-files`, `list-covers` and `bucket-note-files` by role (owner,
member, non-member, removed member, anonymous) belong to the collaboration agent
(`tests/unit/backend/collab-storage.test.mjs`; catalogue 03 STOR-001…007, MEM-016, NOTE-013; catalogue 05
RLS-142…145, RLS-150). This file only adds what those
rows do not cover: path traversal in keys, and the database rows (`list_messages.attachment`,
`hub_files.storage_path`, `lists.cover_storage_path`) that may point at another List's objects.

---

## UPL-ALL · Cross-bucket rules

| ID | Case | Platform | Layer | Priority | Existing coverage |
| --- | --- | --- | --- | --- | --- |
| UPL-ALL-001 | Given a database built only from `supabase/migrations`, then all nine buckets exist (`avatars`, `profile-covers`, `list-chat`, `list-covers`, `hub-files`, `thing-attachments`, `bucket-note-files`, `design-covers`, `qa-evidence`). Today `list-covers` and `thing-attachments` are missing. | backend | backend-sql | P1 | tests/unit/backend/upload-bucket-inventory.test.mjs |
| UPL-ALL-002 | Given the bucket rows, then only `avatars` and `profile-covers` are public; every other bucket is private (read through signed URLs only). | backend | backend-sql | P1 | tests/unit/backend/upload-bucket-inventory.test.mjs |
| UPL-ALL-003 | **Decision needed** (server size limits). Given any user-writable bucket, then `storage.buckets.file_size_limit` is set and is no larger than the client cap for that bucket (avatars ≤ 5 MiB proposed, list-chat 50 MiB, hub-files 50 MiB, bucket-note-files 200 MiB, list-covers 5 MiB, thing-attachments 20 MiB). Today `avatars`, `list-chat`, `hub-files` and `bucket-note-files` have no limit, so only the project-wide Storage limit stops a direct API upload of any size. | backend | backend-sql | P1 | tests/unit/backend/upload-bucket-inventory.test.mjs |
| UPL-ALL-004 | **Decision needed** (server type limits). Given an image-only bucket (`avatars`, `list-covers`, `profile-covers`, `design-covers`), then `allowed_mime_types` is limited to raster image types and excludes `image/svg+xml` and `text/html`. Today `avatars` (public) has no list, so a direct API call can publish an HTML or SVG file at a public avatars URL. | backend | backend-sql | P1 | tests/unit/backend/upload-bucket-inventory.test.mjs |
| UPL-ALL-005 | Given any upload error, then the message names the cause: offline, network, too large (413), unsupported type (415), storage not set up ("bucket not found"), permission (401/403/RLS), name collision (409); otherwise the server message or the fallback. | web | web-unit | P2 | tests/unit/upload-error-messages.test.mjs |
| UPL-ALL-006 | Given the same upload rules on web and mobile (chat 50 MB, hub 50 MB, notes 200 MB, profile cover 2 MB, List cover 5 MB, Thing file 20 MiB), then both clients use the same limits and the same safe-name rule (`[^\w.-]+` → `_`, cut to 80/100/120). Web Thing files allow 50 MB while the server allows 20 MiB (see UPL-THING-002). | both | web-unit, mob-widget | P2 | tests/unit/upload-thing-attachments.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-ALL-007 | Given an object key built from a user file name containing `../`, `/`, `\`, NUL, emoji, Hindi or Arabic text, or 300 characters, then the stored key contains only `[A-Za-z0-9_.-]` after the client-chosen prefix, never a `/` from the name, and the shown name is the original. | both | web-unit, mob-widget | P1 | tests/unit/upload-list-chat.test.mjs; tests/unit/upload-hub-files.test.mjs; tests/unit/upload-bucket-note-files.test.mjs; tests/unit/upload-thing-attachments.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-ALL-008 | Given a storage policy that checks `(storage.foldername(name))[1] = auth.uid()`, when a user writes `<own uid>/../<other uid>/x`, then the write is refused (by policy or by the Storage API's key validation). The policies alone admit it; the Storage API is the only guard today. **Verify on Katalist_uat by hand** (manual M-UPL-14). | backend | backend-sql, manual-device | P2 | tests/unit/backend/upload-profile-storage.test.mjs; tests/unit/backend/upload-bucket-note-files-sql.test.mjs; manual |
| UPL-ALL-009 | Given a failed upload anywhere, then no object is left behind without a database row that points at it (orphan). Per-bucket rows below list where today's code leaves orphans. No sweep exists for `list-chat`, `hub-files`, `bucket-note-files`, `list-covers`, `avatars` or `thing-attachments` staging (only `qa-evidence` has `/api/qa/evidence/cleanup`). | both | web-unit, mob-widget | P2 | per bucket |
| UPL-ALL-010 | Given demo mode (Demo Persona), when any upload control is used, then no request reaches a live Storage endpoint and the person sees either a local result or a clear "not saved in the demo" message. | web | web-e2e | P1 | tests/e2e/preview/uploads.spec.ts |
| UPL-ALL-011 | Given a mobile picker, then the file is not read entirely into memory before the size check; today every picker (`list_pickers.dart:26-63`, `device_services.dart:128-133`, `pickers.dart:18-30`) calls `readAsBytes()` first, so a 2 GB video can exhaust memory before "Files must be 50 MB or smaller." appears. | mobile | manual-device | P2 | manual M-UPL-03 |

---

## UPL-AVA · `avatars` (profile photo)

| ID | Case | Platform | Layer | Priority | Existing coverage |
| --- | --- | --- | --- | --- | --- |
| UPL-AVA-001 | Given a JPEG, PNG or WebP photo, when the person uploads it, then it is stored at `avatars/<uid>/avatar.<jpg/png/webp>` with upsert and that content type, and `profiles.avatar_url` becomes the public URL plus `?v=<ms>`. | both | web-unit, mob-widget, mob-integration | P1 | tests/unit/upload-avatar-profile-cover.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart; katalist_mobile/integration_test/uploads_test.dart; catalogue 01 PROF-008 |
| UPL-AVA-002 | Given the photo shows in Me, Team and Court avatars, when the upload succeeds, then profile, directory, assignable, Court, Lists and Thing caches refresh. | web | web-unit | P3 | catalogue 01 PROF-008 (GAP there) |
| UPL-AVA-003 | **Decision needed** (avatar size). No client or bucket size limit exists on web; mobile downsizes to 1024 px at quality 85 (`onboarding_services.dart:66`). Proposed: refuse over 5 MB on web with a message. Test today: the bucket has a server limit (UPL-ALL-003, fails). | both | backend-sql | P2 | tests/unit/backend/upload-bucket-inventory.test.mjs |
| UPL-AVA-004 | Given a file that is not JPEG, PNG or WebP (PDF, SVG, GIF, HEIC), when it reaches the upload hook, then it is refused before upload. Today web relies only on the `accept` attribute (`me.tsx:557`) and uploads anything as `avatar.jpg` with the file's own content type. | web | web-unit | P2 | tests/unit/upload-avatar-profile-cover.test.mjs |
| UPL-AVA-005 | Given a file whose name says `.png` but whose bytes are a PDF (MIME vs extension mismatch), then it is refused. Today no signature check exists for avatars (only design covers sniff bytes). | both | web-unit | P3 | tests/unit/upload-avatar-profile-cover.test.mjs |
| UPL-AVA-006 | Given an empty (0-byte) file, then it is refused with a message and nothing uploads. Today web and mobile upload it. | both | web-unit, mob-widget | P2 | tests/unit/upload-avatar-profile-cover.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-AVA-007 | Given any file name (unicode, 300 characters, `../x.png`), then the key is always `<uid>/avatar.<ext>`; the name never reaches the key. | both | web-unit, mob-widget | P3 | tests/unit/upload-avatar-profile-cover.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-AVA-008 | Given an existing `avatar.png`, when a JPEG replaces it, then the old `avatar.png` is removed. Today the new file goes to `avatar.jpg` and `avatar.png` stays public forever (orphan). Same on mobile. | both | web-unit, mob-widget | P2 | tests/unit/upload-avatar-profile-cover.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-AVA-009 | Given the same type twice, then upsert overwrites the one object and the `?v=` value changes so caches show the new photo. | both | web-unit, mob-widget | P3 | tests/unit/upload-avatar-profile-cover.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-AVA-010 | Given the storage upload fails, then `avatar_url` is not changed and the error reaches the person; web keeps the file and offers Retry. | both | web-unit | P2 | tests/unit/upload-avatar-profile-cover.test.mjs; tests/unit/me-preferences-and-avatar.test.mjs ("a failed avatar upload keeps the file and offers Retry") |
| UPL-AVA-011 | Given the profile update fails after a successful upload, then the error reaches the person (the object stays; same key, so no orphan). | web | web-unit | P3 | tests/unit/upload-avatar-profile-cover.test.mjs |
| UPL-AVA-012 | Given a Demo Persona, then the upload is refused with "Photos are demo-only and aren’t saved to a live profile." and no storage call is made. | web | web-unit, web-e2e | P2 | tests/unit/upload-avatar-profile-cover.test.mjs; tests/e2e/preview/uploads.spec.ts |
| UPL-AVA-013 | Given storage policies, then anyone (also anonymous) can read; only the owner can insert, update or delete inside `<uid>/`; another user's folder and the bucket root are refused; anonymous cannot write. | backend | backend-sql | P1 | tests/unit/backend/upload-profile-storage.test.mjs; catalogue 01 PROF-009, 05 RLS-141 |
| UPL-AVA-014 | Given a key `<own uid>/../<other uid>/avatar.png`, then the write is refused (UPL-ALL-008; the policy alone admits it). | backend | backend-sql | P2 | tests/unit/backend/upload-profile-storage.test.mjs |
| UPL-AVA-015 | Multiple files, cancel mid-upload and progress: not offered (one photo; a spinner "Uploading…"). Mobile offline: the upload fails with "No connection. Check your network and try again." and the old photo stays. | both | mob-widget | P3 | katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-AVA-016 | Signed URLs: not used (public bucket). Delete: no "remove photo" exists; **decision needed** whether a person can remove their photo. | both | — | P3 | decision needed |
| UPL-AVA-017 | Given the onboarding (Start 09) or You page photo picker on a real phone, when a gallery photo or (onboarding) camera photo is picked, then it is downscaled to at most 1024 px, uploads and shows. | mobile | manual-device | P2 | manual M-UPL-01 |

## UPL-PCOV · `profile-covers` (profile banner photo)

| ID | Case | Platform | Layer | Priority | Existing coverage |
| --- | --- | --- | --- | --- | --- |
| UPL-PCOV-001 | Given a JPEG, PNG or WebP, then it is stored at `profile-covers/<uid>/cover.<ext>` with upsert and `profiles.cover_url` gets the public URL plus `?v=`. | both | web-unit, mob-widget | P1 | tests/unit/me-cover-photo-upload.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-PCOV-002 | Size: exactly 2 MiB is accepted; 2 MiB + 1 byte is refused ("Choose an image under 2 MB." web; "That photo is over 2 MB. Pick a smaller one." mobile); the bucket also limits to 2 MiB. | both | web-unit, backend-sql, mob-integration | P1 | tests/unit/me-cover-photo-upload.test.mjs; tests/unit/backend/upload-bucket-inventory.test.mjs; katalist_mobile/integration_test/uploads_test.dart |
| UPL-PCOV-003 | Types: GIF, SVG, HEIC and PDF are refused ("Choose a JPEG, PNG or WebP image."); the bucket allows only JPEG, PNG and WebP. On mobile a HEIC or GIF from the gallery is uploaded as `cover.jpg` with `image/jpeg` (`you_repository.dart:314-316`), so the label does not match the bytes; it should be converted or refused. | both | web-unit, mob-widget, backend-sql | P2 | tests/unit/me-cover-photo-upload.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart; tests/unit/backend/upload-bucket-inventory.test.mjs |
| UPL-PCOV-004 | Given an empty (0-byte) image file, then it is refused. Today `coverFileProblem` accepts size 0. | both | web-unit, mob-widget | P3 | tests/unit/upload-avatar-profile-cover.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-PCOV-005 | Given a PNG cover, when a JPEG replaces it, then `cover.png` is removed (today orphaned and still public). | both | web-unit, mob-widget | P2 | tests/unit/upload-avatar-profile-cover.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-PCOV-006 | Given "Remove photo" (web) or picking a preset theme (mobile), then `cover_url` is cleared **and** the stored object is deleted. Today only the URL is cleared; the photo stays publicly readable at its old URL. | both | web-unit, mob-widget | P2 | tests/unit/upload-avatar-profile-cover.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-PCOV-007 | Given the database has no `cover_url` column or bucket, then the upload says "Cover photos aren’t available yet." and the theme still shows. | both | web-unit | P3 | tests/unit/me-cover-photo-upload.test.mjs; catalogue 01 PROF-012 |
| UPL-PCOV-008 | Storage policies: public read; insert, update and delete only inside `<uid>/`; another user's folder and anonymous writes refused; `<uid>/../<other>/cover.png` refused. | backend | backend-sql | P1 | tests/unit/backend/upload-profile-storage.test.mjs; catalogue 01 PROF-013 |
| UPL-PCOV-009 | Name, duplicates, multiple, cancel, progress: the key is always `<uid>/cover.<ext>`; one file; no cancel or progress. Mobile offline: clear "No connection…" error. | both | mob-widget | P3 | katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-PCOV-010 | Given the You cover picker on a phone, then the photo is downscaled to at most 1600 px at quality 85 before the 2 MB check; a 12 MP camera photo therefore fits. | mobile | manual-device | P2 | manual M-UPL-02 |

## UPL-CHAT · `list-chat` (List and conversation chat attachments, call whiteboard images, presented documents)

| ID | Case | Platform | Layer | Priority | Existing coverage |
| --- | --- | --- | --- | --- | --- |
| UPL-CHAT-001 | Given a file of 50 MB or less, then it uploads to `list-chat/<listId>/<authorId>/<uuid>-<safeName>` with its content type and `upsert: false`, shows "<name> ready to send", and the sent message carries `{key, name, mime, size}`. | both | web-unit, mob-widget | P1 | tests/unit/upload-list-chat.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart; catalogue 03 CHAT-012 (tests/unit/list-chat-panel-catalogue.test.mjs) |
| UPL-CHAT-002 | Size: exactly 50 MiB is accepted; 50 MiB + 1 byte is refused with "Files must be 50 MB or smaller." and nothing uploads. The upload function itself must refuse it too, because the call whiteboard paste path (`ListCallPanel.tsx:334`) skips the panel check. Today the web hook has no limit. | both | web-unit, mob-widget, web-e2e | P1 | tests/unit/upload-list-chat.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart; tests/e2e/preview/uploads.spec.ts; catalogue 03 CHAT-013 |
| UPL-CHAT-003 | **Decision needed** (types). Any file type is accepted in chat (documents, media, audio, archives, executables). Today there is no block list; the server has none either. Test today: the key and the stored MIME come from the file, and a 0-byte file is refused (UPL-CHAT-004). | both | — | P3 | decision needed |
| UPL-CHAT-004 | Given an empty (0-byte) file, then it is refused before upload with a message. Today both clients upload it. | both | web-unit, mob-widget | P3 | tests/unit/upload-list-chat.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-CHAT-005 | Given names with unicode, spaces, `../`, `/` or 300 characters, then the key segment is `[\w.-]` only, at most 80 characters, `file` when nothing is left, and the message shows the original name. | both | web-unit, mob-widget | P2 | tests/unit/upload-list-chat.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-CHAT-006 | Given two files with the same name, then each gets its own key (uuid prefix) and neither overwrites the other. | both | web-unit, mob-widget | P3 | tests/unit/upload-list-chat.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-CHAT-007 | Multiple files: one staged attachment per message; a second pick says "Send or remove the current attachment first." When a second upload finishes after another was staged (race), the second object must be deleted; today it is orphaned (`ListChatPanel.tsx:395-398`). | web | web-unit | P3 | catalogue 03 CHAT-013 (tests/unit/list-chat-panel-catalogue.test.mjs); race GAP |
| UPL-CHAT-008 | Given a staged attachment, when the person removes it or leaves the chat, then the uploaded object is deleted. Today it is orphaned on both platforms. | both | web-unit, mob-widget | P2 | catalogue 03 CHAT-014 (GAP there) |
| UPL-CHAT-009 | Cancel mid-upload: not offered on either platform (no abort). **Decision needed** whether a long upload can be cancelled. | both | — | P3 | decision needed |
| UPL-CHAT-010 | Given the network fails during upload, then web says "Network error while uploading. Check your connection and retry." (offline: "You appear to be offline. Reconnect and retry.") and nothing is staged; mobile shows "No connection. Check your network and try again." | both | web-unit, mob-widget | P2 | tests/unit/upload-error-messages.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart; catalogue 03 CHAT-013 |
| UPL-CHAT-011 | Mobile offline: the chat shows "You’re offline. Showing what was already loaded."; attaching fails with the clear "No connection…" message; nothing is queued. | mobile | mob-widget, manual-device | P3 | katalist_mobile/test/features/uploads/uploads_repository_test.dart; manual M-UPL-08 |
| UPL-CHAT-012 | Progress: web shows an uploading state on the attach button; no percentage. Mobile shows a spinner. | both | — | P3 | catalogue 03 CHAT-012 |
| UPL-CHAT-013 | Given the List or session changed during an upload (identity epoch), then the result is dropped with "This chat session has ended."; given the List is hidden or access was lost, then "That List isn’t available." and no upload. | web | web-unit | P2 | tests/unit/upload-list-chat.test.mjs |
| UPL-CHAT-014 | Given a Demo Persona, then no request reaches live storage. Today `uploadAttachment` does not check preview mode and calls Storage. | web | web-unit, web-e2e | P2 | tests/unit/upload-list-chat.test.mjs; tests/e2e/preview/uploads.spec.ts |
| UPL-CHAT-015 | Delete: deleting a message (soft delete) should make its attachment unreadable to others; today the object stays and the row stays readable (catalogue 03 CHAT-032). | both | backend-sql | P2 | catalogue 03 CHAT-032 |
| UPL-CHAT-016 | Given a message attachment, then a link is shown only with a verified signed URL (1 h); an expired URL is re-signed on the next read; otherwise "File unavailable". | both | web-unit | P2 | catalogue 03 CHAT-015, STOR-010 |
| UPL-CHAT-017 | Storage policies by role (owner, collaborator, viewer, non-member, removed member, anonymous) for read, insert, update and delete under `<listId>/<authorId>/`. Today any signed-in user can read and write anywhere in the bucket. | backend | backend-sql | P1 | tests/unit/backend/collab-storage.test.mjs (catalogue 03 STOR-004, STOR-005, MEM-016, CHAT-029); 05 RLS-142, RLS-145 |
| UPL-CHAT-018 | Given a member of List A, when they insert a `list_messages` row in A whose `attachment.key` points at `B/<x>/file` (another List) or at another author's folder in A, then the insert is refused. Today the key is not checked, so the row makes List A's members request (and, with today's open read policy, receive) a signed URL for List B's file. | backend | backend-sql | P1 | tests/unit/backend/upload-list-keys-sql.test.mjs |
| UPL-CHAT-019 | Given a key `<L>/<me>/../../<M>/<x>/f`, then the insert is refused (UPL-ALL-008). | backend | backend-sql | P2 | tests/unit/backend/upload-list-keys-sql.test.mjs |
| UPL-CHAT-020 | Given "Present a document" in a call, then only PDF, Word, Excel and images up to 50 MB are accepted; the object goes to `list-chat` with no chat message, so nothing ever deletes it. **Decision needed**: delete presented documents and pasted whiteboard images when the call ends. | web | web-unit | P3 | catalogue 03 CALL-035; orphan decision needed |
| UPL-CHAT-021 | Given a pasted whiteboard image in a call, then the same 50 MB limit applies (today none; see UPL-CHAT-002). | web | web-unit | P3 | tests/unit/upload-list-chat.test.mjs |
| UPL-CHAT-022 | Given a mobile chat "+" sheet, when Document, Camera, Photos and videos or Audio is used on a real phone, then the picker opens, a camera photo is downscaled to 2560 px at quality 85, the file uploads and the bubble shows it; a denied camera permission says "Couldn't open the camera." | mobile | manual-device | P2 | manual M-UPL-04 |

## UPL-LCOV · `list-covers` (List cover image)

| ID | Case | Platform | Layer | Priority | Existing coverage |
| --- | --- | --- | --- | --- | --- |
| UPL-LCOV-001 | Given a valid image, when a List is created or edited, then it uploads to `list-covers/<listId>/<uuid>.<ext>` and `set_list_cover` stores that path; the card shows the signed (1 h) cover. | both | web-unit, mob-widget | P1 | catalogue 03 LIST-025 (tests/unit/lists-index-page.test.mjs); katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-LCOV-002 | Size: exactly 5 MiB is accepted; 5 MiB + 1 byte is refused with "Image must be under 5 MB." and nothing is staged. | both | web-unit, web-e2e | P2 | catalogue 03 LIST-024 (tests/unit/lists-index-page.test.mjs); tests/e2e/preview/uploads.spec.ts |
| UPL-LCOV-003 | Types: a non-image says "Please choose an image file." Today any `image/*` passes, including `image/svg+xml` and HEIC (`lists.index.tsx:397`); the bucket has no MIME list (it is not even created). Intended: PNG, JPEG, WebP only, like design covers. | both | web-e2e, backend-sql | P2 | tests/e2e/preview/uploads.spec.ts; tests/unit/backend/upload-bucket-inventory.test.mjs |
| UPL-LCOV-004 | Given a name with no extension (`cover`) or a misleading one (`photo.php`), then the key uses an extension from the image type, not the name. Today web takes the last `.` part of the name (`lists.index.tsx:413`), giving `<uuid>.cover` or `<uuid>.php`; mobile uses the picked extension. | both | mob-widget | P3 | katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-LCOV-005 | Empty (0-byte) image: refused. Today accepted on both platforms. | both | mob-widget | P3 | katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-LCOV-006 | Given the upload succeeds but `set_list_cover` fails, then the uploaded object is deleted and "Saved, but the cover image could not be uploaded." shows. Today the object is orphaned. | both | mob-widget | P2 | katalist_mobile/test/features/uploads/uploads_repository_test.dart; catalogue 03 LIST-026 (toast) |
| UPL-LCOV-007 | Given a List with a cover, when the owner sets a new one, then the old object is deleted. Today every replacement orphans the previous object (`set_list_cover` returns the List, not the old key). | both | mob-widget | P2 | katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-LCOV-008 | Given "Remove cover image" in Edit List, then the path is cleared and the object deleted (today only cleared). | both | web-unit | P3 | catalogue 03 LIST-029 (path cleared only) |
| UPL-LCOV-009 | Given `set_list_cover(L, path)` or `create_list(..., p_cover_storage_path)`, when the path is outside `L/` (another List's cover, `../`), or no object exists at it, then the call is refused. Today the `lists_cover_private_path` CHECK (`20260825102422:14`) refuses the first two; a path with no uploaded object is stored. | backend | backend-sql | P1 | tests/unit/backend/upload-list-keys-sql.test.mjs |
| UPL-LCOV-010 | Given a collaborator, viewer or non-owner, when they call `set_list_cover`, then it fails with "List not found". | backend | backend-sql | P2 | tests/unit/backend/upload-list-keys-sql.test.mjs |
| UPL-LCOV-011 | Storage policies by role for `list-covers/<L>/…`. Today any signed-in user can read every cover and write anywhere (INSERT checks only `owner = auth.uid()`). | backend | backend-sql | P1 | tests/unit/backend/collab-storage.test.mjs (catalogue 03 STOR-001, STOR-002, MEM-016); 05 RLS-144, RLS-145 |
| UPL-LCOV-012 | Given an expired cover URL, then the next List read re-signs it (covers are re-signed on every fetch; no long-lived URL is stored). | both | web-unit | P3 | catalogue 03 STOR-010; tests/unit/map-list-rows-catalogue.test.mjs |
| UPL-LCOV-013 | Downscaling: none on either platform (mobile `listImagePickerProvider` passes no `maxWidth`), so a normal phone photo over 5 MB is refused instead of shrunk. **Decision needed**: downscale covers like the profile cover (1600 px). | mobile | manual-device | P3 | manual M-UPL-05; decision needed |
| UPL-LCOV-014 | Demo mode: creating a List with a cover skips the upload (`isPreviewMode`) and still creates the List. | web | web-e2e | P3 | tests/e2e/preview/uploads.spec.ts |
| UPL-LCOV-015 | Multiple, cancel, progress, offline: one image; no cancel; a disabled Create button while saving; mobile offline fails with the clear message and the List is still created. | both | mob-widget | P3 | katalist_mobile/test/features/uploads/uploads_repository_test.dart |

## UPL-HUB · `hub-files` (conversation Files tab)

| ID | Case | Platform | Layer | Priority | Existing coverage |
| --- | --- | --- | --- | --- | --- |
| UPL-HUB-001 | Given a file of 50 MB or less, then it uploads to `hub-files/<listId>/<uuid>-<safeName>` and a `hub_files` row records list, folder, original name, path, MIME, size and uploader; the list refreshes ("Uploaded <name>" on mobile). | both | web-unit, mob-widget | P1 | tests/unit/upload-hub-files.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart; catalogue 04 HUB-025 |
| UPL-HUB-002 | Size: exactly 50 MiB accepted; 50 MiB + 1 byte refused ("Files must be 50 MB or smaller." web; "Files can be up to 50 MB." mobile) with no request. | both | web-unit, mob-widget | P1 | catalogue 04 HUB-025; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-HUB-003 | **Decision needed** (types). Any type is accepted; no server list. | both | — | P3 | decision needed |
| UPL-HUB-004 | Empty (0-byte) file: refused. Today uploaded on both platforms. | both | web-unit, mob-widget | P3 | tests/unit/upload-hub-files.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-HUB-005 | Names with unicode, `../`, `/` or 300 characters: key segment `[\w.-]`, at most 120 characters; the row keeps the original name. | both | web-unit, mob-widget | P2 | tests/unit/upload-hub-files.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-HUB-006 | Duplicate names: two rows and two objects; both listed. | both | web-unit | P3 | tests/unit/upload-hub-files.test.mjs |
| UPL-HUB-007 | Given the upload succeeds but the `hub_files` insert fails (for example a viewer, or a removed member), then the object is deleted and the error shown. Today it is orphaned (`use-hub-files.ts:151-162`; `team_hub_repository.dart:363-369`). | both | web-unit, mob-widget | P2 | tests/unit/upload-hub-files.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-HUB-008 | Given a file is deleted, then the row is soft-deleted and the object removed. When the remover is not the uploader (a collaborator), storage refuses the removal silently; the leftover must be removed or reported (catalogue 05 RLS-150). | both | web-unit, mob-widget | P2 | tests/unit/upload-hub-files.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart; catalogue 05 RLS-150 |
| UPL-HUB-009 | Given a `hub_files` row inserted by a collaborator of List A with `storage_path` under `B/` (another List) or `../`, then the insert is refused. Today any path is stored and every member of A can then sign it. | backend | backend-sql | P1 | tests/unit/backend/upload-list-keys-sql.test.mjs |
| UPL-HUB-010 | Storage policies by role (owner, collaborator, viewer, non-member, removed member, anonymous). Today any signed-in user can read everything and write anywhere. | backend | backend-sql | P1 | tests/unit/backend/collab-storage.test.mjs (catalogue 03 STOR-006); 04 HUB-031; 05 RLS-143 |
| UPL-HUB-011 | Signed URL (1 h): an image opens in the preview dialog, other files in a new tab; a URL that cannot be signed shows an error, not a broken link. | both | web-unit | P2 | catalogue 04 HUB-029 |
| UPL-HUB-012 | Network failure: the error is shown with the cause (UPL-ALL-005), nothing is listed, and the person can pick the file again. Mobile offline gives "No connection…". | both | web-unit, mob-widget | P2 | tests/unit/upload-error-messages.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-HUB-013 | Multiple files, cancel, progress: one file per pick; no cancel; a busy state only. | both | — | P3 | catalogue 04 HUB-025 |
| UPL-HUB-014 | Given a real phone, when Upload in a conversation's Files opens the system picker, then a large real file (40 MB video) uploads over a slow network and appears. | mobile | manual-device | P2 | manual M-UPL-06 |

## UPL-THING · `thing-attachments` (Thing files: Magic Box / Toss, Thing detail, comments)

| ID | Case | Platform | Layer | Priority | Existing coverage |
| --- | --- | --- | --- | --- | --- |
| UPL-THING-001 | Given a file, then the saga runs: upload to `staging/<uid>/<clientId>/<safeName>`, `reserve_thing_attachment`, `/api/things/complete-attachment` (server moves it to `things/<thingId>/<attachmentId>/<safeName>`), then a 1 h signed URL. | both | web-unit, mob-widget | P1 | tests/unit/upload-thing-attachments.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart; catalogue 02 FILE-001 |
| UPL-THING-002 | Size: the server allows 1 byte to 20 MiB (`20260824122123:24,145`). Mobile refuses over 20 MiB before upload. Web refuses only over 50 MB (`attachments.ts:151`, `file-utils.ts:98`), so a 30 MB file uploads fully to staging and then fails with "attachment too large" (and the staging object is left behind). Intended: web refuses over 20 MiB before upload. | both | web-unit, mob-widget, backend-sql | P1 | tests/unit/upload-thing-attachments.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart; tests/unit/backend/upload-thing-attachments-sql.test.mjs; catalogue 02 FILE-002, TOSS-017 |
| UPL-THING-003 | Given exactly 20 MiB, then `reserve_thing_attachment` accepts it; 20 MiB + 1 is refused with "attachment too large". | backend | backend-sql | P1 | tests/unit/backend/upload-thing-attachments-sql.test.mjs |
| UPL-THING-004 | Empty (0-byte) file: refused before upload ("That file is empty." mobile Thing detail). Web uploads it and the server refuses it ("attachment missing", a misleading message). | both | web-unit, backend-sql | P2 | tests/unit/upload-thing-attachments.test.mjs; tests/unit/backend/upload-thing-attachments-sql.test.mjs |
| UPL-THING-005 | **Decision needed** (types). Any type is accepted; the stored MIME comes from storage metadata. | both | — | P3 | decision needed |
| UPL-THING-006 | Names with unicode, `../`, `/`, 300 characters: the staging key segment is `[\w.-]`, at most 80 characters; `reserve` refuses any key containing `..` or outside `staging/<uid>/<clientId>/`; the final `things/…` key is ASCII too. Today `reserve` builds the final name with Postgres `\w`, which keeps Hindi and accented letters (`20260824122123:172`), so the Storage move may fail for such names. | both | web-unit, mob-widget, backend-sql | P1 | tests/unit/upload-thing-attachments.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart; tests/unit/backend/upload-thing-attachments-sql.test.mjs |
| UPL-THING-007 | Multiple files: up to 5 per Thing (server "attachment limit" on the 6th); one Toss creating several Things puts each file only on its own Thing (catalogue 02 TOSS-031). | both | backend-sql | P2 | tests/unit/backend/upload-thing-attachments-sql.test.mjs; catalogue 05 RPC-016 |
| UPL-THING-008 | Given `reserve` or completion fails, then the reservation is abandoned **and** the staging object is deleted. Today web never calls `abandon_pending_attachment`, mobile calls it only when completion fails (not when reserve fails), and no code deletes staging objects (no sweep uses `list_stale_pending_attachments`). | both | web-unit, mob-widget | P2 | tests/unit/upload-thing-attachments.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-THING-009 | Given a hung step, then after 120 s the upload ends with "Upload timed out. Check your connection and try attaching the file again." without starting later steps. | web | web-unit | P2 | tests/unit/thing-upload-timeout.test.mjs; catalogue 02 FILE-006 |
| UPL-THING-010 | Mobile offline: Thing detail says "You are offline. Add the file when you are back online." and does not pick; Toss offline creates the Thing and says files must be added later. | mobile | mob-widget | P2 | catalogue 02 (thing_thread_screen offline) GAP; manual M-UPL-08 |
| UPL-THING-011 | Delete: **decision needed**. No client or RPC deletes a Thing attachment; deleting a Thing cascades the rows (`ON DELETE CASCADE`) but leaves every object in `things/<id>/` forever. | both | — | P2 | decision needed |
| UPL-THING-012 | Signed URLs: only `ready` rows are signed (1 h, at most 100 per call); a failed client signing is recovered by `/api/things/sign-attachments`; an expired URL is re-signed once. | both | web-unit | P1 | tests/unit/thing-attachment-batch-signing.test.mjs; tests/unit/pdf-viewer-private-file-policy.test.mjs; catalogue 02 FILE-005, FILE-007 |
| UPL-THING-013 | Storage policies: a user writes, updates and deletes only `staging/<own uid>/…`; reads `things/<T>/…` only with `can_view_thing(T)`; a removed List member loses read; anonymous has nothing; no client can write under `things/`. | backend | backend-sql | P1 | tests/unit/backend/upload-thing-attachments-sql.test.mjs; catalogue 05 RLS-146 |
| UPL-THING-014 | `complete-attachment` refuses another uploader (403), a key mismatch (400), and is idempotent for a ready row. | backend | web-unit | P1 | catalogue 02 FILE-003, 05 API-095 |
| UPL-THING-015 | Given the Magic Box or Thing detail "Add file" on a real phone, then the file picker opens, a 15 MB PDF uploads over a slow network and the chip turns ready. | mobile | manual-device | P2 | manual M-UPL-07 |
| UPL-THING-016 | Duplicate names: each upload gets its own clientId and attachment id, so two files with the same name are both kept. | both | web-unit | P3 | tests/unit/upload-thing-attachments.test.mjs |

## UPL-NOTE · `bucket-note-files` (Bucket note attachments)

| ID | Case | Platform | Layer | Priority | Existing coverage |
| --- | --- | --- | --- | --- | --- |
| UPL-NOTE-001 | Given a file, then it uploads to `bucket-note-files/<ownerId>/<noteId>/<id>-<safeName>` (`upsert: false`), a `bucket_note_attachments` row records it and the tile shows a 15-minute signed URL. | both | web-unit, mob-widget | P1 | tests/unit/upload-bucket-note-files.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart; catalogue 03 NOTE-009 |
| UPL-NOTE-002 | Size: exactly 200 MiB accepted; 200 MiB + 1 byte refused with "<name> exceeds the 200 MB limit." and no request. | both | web-unit, mob-widget | P1 | tests/unit/upload-bucket-note-files.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-NOTE-003 | Files over 6 MiB use the resumable (tus) endpoint with `bucketName`, `objectName`, `contentType` metadata and `x-upsert: false`, 6 MiB chunks, and report progress 0–100; smaller files use a single upload. | web | web-unit | P2 | tests/unit/upload-bucket-note-files.test.mjs |
| UPL-NOTE-004 | **Decision needed** (types). Any type; no server list. Empty file: refused (today accepted; the row CHECK allows `byte_size >= 0`). | both | web-unit, mob-widget | P3 | tests/unit/upload-bucket-note-files.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-NOTE-005 | Names: key segment `[\w.-]`, at most 100 characters; original name kept on the row. | both | web-unit, mob-widget | P2 | tests/unit/upload-bucket-note-files.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-NOTE-006 | Multiple files at once (choose, paste or drop) upload one after another; one failure toasts and the rest continue; "Note uploads aren’t ready" stops the batch. | web | web-unit | P2 | tests/unit/upload-bucket-note-files.test.mjs |
| UPL-NOTE-007 | Given an uploading tile, when the person removes it, then the transfer is aborted (tus `abort`) and nothing remains. Today the tile is hidden but the upload continues and its row and object are still created. | web | web-unit | P2 | tests/unit/upload-bucket-note-files.test.mjs |
| UPL-NOTE-008 | Given the upload succeeds but the row insert fails, then the object is deleted and the tile shows the error. Today the object is orphaned (web and mobile). | both | web-unit, mob-widget | P2 | tests/unit/upload-bucket-note-files.test.mjs; katalist_mobile/test/features/uploads/uploads_repository_test.dart |
| UPL-NOTE-009 | Given a ready file, when it is removed, then the row is soft-deleted, the object removed and the summaries refreshed. Mobile has no remove control (**decision needed**). | web | web-unit | P2 | tests/unit/upload-bucket-note-files.test.mjs |
| UPL-NOTE-010 | Given the bucket is missing, then "Note uploads aren’t ready yet. The private Notes storage bucket needs to be set up." shows and no tile is added. | web | web-unit | P3 | tests/unit/upload-bucket-note-files.test.mjs |
| UPL-NOTE-011 | Given a resumable upload interrupted by a network drop, then reopening the same file resumes from the previous upload (`findPreviousUploads`). | web | manual-device | P3 | manual M-UPL-10 |
| UPL-NOTE-012 | Storage policies: only the folder owner reads, inserts and deletes `<uid>/…`; another user and anonymous are refused (role probes, including the missing owner UPDATE policy, are the collaboration agent's); `<uid>/../<other>/` is refused. | backend | backend-sql | P1 | tests/unit/backend/collab-storage.test.mjs (catalogue 03 STOR-007, NOTE-013); `../` case: tests/unit/backend/upload-bucket-note-files-sql.test.mjs; 05 RLS-147 |
| UPL-NOTE-013 | Rows: an attachment row whose `storage_path` is not under the owner's folder, or that targets someone else's note, is refused. | backend | backend-sql | P2 | tests/unit/backend/upload-bucket-note-files-sql.test.mjs |
| UPL-NOTE-014 | Signed URLs last 15 minutes (cover 1 h); an expired tile URL is re-signed on refresh. | both | web-unit | P3 | tests/unit/upload-bucket-note-files.test.mjs |
| UPL-NOTE-015 | Mobile: "Attach" in the note editor picks any file (gallery images downscaled to 1024 px), uploads and adds a tile; offline shows "No connection…". | mobile | mob-widget, manual-device | P2 | katalist_mobile/test/features/uploads/uploads_repository_test.dart; manual M-UPL-09 |

## UPL-DCOV · `design-covers` (design library cover images, web only)

| ID | Case | Platform | Layer | Priority | Existing coverage |
| --- | --- | --- | --- | --- | --- |
| UPL-DCOV-001 | Given a PNG, JPEG or WebP whose real signature matches its type, then it uploads to `<list>/<design>/<uuid>.<ext>`, `set_design_cover` points the design at it and the replaced object is deleted. | web | web-unit | P1 | tests/unit/design-covers.test.mjs ("success uploads, associates, then deletes the replaced object") |
| UPL-DCOV-002 | Size: empty and over 5 MB refused before upload; the bucket limit is 5 MiB. | web | web-unit, backend-sql | P1 | tests/unit/design-covers.test.mjs; tests/unit/design-covers-sql.test.mjs; catalogue 05 DES-021 |
| UPL-DCOV-003 | Types: GIF, SVG, HEIC and renamed non-images are refused (signature sniff); the bucket allows only PNG, JPEG, WebP. | web | web-unit, backend-sql | P1 | tests/unit/design-covers.test.mjs; tests/unit/design-covers-sql.test.mjs |
| UPL-DCOV-004 | Hostile or malformed names are not parsed into List or design ids. | backend | backend-sql | P1 | tests/unit/design-covers-sql.test.mjs ("cover paths must be {list}/{design}/{file.ext}…") |
| UPL-DCOV-005 | Association failure deletes the just-uploaded object; a failed delete of the replaced object is reported as an orphan, not a failure. | web | web-unit | P2 | tests/unit/design-covers.test.mjs |
| UPL-DCOV-006 | Remove returns the previous key, deletes it and reports an orphan if that fails. | web | web-unit | P2 | tests/unit/design-covers.test.mjs |
| UPL-DCOV-007 | Policies: only managers of an active design in their own List upload or delete; viewers read; others see nothing; archived designs refuse uploads. | backend | backend-sql | P1 | tests/unit/design-covers-sql.test.mjs; catalogue 05 RLS-148 |
| UPL-DCOV-008 | Signed URLs: batches of at most 100, 1 h. | web | web-unit | P3 | tests/unit/design-covers.test.mjs |
| UPL-DCOV-009 | Duplicate names, multiple files, cancel, progress, offline: a fresh uuid per upload; one file; no cancel; mobile has no designs. | web | — | P3 | covered by key rule above |

## UPL-QA · `qa-evidence` (manual QA run evidence, web only)

| ID | Case | Platform | Layer | Priority | Existing coverage |
| --- | --- | --- | --- | --- | --- |
| UPL-QA-001 | Given a valid file, then `/api/qa/evidence/begin` authorises it in the database, returns a one-object signed upload token, the client uploads with `uploadToSignedUrl`, then `/finalize` verifies size and marks it ready. | web | web-unit | P1 | tests/unit/qa-evidence-handlers.test.mjs |
| UPL-QA-002 | Types and size: PNG, JPEG, WebP, GIF, MP4, WebM, PDF, text and CSV only; 1 byte to 25 MiB ("That file is empty.", "Evidence files can be at most 25 MB."); the database refuses others with 22023; the bucket limit is 25 MiB. | web | web-unit, backend-sql | P1 | tests/unit/qa-domain.test.mjs; tests/unit/qa-schema-sql.test.mjs; catalogue 05 QA-007 |
| UPL-QA-003 | Size mismatch at finalize aborts and deletes the object (422); nothing uploaded aborts. | web | web-unit | P1 | tests/unit/qa-evidence-handlers.test.mjs; catalogue 05 QA-024 |
| UPL-QA-004 | Cancel or failure mid-upload calls `/abort`, which deletes the pending row and partial object. | web | web-unit | P2 | tests/unit/qa-evidence-handlers.test.mjs ("begin aborts the pending row…"); client abort path GAP |
| UPL-QA-005 | Stale pending evidence is swept by `/api/qa/evidence/cleanup` (cron secret required). | web | web-unit | P2 | tests/unit/qa-evidence-handlers.test.mjs |
| UPL-QA-006 | Signed read URLs: only readable `ready` rows, at most 50 ids, 300 s. | web | web-unit | P1 | tests/unit/qa-evidence-handlers.test.mjs; catalogue 05 QA-025 |
| UPL-QA-007 | No client role can touch `qa-evidence` objects directly (no storage policy). | backend | backend-sql | P1 | tests/unit/qa-schema-sql.test.mjs; catalogue 05 RLS-149 |
| UPL-QA-008 | Names, duplicates: the storage key is generated by the database, never from the file name. | web | backend-sql | P2 | tests/unit/qa-schema-sql.test.mjs |

---

## Counts

| Bucket | Cases |
| --- | --- |
| UPL-ALL (cross-bucket) | 11 |
| UPL-AVA `avatars` | 17 |
| UPL-PCOV `profile-covers` | 10 |
| UPL-CHAT `list-chat` | 22 |
| UPL-LCOV `list-covers` | 15 |
| UPL-HUB `hub-files` | 14 |
| UPL-THING `thing-attachments` | 16 |
| UPL-NOTE `bucket-note-files` | 15 |
| UPL-DCOV `design-covers` | 9 |
| UPL-QA `qa-evidence` | 8 |
| **Total** | **137** |

## Decisions needed

| Topic | Rows | What the code does today |
| --- | --- | --- |
| Server size limits per bucket | UPL-ALL-003, UPL-AVA-003 | `avatars`, `list-chat`, `hub-files`, `bucket-note-files` have no `file_size_limit`; only the project-wide limit applies. Avatars have no client limit on web. |
| Server type limits for image buckets | UPL-ALL-004 | `avatars` (public) accepts any type through the API. |
| Allowed types in chat, Hub, Thing and note files | UPL-CHAT-003, UPL-HUB-003, UPL-THING-005, UPL-NOTE-004 | Everything is accepted. |
| Cancel a long upload | UPL-CHAT-009 | No cancel anywhere except QA evidence (abort signal). |
| Remove a profile photo | UPL-AVA-016 | No control. |
| Delete a Thing attachment, and object clean-up when a Thing is deleted | UPL-THING-011 | No delete path; objects stay forever. |
| Clean-up of call documents and whiteboard images | UPL-CHAT-020 | Never deleted. |
| Mobile delete of note files | UPL-NOTE-009 | Not offered. |
| Downscale List covers | UPL-LCOV-013 | No downscaling; large photos are refused. |
