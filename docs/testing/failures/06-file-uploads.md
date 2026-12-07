# 06 · File uploads — failing tests

Run on 7 Dec 2026, branch `test/full-coverage-20261207`. Each test asserts the intended behaviour in
`../catalogue/06-file-uploads.md`; each row below is a product gap, not a test bug (test bugs found
while writing were fixed in the test). Line numbers are from the current working trees.

Commands:

- web-unit and backend-sql: `node --experimental-strip-types --experimental-test-module-mocks --experimental-loader ./scripts/alias-loader.mjs --test tests/unit/upload-*.test.mjs tests/unit/backend/upload-*.test.mjs`
- mob-widget: `flutter test test/features/uploads/uploads_repository_test.dart` (in `katalist_mobile`)
- web-e2e: `VITE_KATALIST_DEMO_MODE=true KATALIST_E2E_PORT=4186 KATALIST_E2E_SERVER_TIMEOUT_MS=300000 VITE_SUPABASE_URL=http://127.0.0.1:9 VITE_SUPABASE_PUBLISHABLE_KEY=e2e-fixture-key npx playwright test tests/e2e/preview/uploads.spec.ts --project=preview-desktop`

Abbreviations: `W/` = `tests/unit/`, `B/` = `tests/unit/backend/`, `M/` = `katalist_mobile/test/features/uploads/uploads_repository_test.dart`.

## Backend (bucket definitions and SQL)

| ID | Test file : test name | What fails | Likely cause file:line |
| --- | --- | --- | --- |
| UPL-ALL-001 | B/upload-bucket-inventory.test.mjs : every bucket the apps upload to is created by a migration | `list-covers` and `thing-attachments` are not in `storage.buckets` after a full replay. | No creating migration; `supabase/migrations/20260824122123_magic_box_attachment_saga.sql:12` says "provision by hand"; `20260916130000_list_cover_and_description.sql:48` creates policies only. |
| UPL-ALL-003 | B/upload-bucket-inventory.test.mjs : every user-writable bucket has a server size limit no looser than the client cap | `avatars`, `list-chat`, `hub-files`, `bucket-note-files` have `file_size_limit` NULL; two buckets missing. A direct API call can store any size up to the project limit. | `20261005090000_avatar_storage_policies.sql:3`; `20261006140000_restore_list_chat_hub_files_storage.sql:5,9`; `20260930140000_bucket_notes_workspace.sql:70` (bucket rows without limits). Decision needed on exact values. |
| UPL-ALL-004 | B/upload-bucket-inventory.test.mjs : image buckets accept only raster image types | `avatars` (public) has no `allowed_mime_types`, so HTML or SVG can be published under the avatars URL; `list-covers` missing. | `20261005090000_avatar_storage_policies.sql:3-5`. |
| UPL-LCOV-003 | B/upload-bucket-inventory.test.mjs : list-covers exists with an image-only type list | Bucket missing, so no type list. | As UPL-ALL-001. |
| UPL-THING-002 | B/upload-bucket-inventory.test.mjs : thing-attachments exists with the 20 MiB limit | Bucket missing. | As UPL-ALL-001. |
| UPL-AVA-014, UPL-PCOV-008 | B/upload-profile-storage.test.mjs : a key that climbs out of the owner's folder … is refused (2 tests) | `<own uid>/../<other uid>/x` passes the INSERT policy. Impact depends on the Storage API's key validation (manual M-UPL-14). Low severity, defence in depth. | Policies check only `(storage.foldername(name))[1]`: `20261005090000_avatar_storage_policies.sql:17-20`; `20261206120000_profile_cover_upload.sql:31`. |
| UPL-NOTE-012 | B/upload-bucket-note-files-sql.test.mjs : a key that climbs out of the owner's folder … is refused | Same as above for `bucket-note-files`. | `20260930140000_bucket_notes_workspace.sql:74-75`. |
| UPL-NOTE-013 | B/upload-bucket-note-files-sql.test.mjs : a row whose path is in the owner's folder but under a different note id is refused | The row CHECK compares only the owner prefix. Low severity. | `20260930140000_bucket_notes_workspace.sql:31`. |
| UPL-NOTE-004 | B/upload-bucket-note-files-sql.test.mjs : an attachment row for an empty (0-byte) file is refused | `byte_size >= 0` admits empty files. | `20260930140000_bucket_notes_workspace.sql:27`. |
| UPL-CHAT-018 | B/upload-list-keys-sql.test.mjs : a message in List A cannot carry an attachment key from List B | Insert succeeds; List A members are then handed a signed URL for List B's file. **High** (cross-List disclosure; worse with today's open `list-chat` read policy, B-03 in 05). | No validation of `list_messages.attachment->>'key'`: INSERT policy is only `author_profile_id = auth.uid() AND can_view_list(list_id)` (`20260825102422_list_collaboration_desktop.sql:334`, policy "list messages written by List viewers"); no trigger checks the key. |
| UPL-CHAT-018 | B/upload-list-keys-sql.test.mjs : a message cannot carry another author's attachment key in the same List | Insert succeeds. | Same as above. |
| UPL-CHAT-019 | B/upload-list-keys-sql.test.mjs : an attachment key that climbs out with ../ is refused | Insert succeeds. | Same as above. |
| UPL-CHAT-019 | B/upload-list-keys-sql.test.mjs : a list-chat object key with ../ out of the uploader's List folder is refused by storage | INSERT allowed (policy checks only `owner = auth.uid()`). Overlaps the collaboration agent's STOR-005. | `20261006140000_restore_list_chat_hub_files_storage.sql:20-22`. |
| UPL-HUB-009 | B/upload-list-keys-sql.test.mjs : a Files row in List A cannot point at an object in List B or climb out with ../ | Insert succeeds; List A members can then sign List B's file. **High**. | `hub_files` INSERT policy has no `storage_path` check: `20260918210000_team_hub.sql:205-213`. |
| UPL-LCOV-009 | B/upload-list-keys-sql.test.mjs : set_list_cover refuses a path where no cover object was uploaded | Accepted; the List points at nothing. (Cross-List and `../` paths are correctly refused by the `lists_cover_private_path` CHECK, `20260825102422_list_collaboration_desktop.sql:14`.) | `20260916140000_set_list_cover.sql:20-24` (no `storage.objects` check, unlike `set_design_cover`). |
| UPL-THING-006 | B/upload-thing-attachments-sql.test.mjs : the final key uses a safe file name | The final key keeps Devanagari letters (`रिपोर_ट_final_…`) and drops the extension at 80 characters; the client staging key is ASCII. The Storage `move` to a non-ASCII key may fail ("Invalid key"), so files with Hindi or accented names may never finish. **Verify on UAT (M-UPL-11).** | Postgres `\w` is Unicode-aware: `20260824122123_magic_box_attachment_saga.sql:172`. |

