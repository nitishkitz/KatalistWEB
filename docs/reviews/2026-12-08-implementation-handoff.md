# Implementation handoff, 8 Dec 2026

Branch `fix/security-and-coey-20261208` in both repositories. Written as the work proceeds. One line per plan item.

## Notes that apply to everything

- The plan lists six test-conflict decisions (T-1 to T-6). The brief mentioned T-1 to T-7; the plan contains no T-7, so none was applied.

## B0: decision records

- B0.1 done: rows D19–D25 appended to `docs/coey/decision-register.md`.
- B0.2 done: `docs/testing/DECISIONS-2026-12-08.md` created with T-1 to T-6.
- B0.3 done with deviation: the register rows for V2.x and C0a–C16 were combined rows. They were split so that only V2.3, C7, C10 and C12/C13/C15/C16 changed status; the other IDs keep “Done”. The existing notes in the changed rows were kept after the new status.
- B0.4 done: §6 of the Coey spec review now carries the final test counts. That file was untracked before this work; it is committed with B0.

## B1: storage and file access

Migration: `supabase/migrations/20261208100000_storage_access.sql`.

- B1.1(a) done: bucket limits written exactly as in the plan. `design-covers` is `public = false` in `20261009110000`, so it stays `false` (no change to record). `avatars` and `profile-covers` are `true`.
- B1.1(b) done with deviation: the path helpers refuse a path segment equal to `.` or `..` (regex `(^|/)\.{1,2}(/|$)`) instead of any path containing two dots (`position('..' in name)`). Reason: the web and mobile clients build file names with `replace(/[^\w.-]+/g, "_")`, which keeps `..` inside a name, so a file called `report..pdf` would stop uploading under the plan's rule. Traversal (`x/../y`) is still refused; the same rule is used in `note_file_path_ok`, `check_list_message_attachment` and `check_hub_file_path`. Check first: `get_or_create_dm` and `create_group` (20260930110000) give DM and group members the role `collaborator`, so `can_write_list` needed no extension.
- B1.1(c) done as written.
- B1.1(d) done. Check first (UPL-NOTE-013 and CONTRACT-013): CONTRACT-013 uses a note id that does not exist yet (`<member>/<random uuid>/file.png`), which the `NOT EXISTS` rule allows. UPL-NOTE-013 is about `bucket_note_attachments` rows, not storage objects, so no `bucket_id` condition was needed on the storage policy. Added a `note_file_path_ok` rule `split_part(_name, '/', 3) <> ''` (no empty file segment).
- B1.1(e) done with deviation: besides the positive-size CHECK, added `bucket_note_attachments_note_path` (NOT VALID): `storage_path` must be `<owner>/<note>/<file>`. Reason: UPL-NOTE-013 “a row whose path is in the owner's folder but under a different note id is refused” fails otherwise. Web, mobile and `things-buckets.test.mjs:394` all already use that path shape.
- B1.1(f) done. Check first: both clients write chat attachments only through the `list-chat/<list>/<author>/<uuid>-<name>` key (web `uploadAttachment`, which the call panel reuses for pasted whiteboard images and presented documents; mobile `lists_feature_repository.dart`). Attachments without a `key` stay allowed.
- B1.1(g) done with deviation: `GRANT UPDATE (body, reply_to_message_id)` instead of `(body)`. Reason: `tests/unit/backend/catalogue05-direct.test.mjs:58` (“an update is checked too”) expects an authenticated UPDATE of `reply_to_message_id` to reach `trg_list_messages_reply_same_list` and fail with 23514; with only `(body)` it would fail with 42501. The trigger still keeps a reply inside its own List. Check first (client updates of `list_messages`): none found in web `src`, `server`, or mobile `lib` other than inserts and the `pin_list_message` RPC. The reaction INSERT policy was renamed to “reactions added by list writers” (old name dropped).
- B1.1(h) done. `set_list_cover` copied from `20260916140000` (the newest definition). `create_list` copied from `20260916130000` (the newest 4-argument definition). In practice `lists_cover_private_path` already refuses any cover path given at creation because the new List id is not known to the caller, so the new existence check only changes the error text.
- B1.1(i) done: the INSERT policy condition on `bucket_notes` is `EXISTS (SELECT 1 FROM public.buckets b WHERE b.id = bucket_id AND b.owner_profile_id = auth.uid())`; the same condition is now in the UPDATE `WITH CHECK`.
- B1.2 done with deviation (web): the system-event insert is not in `use-list-messages.ts`. `sendSystemAsync` goes through `execute` and `submitChatOperation`, which calls `insertOrRecover` in `src/features/lists/chat-operations.ts`; the RPC call (`post_list_system_event` through `callUngeneratedRpc`) is in a new `postSystemEvent` there, so the optimistic overlay and retry logic are unchanged. The RPC returns the new row; its `id` is used in the result.
- B1.2 done (mobile): `announce` in `lib/features/calls/data/calls_backend.dart` calls `db.rpc('post_list_system_event', …)`. The unused `uuid` import was removed.
- B1.3 done: `connect(h, owner, …)` added before the `add_list_member` seeding in `upload-list-keys-sql.test.mjs` (collaborator) and `upload-thing-attachments-sql.test.mjs` (member, viewer and removed person; the plan names only “the collaborator”, but `add_list_member` now needs a connection for every person added). NOTE-013 expectation changed to `a.update === false` in `collab-storage.test.mjs`.
- Analyzers for B1: `npm run typecheck` passes with no errors. `flutter analyze` reports 2 pre-existing infos in test files that were not touched (`test/features/buckets/buckets_catalogue03_test.dart:1`, `test/features/court/court_catalogue_more_test.dart:130`).

## Test files changed

- `tests/unit/backend/upload-list-keys-sql.test.mjs`: connect owner and collaborator before `add_list_member` (T-4).
- `tests/unit/backend/upload-thing-attachments-sql.test.mjs`: connect owner to member, viewer and removed before `add_list_member` (T-4).
- `tests/unit/backend/collab-storage.test.mjs`: NOTE-013 expects `update === false` (T-1).
