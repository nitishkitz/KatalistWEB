# 06 · File uploads — manual device checklist

Cases from `../catalogue/06-file-uploads.md` that need a real phone, a real camera or gallery, large
real files or a slow network. Use a test account on **Katalist_uat** only (never production), and use
throw-away files. Record each run as: date, device and OS, app build, result (pass / fail / blocked),
and a note with the exact message shown.

Before you start:

- Phone: an Android phone with the debug build (`com.empover.katalist.dev`) and, where noted, an iPhone.
- Files on the phone: a 1 MB JPEG, a 12 MP camera photo (usually 3–8 MB), a HEIC photo (iPhone),
  a 15 MB PDF, a 19.9 MB PDF and a 20.5 MB PDF, a 49 MB MP4, a 55 MB MP4, a 2 GB video, a 0-byte
  text file, and a file named `रिपोर्ट मार्च 2026 ../final.pdf`.
- Slow network: Android Developer options → Networking → or a hotspot limited to 3G; the "Network
  Link Conditioner" profile "3G" on iPhone.
- A second account that is a collaborator on the test List, and a third that is not a member.

| ID | Catalogue rows | Steps | Expected |
| --- | --- | --- | --- |
| M-UPL-01 | UPL-AVA-017, UPL-AVA-015 | Start flow 09 (or You → Edit profile → Change photo). Pick the 12 MP gallery photo; then repeat in onboarding with the camera. | Picker opens; the photo is downscaled (≤ 1024 px), uploads, "Photo updated." shows and the avatar changes on Team and Court on web within a minute. With airplane mode on: "No connection. Check your network and try again." and the old photo stays. |
| M-UPL-02 | UPL-PCOV-010, UPL-PCOV-002, UPL-PCOV-003 | You → cover → Upload from device. Pick the 12 MP photo, then the HEIC photo (iPhone). | The 12 MP photo is scaled to ≤ 1600 px and accepted (under 2 MB). A photo still over 2 MB says "That photo is over 2 MB. Pick a smaller one." The HEIC photo either converts to JPEG or is refused; it must not appear broken on the web banner. |
| M-UPL-03 | UPL-ALL-011 | List chat → + → Photos and videos → pick the 2 GB video. | The app says "Files must be 50 MB or smaller." without freezing or crashing. Watch memory in Android Studio's profiler; today the whole file is read into memory first, so a crash or long freeze is a **fail**. |
| M-UPL-04 | UPL-CHAT-022, UPL-CHAT-002 | List chat → + → Document (15 MB PDF), Camera (take a photo), Photos and videos (49 MB MP4), Audio (any audio file). Then the 55 MB MP4. Deny camera permission once. | Each uploads with a spinner and shows "<name>" in the composer, then sends. The 55 MB file says "Files must be 50 MB or smaller." Denied camera: "Couldn't open the camera." The camera photo is ≤ 2560 px. |
| M-UPL-05 | UPL-LCOV-013, UPL-LCOV-002 | Lists → Create → cover → pick the 12 MP photo (often over 5 MB). | Today: "Image must be under 5 MB." (no downscaling; decision needed). Record the file size and message. A 1 MB JPEG cover uploads and shows on web. |
| M-UPL-06 | UPL-HUB-014 | Team → a conversation → Files → Upload → the 49 MB MP4 on the slow (3G) network. | A busy state shows for the whole upload; "Uploaded <name>" appears; the file opens on web. Turn on airplane mode half-way through: a clear "No connection…" message, no half file listed. |
| M-UPL-07 | UPL-THING-015, UPL-THING-002 | Magic Box: toss a Thing with the 15 MB PDF; Thing detail → Add file with the 19.9 MB and 20.5 MB PDFs. | 15 MB and 19.9 MB attach ("File added."); 20.5 MB says "<name> is larger than 20 MB." before any upload. On web the same 20.5 MB PDF should be refused before upload too (today it uploads and then fails). |
| M-UPL-08 | UPL-THING-010, UPL-CHAT-011 | Airplane mode on. Thing detail → Add file; List chat → + → Document. | Thing: "You are offline. Add the file when you are back online." and no picker. Chat: banner "You’re offline. Showing what was already loaded." and an attach attempt fails with "No connection…"; nothing is queued silently. |
| M-UPL-09 | UPL-NOTE-015 | Buckets → a Bucket → Notes → a note → Attach: a gallery photo, then the 15 MB PDF on the slow network. | Each adds a tile; tapping opens it. Over 200 MB says "<name> exceeds the 200 MB limit." |
| M-UPL-10 | UPL-NOTE-011, UPL-NOTE-003 | Web (desktop Chrome): a Bucket note → attach a 120 MB file; at about 40 % switch Wi-Fi off for 10 s, then on. | Progress pauses and resumes (tus); the tile reaches ready. Remove a tile while it is still uploading: it must disappear **and** not come back after reload (today the upload continues in the background). |
| M-UPL-11 | UPL-ALL-007 | On phone and web, upload `रिपोर्ट मार्च 2026 ../final.pdf` to chat, Hub Files, a note and a Thing. | Each shows the original name, opens, and nothing appears in another folder. For the Thing: today the final key keeps Hindi letters and the server move may fail ("Invalid key") — record the exact error. |
| M-UPL-12 | UPL-AVA-006, UPL-CHAT-004, UPL-HUB-004 | Upload the 0-byte text file to chat, Hub Files, a note and a Thing. | Each is refused with a message before upload (today only mobile Thing detail refuses it). |
| M-UPL-13 | UPL-CHAT-016, UPL-HUB-011 | Open a chat attachment, leave the app in the background for over 1 hour, return and tap it again. | It opens (the link is re-signed); no "expired" XML page. |
| M-UPL-14 | UPL-ALL-008 | On Katalist_uat with a REST client and the test account's token: upload `avatars/<own uid>/../<other uid>/x.png`. **Do not** use production. | The Storage API refuses the key (record the status and message). If it accepts it, note the stored object name; the policies do not block it. |