## Web (unit)

| ID | Test file : test name | What fails | Likely cause file:line |
| --- | --- | --- | --- |
| UPL-AVA-004 | W/upload-avatar-profile-cover.test.mjs : a file that is not JPEG, PNG or WebP is refused before upload | PDF, SVG and GIF are uploaded as `avatar.jpg` with their own content type. | No type check in `src/features/me/use-profile.ts:96-103` (only the `accept` attribute, `src/routes/me.tsx:557`). |
| UPL-AVA-005 | W/upload-avatar-profile-cover.test.mjs : a file named and typed as PNG whose bytes are a PDF is refused | Uploaded. | No signature check (design covers have one: `src/features/designs/covers.ts:19`). |
| UPL-AVA-006 | W/upload-avatar-profile-cover.test.mjs : an empty (0-byte) photo is refused before upload | Uploaded. | `src/features/me/use-profile.ts:96-103`. |
| UPL-AVA-008 | W/upload-avatar-profile-cover.test.mjs : replacing a PNG avatar with a JPEG leaves only the new photo in storage | `avatar.png` stays, public. | Extension-specific key, no clean-up: `src/features/me/use-profile.ts:101-103`. |
| UPL-PCOV-004 | W/upload-avatar-profile-cover.test.mjs : an empty (0-byte) cover is refused | `coverFileProblem` returns null for size 0. | `src/features/me/use-profile-cover.ts:24-27`. |
| UPL-PCOV-005 | W/upload-avatar-profile-cover.test.mjs : replacing a PNG cover with a JPEG leaves only the new cover in storage | `cover.png` stays, public. | `src/features/me/use-profile-cover.ts:72-74`. |
| UPL-PCOV-006 | W/upload-avatar-profile-cover.test.mjs : Remove photo clears cover_url and deletes the stored photo | Object stays publicly readable at its old URL (privacy). | `src/features/me/use-profile-cover.ts:97` (URL cleared only). |
| UPL-CHAT-002 / UPL-CHAT-021 | W/upload-list-chat.test.mjs : 50 MiB + 1 byte is refused by the upload function itself | `uploadAttachment` has no size limit; only `ListChatPanel` checks, so the call whiteboard paste path uploads any size. | `src/features/lists/use-list-messages.ts:240-249`; caller without a check `src/features/calls/ListCallPanel.tsx:334-336`. |
| UPL-CHAT-002 | W/upload-list-chat.test.mjs : a multi-gigabyte file never reaches storage from the upload function | Same; combined with no bucket limit (UPL-ALL-003). | Same. |
| UPL-CHAT-004 | W/upload-list-chat.test.mjs : an empty (0-byte) file is refused before upload | Uploaded. | `src/features/lists/use-list-messages.ts:240-249`. |
| UPL-CHAT-014 | W/upload-list-chat.test.mjs : a Demo Persona's attachment never reaches live storage | Storage is called in demo mode. | `uploadAttachment` does not check `preview`: `src/features/lists/use-list-messages.ts:240-249` (other mutations in the same hook do). |
| UPL-HUB-004 | W/upload-hub-files.test.mjs : an empty (0-byte) file is refused before upload | Uploaded. | `src/features/hub/use-hub-files.ts:143-150`. |
| UPL-HUB-007 | W/upload-hub-files.test.mjs : when the row insert fails after the upload, the uploaded object is deleted | Object orphaned in `hub-files`. | `src/features/hub/use-hub-files.ts:152-162` (no remove on insert error). |
| UPL-HUB-008 | W/upload-hub-files.test.mjs : when storage refuses the object removal (not the uploader), the leftover is reported | Remove is fire-and-forget; a refused removal is silent. | `src/features/hub/use-hub-files.ts:208-210`; storage DELETE only for the uploader, `20261006140000_restore_list_chat_hub_files_storage.sql:52-55`. |
| UPL-NOTE-004 | W/upload-bucket-note-files.test.mjs : an empty (0-byte) file is refused before upload | Uploaded. | `src/features/buckets/use-bucket-note-files.ts:88-90`. |
| UPL-NOTE-007 | W/upload-bucket-note-files.test.mjs : removing a tile while it is still uploading aborts the transfer | Tile hidden, but the tus upload continues and writes its object and row. | `remove` only filters state for `uploading` tiles and keeps no handle to `tus.Upload`: `src/features/buckets/use-bucket-note-files.ts:38-61,131-134`. |
| UPL-NOTE-008 | W/upload-bucket-note-files.test.mjs : when the row insert fails after the upload, the object is deleted | Object orphaned. | `src/features/buckets/use-bucket-note-files.ts:112-116,119-125`. |
| UPL-THING-002 | W/upload-thing-attachments.test.mjs : 20 MiB + 1 byte is refused before any upload | Web cap is 50 MB; a 20–50 MB file is fully uploaded, then `reserve` fails "attachment too large". | `src/lib/file-utils.ts:98`; `src/features/things/attachments.ts:151`; server limit `20260824122123_magic_box_attachment_saga.sql:145`. |
| UPL-THING-004 | W/upload-thing-attachments.test.mjs : an empty (0-byte) file is refused before upload | Uploaded; the server then says "attachment missing". | `src/features/things/attachments.ts:151-163`. |
| UPL-THING-008 | W/upload-thing-attachments.test.mjs : when reserve fails, the staging object is deleted | Staging object left; no sweep exists. | `src/features/things/attachments.ts:172`. |
| UPL-THING-008 | W/upload-thing-attachments.test.mjs : when completion fails, the reservation is abandoned and the staging object deleted | Web never calls `abandon_pending_attachment`; staging left. | `src/features/things/attachments.ts:188-191`. |

