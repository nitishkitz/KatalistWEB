# Catalogue 03 — Lists, Buckets, Team and Calls: manual checklist

This checklist covers the parts of the rows in `docs/testing/catalogue/03-lists-buckets-team-calls.md` that automated tests cannot cover. There are two reasons a part lands here:

- **Two live accounts.** The web-e2e preview runs on a Demo Persona with Supabase pointed at an unroutable address. It has no Realtime backend, so a second signed-in account cannot change data and have the first account's screen react. The single-session logic for these rows is automated on the other layers named in each row (web-unit, mob-integration, backend-sql).
- **Real hardware.** Some parts need a real camera, microphone, screen share, background push, iOS background audio, the Android foreground service, or NAT/TURN between two networks.

## Before you start

- **Project.** Use a disposable test project, never production. Do not run reset scripts or `reset-demo` against the UAT project.
- **Two accounts.** Accounts A and B must be connected to each other in Team. Account C is a third account that is not connected to either of them. Use only accounts that you are allowed to change.
- **Web.** Use two desktop browsers, or two browser profiles, so the sessions stay separate: A in one and B in the other.
- **Phones.** For the mobile parts, use a real Android phone with a debug build of `katalist_mobile`. For CALL-048, also use an iPhone.
- **Results.** In the result column, record pass or fail, the build, the browser or device, and the date. If a step fails, note the case ID and what you saw.

## Two accounts on the web (Realtime)

| Case ID | Steps | Expected result | Result |
|---|---|---|---|
| LIST-040 | 1. A owns List L, and B is a Collaborator on L. 2. B opens `/lists/<L>`. 3. A removes B on the Members tab. | Within a few seconds, without a reload, B's open detail switches to "Not found" or "No longer available". B's chat and Things are no longer shown. | |
| LIST-053 | 1. A opens `/lists`. 2. B, the owner of List M, adds A as a Collaborator. | M appears in A's overview under "Collaborating" without a reload. | |
| LIST-054 | 1. A and B both belong to List L. A opens `/lists`. 2. B sorts one of L's Things. | L's Things count and progress update in A's overview without a reload. | |
| MEM-015 | 1. B is a member of List L and has `/lists` open. 2. A removes B. 3. B reloads `/lists` and opens `/lists/<L>`. | 2: L leaves B's overview, and B gets a "removed from list" notification. 3: B sees "Not found". The SQL part (no SELECT on the List, members, messages, meetings or reactions) is automated in backend-sql. | |
| MEM-022 | 1. B is a Collaborator on L and has L's Chat tab open. 2. A changes B to View only. | Without a reload, B's composer, Toss bar and edit controls disappear. | |
| CHAT-035 | 1. A and B both open L's Chat tab. 2. B sends "hello from B". | The message appears for A within a few seconds, without a reload. | |
| CHAT-036 | 1. A and B both open L's Chat tab. 2. B reacts 👍 to a message. 3. B removes the reaction. | 2: A sees the 👍 pill appear. 3: A sees it disappear without a reload. Known issue B-S14: the removal is expected to fail today. | |
| MEET-008 | 1. A and B both open List L. 2. A schedules a meeting that starts in 10 minutes. 3. Wait until the reminder time. | 2: the meeting shows on B's List without a reload. 3: B gets the reminder at the right time. | |
| BUCKET-031 | 1. A adds Thing T to Bucket K and opens `/buckets/<K>`. 2. In a second session (for example a phone signed in as A, or B if T is shared), sort T. | K's progress and its Things table update without a reload. | |
| NOTE-014 | 1. A opens a note in Bucket K on the web. 2. A's phone has K's Notes tab open. 3. A edits the note title on the web and saves. 4. With the note editor open on the phone, edit the note again on the web. | 3: the phone's Notes card updates. 4: the phone's open editor does not merge the remote edit. Link and attachment counts update only after a refresh. | |
| TEAM-008 | 1. A opens `/team`. 2. B signs in and opens the app. 3. B closes the tab. | 2: B's dot turns online for A within a few seconds. 3: it turns offline after B leaves. | |
| TEAM-009 | 1. C, who is not connected to B, opens `/team` while B is online. 2. In C's browser dev tools, track presence on `presence:team` under B's profile id. | 1: C cannot see that B is online. 2: the track is refused, so C cannot appear as B. Known issue B-S15: both are expected to fail today. The policy check is automated in backend-sql. | |
| TEAM-027 | 1. A opens Team → Contacts. 2. B sends A a contact request. 3. B blocks A. | 2: A's Requests view shows the request without a reload. 3: A's Contacts and Blocked views update. Known issue B-W-B1: expected to fail today, because only a refetch shows the change. | |
| DM-019 | 1. A opens `/team` with the A–B DM in the list. 2. B sends a DM to A. | Without a reload, the DM moves to the top of A's list, with an unread badge and the new preview. | |
| CALL-013 | 1. A and B are both in List L. A opens `/` and B opens `/lists/<L>`. 2. B starts a call and rings A. 3. A clicks Answer on the banner. | 2: A sees the ringing banner with the ringtone. 3: A lands on `/lists/<L>?call=1` and joins the call with B. A does not ring B back, and no second "started a call" message is posted. Repeat for a DM, where A lands on `/team/<id>`. | |
| CALL-017 | 1. B rings A from List L. 2. Before A answers, B hangs up. | A's banner disappears within a few seconds. Known issue B-W-A13: expected to fail today, because the banner stays for up to 30 s. | |
| RT-010 | 1. A and B both open L's Members tab and Chat tab. 2. A removes member C from L. 3. B removes a reaction. | Both DELETE events reach the other session: C leaves B's Members tab, and the reaction pill disappears for A. Known issue B-S14: the reaction DELETE is expected to fail today. | |
| RT-013 | 1. A opens `/lists/<L>`, and in a second window `/lists` and a Bucket that references one of L's Things. 2. B creates a Thing in L, moves one, and sorts one. | Within about a second, A's List detail, overview counts and the Bucket all update. | |

