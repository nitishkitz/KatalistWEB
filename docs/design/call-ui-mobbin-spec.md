# Katalist call UI: Mobbin research and redesign spec

Date: 13 October 2026. Status: proposed; application implementation awaits approval.

## Sources visually reviewed

- [ClickUp call](https://mobbin.com/screens/2ae49e76-dc76-4b8a-b12e-7000344f0266): two participant tiles centered within a distinct stage, a call thread beside it, and a compact bottom control group.
- [Descript room](https://mobbin.com/screens/df7a88a6-fcbb-4ca5-8f26-427d42150bff): dedicated video area, separate chat rail, and labeled media controls grouped along the bottom.
- [Dialpad meeting](https://mobbin.com/screens/1a00ff66-dcb5-4201-9a76-ebfee917166f): a dominant stage with a contrasting toolbar; microphone/camera state is legible and reactions are accessed through one control.
- [Microsoft Teams meeting](https://mobbin.com/screens/9c8334c1-4c91-487e-862a-9b6683fbe98e): chat is a distinct side panel; camera, microphone, sharing, participants and Leave have explicit labels.
- [Skype call](https://mobbin.com/screens/584ffd40-4cfc-4016-b1c1-a0f0a516d7d3): participant tiles occupy the main area while chat has its own column and composer; reaction options appear as a contextual picker.

These are observed reference patterns. They do not establish that one visual theme performs better with Katalist users.

## Diagnosis from supplied screenshots and code

Fullscreen leaves the bottom majority of the screen empty. The code requests fullscreen for the same modal container; its root retains a 90vh cap and the body is a content-sized flex row without flex-1/min-h-0. Simply enlarging video width does not create a viewport-aware stage.

The compact call has small video tiles beside a disproportionately prominent chat panel. The toolbar mixes microphone, camera, presenting, annotation, upload, raise-hand, multiple reactions, participants, chat and Leave in one flat sequence. Controls do not visually communicate which are core call actions, toggles or contextual tools. Participant names need a reliable contrast surface and mic-state indication.

## Recommended layout

Use three explicit modes sharing the same call state and components: compact window, fullscreen workspace and minimized call strip.

Compact: a roughly 960–1120px-wide window when space permits, with a bounded viewport-relative height. Its header contains title, participant count, elapsed time, Invite, Expand and Minimize. The flexible stage consumes the remaining height; controls occupy a separate footer. Chat is a toggleable 280–320px rail and may default closed for compact two-person calls. Preserve unread indication when closed.

Fullscreen: root fills 100dvh/100dvw, with no modal radius, width cap or backdrop. Use a layout of header, minmax(0,1fr) body and toolbar. Body contains the flexible stage and optional chat rail. Video tiles are centered inside the available stage, with their aspect ratio preserved. Some letterboxing is expected; avoid both arbitrary face cropping and a large unused page below the call. Chat fills body height with messages scrolling independently and composer pinned below.

Presentation mode: the shared screen/document/whiteboard occupies the stage, with a compact participant strip. Annotation and document navigation appear only when relevant. Stop sharing is explicit and adjacent to presenting controls.

Mobile: stage fills available space above a sticky toolbar. Chat/participants open as a sheet rather than squeezing a permanent side rail next to video.

## Visual hierarchy

Propose a charcoal stage inside restrained Katalist chrome, with a light chat rail. This gives video a coherent background and separates chat from the live call; it is a design recommendation, not a claim all references use dark stages. Purple marks selected or active controls; red is reserved for Leave and clearly labeled error/off states.

Use consistent 40–44px control targets, restrained 8–12px corners and one icon weight. Video names sit on dark translucent labels with mic status. Active speaker uses a subtle accent border; do not imply speaking when the SDK does not provide that state.

## Toolbar and interactions

Primary group: Mic, Camera, Share screen. Mic/Camera show current on/off state and provide device selection through an adjacent menu where supported.

Secondary group: Raise hand, Reactions, More. Consolidate thumbs-up, heart, wave and celebration into one reaction picker. Place upload, whiteboard/document and advanced tools under More or in the active presentation context.

Panel toggles: People and Chat, with active treatment, participant count and unread badge where applicable. Closing chat must not clear unread state or reset the draft.

Leave: separate red labeled control at the end. Keep it reachable at all sizes. Preserve the existing protection against accidentally dismissing an active call by clicking the backdrop. Escape exits fullscreen or closes a contextual menu; it must not silently hang up.

Chat: retain list-chat semantics, since the existing input sends to the list. Label it “List chat” or otherwise clearly explain message persistence; do not misleadingly rename it private call-only chat. Show author, message body and timestamp with hierarchy; make system call events quiet. Preserve attachments, references, sending/retry states and scroll behavior.

## Implementation sequence

1. Split `ListCallPanel.tsx` layout into shell, stage, participant tile, chat rail and grouped controls while preserving call/media state and existing handlers.
2. Implement fullscreen and compact layout constraints explicitly; use flexible height, min-h-0 and independent scroll areas. Test two people with chat open/closed first.
3. Add adaptive stage arrangements for one, two, several participants and sharing. Preserve supported camera aspect/crop behavior and handles for camera-off participants.
4. Consolidate reactions and secondary tools; add clear labels, toggle state, focus and tooltip behavior. Keep core actions directly accessible.
5. Refine participant overlays and chat hierarchy. Verify minimized/fullscreen transitions, reconnecting, device errors and share controls.

## Verification

Review compact, fullscreen and minimized modes at desktop, small laptop and phone sizes; test one/two/many participants, camera off, chat open/closed, unread messages, active sharing, attachments, reconnection and permission errors. Verify that fullscreen body consumes the available viewport, controls never disappear, chat drafts persist, and state-changing handlers are preserved. Run project typecheck, relevant existing call tests and build; use visual/browser checks for layout and keyboard use.

## Approval scope

Approve the viewport-filling stage, toggleable chat rail, grouped controls and consolidated reactions. The charcoal-stage theme is separately adjustable. No change to call transport, authentication or list-chat behavior is included in this design proposal.