## Mobile (widget)

| ID | Test file : test name | What fails | Likely cause file:line |
| --- | --- | --- | --- |
| UPL-AVA-006 | M : UPL-AVA-006: an empty (0-byte) photo is refused before upload | Uploaded. | `lib/features/you/data/you_repository.dart:288-292`. |
| UPL-AVA-008 | M : UPL-AVA-008: replacing a PNG avatar with a JPEG leaves only the new photo | `avatar.png` orphaned. | `lib/features/you/data/you_repository.dart:289-292` (same in `lib/features/start/data/onboarding_services.dart:91-92`). |
| UPL-PCOV-003 | M : UPL-PCOV-003: a HEIC or GIF photo is not uploaded labelled as image/jpeg | HEIC/GIF bytes stored as `cover.jpg`, `image/jpeg`. | `lib/features/you/data/you_repository.dart:314-315`. |
| UPL-PCOV-004 | M : UPL-PCOV-004: an empty (0-byte) cover is refused before upload | Uploaded. | `lib/features/you/data/you_repository.dart:313-317`. |
| UPL-PCOV-005 | M : UPL-PCOV-005: replacing a PNG cover with a JPEG leaves only the new cover | `cover.png` orphaned. | `lib/features/you/data/you_repository.dart:316-317`. |
| UPL-PCOV-006 | M : UPL-PCOV-006: going back to a preset theme clears cover_url and deletes the stored photo | Object stays public. | `lib/features/you/data/you_repository.dart:324-328`. |
| UPL-CHAT-004 | M : UPL-CHAT-004: an empty (0-byte) file is refused before upload | Uploaded. | `lib/features/lists/data/lists_feature_repository.dart:383`. |
| UPL-LCOV-004 | M : UPL-LCOV-004: a misleading or missing extension does not decide the stored extension | Key ends in `.php` for a PNG. | `lib/features/lists/data/lists_feature_repository.dart:247` (extension from the picked name); web the same at `src/routes/lists.index.tsx:413`. |
| UPL-LCOV-005 | M : UPL-LCOV-005: an empty (0-byte) cover is refused before upload | Uploaded. | `lib/features/lists/data/lists_feature_repository.dart:246-250`. |
| UPL-LCOV-006 | M : UPL-LCOV-006: when set_list_cover fails after the upload, the uploaded cover is deleted | Cover object orphaned. | `lib/features/lists/data/lists_feature_repository.dart:248-249`; web same at `src/routes/lists.index.tsx:414-418`. |
| UPL-LCOV-007 | M : UPL-LCOV-007: replacing a List cover deletes the previous cover object | Every replacement orphans the old cover. | `lib/features/lists/data/lists_feature_repository.dart:246-250`; `set_list_cover` returns the List, not the old key (`20260916140000_set_list_cover.sql:6-31`). |
| UPL-HUB-004 | M : UPL-HUB-004: an empty (0-byte) file is refused before upload | Uploaded. | `lib/features/team/data/team_hub_repository.dart:360`. |
| UPL-HUB-007 | M : UPL-HUB-007: when the hub_files insert fails after the upload, the object is deleted | Object orphaned. | `lib/features/team/data/team_hub_repository.dart:363-373`. |
| UPL-NOTE-004 | M : UPL-NOTE-004: an empty (0-byte) file is refused before upload | Uploaded. | `lib/features/buckets/data/bucket_work_repository.dart:332`. |
| UPL-NOTE-008 | M : UPL-NOTE-008: when the row insert fails after the upload, the object is deleted | Object orphaned. | `lib/features/buckets/data/bucket_work_repository.dart:336-345`. |
| UPL-THING-008 | M : UPL-THING-008: when completion fails, the reservation is abandoned and the staging object deleted | `abandon_pending_attachment` is called (passes), but the staging object stays. | `lib/features/thing/data/thing_detail_repository.dart:472-482` (abandon does not touch storage; `20260824122123` header says the RPCs never mutate storage). |
| UPL-THING-008 | M : UPL-THING-008: when reserve fails, the staging object is deleted | Staging object stays; abandon is not called either. | `lib/features/thing/data/thing_detail_repository.dart:459-466` (outside the `try`); `lib/features/toss/data/toss_backend.dart:254-290` the same pattern. |

## Web (e2e, `preview-desktop`, demo mode; 5 passed, 2 failed)

| ID | Test file : test name | What fails | Likely cause file:line |
| --- | --- | --- | --- |
| UPL-LCOV-003 | tests/e2e/preview/uploads.spec.ts : UPL-LCOV-003: an SVG List cover is refused (only raster images are allowed) | An `image/svg+xml` file is staged as a cover ("Remove cover image" appears). | `src/routes/lists.index.tsx:397` (`file.type.startsWith("image/")`); input `accept="image/*"` at `:775`. |
| UPL-CHAT-014, UPL-ALL-010 | tests/e2e/preview/uploads.spec.ts : UPL-CHAT-014 / UPL-ALL-010: attaching a small file to a demo chat never calls live Storage | The Demo Persona's attachment is POSTed to `/supabase/storage/v1/object/list-chat/a-onboarding/demo-priya/<uuid>-agenda.pdf` (intercepted and aborted by the test). With a real `.env.local`, demo mode sends uploads toward the configured project. | `src/features/lists/use-list-messages.ts:240-249` (no `preview` check in `uploadAttachment`). |