## Real devices and networks

| Case ID | Steps | Expected result | Result |
|---|---|---|---|
| CALL-019 | 1. Put A's web tab in the background (or close it with the service worker installed). Put A's phone app in the background, then kill it. 2. B starts a call in a List they share and rings A. 3. Tap the push. | 2: a push "Incoming call" / "<B> started a call in <list>" arrives on the web and on the phone. 3: the web opens the conversation with `?call=1`, and the phone opens the call screen (`ringFromPush`). | |
| CALL-020 | 1. Put one device on a mobile hotspot behind symmetric NAT and the other on office Wi‑Fi, with TURN configured (`VITE_TURN_*` or `VITE_METERED_*`; mobile `KT_TURN_*` or `KT_METERED_*`). 2. Start a video call. 3. Repeat with `VITE_FORCE_TURN=1` and `KT_FORCE_TURN`. | 2: two-way audio and video connect. 3: `chrome://webrtc-internals` shows relay candidates only, and the call still connects. | |
| CALL-032 | 1. On the web, share the screen in a call. 2. On Android, tap Share screen, accept consent, then try again and cancel consent. 3. On iOS, tap Share screen. | 1: the share uses `getDisplayMedia`, and the peer sees the screen. 2: accepting starts the foreground notification "You are sharing your screen." before capture. Cancelling does not say "not available" (known issue B-M85). 3: "Screen sharing is not available on this phone yet." | |
| CALL-048 | 1. On an iPhone, join a call with audio. 2. Press Home to put the app in the background for 30 s. 3. Lock the phone. | The audio continues both ways throughout. Known issue B-M89: expected to fail today, because `Info.plist` has no `UIBackgroundModes` audio or voip. | |
| CALL-049 | 1. On Android, join a call. 2. Pull down the notification shade. 3. Tap the notification. 4. Leave the call. | 2: "Katalist call in progress" / "Tap to return to the call." is shown while the microphone is open. 3: it returns to the call. 4: the notification is removed. | |
| CALL-013 (media) | 1. Answer a real ring on the web and on the phone, with a real camera and microphone, and with the browser and OS permission prompts not yet granted. | The permission prompt appears once with clear wording. After it is granted, local and remote audio and video play. | |
