# Katalist Me page redesign proposal

Status: Proposed; implementation awaits user approval under mobbin-ux.

Scope: Web Me/profile/settings screen shown in the supplied screenshot. This is a visual and navigation proposal; no application code has changed.

## Research

Four Mobbin screens were visually reviewed:

- [Zoho CRM personal settings](https://mobbin.com/screens/a7863a56-2c62-4bd8-8ecb-c80e586b71df): compact identity header, grouped account details, restrained use of accent color.
- [Supabase preferences](https://mobbin.com/screens/4bf770d9-1ae7-4853-aeed-833f0b82b74e): local settings navigation, constrained content width, divided field rows, actions beside the relevant section.
- [Unity account preferences](https://mobbin.com/screens/a89eccb7-7a6a-43f0-af15-a94e8792107e): small avatar, clear section headings, contextual explanatory text and save action. Its two levels of tabs are too complex to adopt here.
- [Magnific profile settings](https://mobbin.com/screens/b207ec8f-d232-47c6-b6db-a58a64550aef): account navigation beside a profile form, preferences and security separated by headings and rules.

These references inform structure, not a claim that their designs have been tested with Katalist users.

## Diagnosis

The screenshot combines a large illustrated mascot cover, multiple mascot placements, four equally prominent metric cards, tinted icon tiles, large corner radii, soft shadows, and purple secondary text. Together they make decoration compete with the account tasks. This is a design judgment from one screenshot, not proof that AI produced the UI.

## Layout

- Keep global product navigation; center the page in a roughly 1120px maximum-width container.
- Replace the illustrated cover with a compact identity header: 56px avatar, name, role, timezone and Edit profile action.
- Keep Overview, Goals and Activity as the Me page navigation.
- Put account details and a compact preferences list below Overview. Use headings and dividers rather than a large card around every region.
- Move the four statistics to Activity. Show explicit metric labels and values; investigate the unlabeled meaning of “Last 7 days” before changing its wording. Do not alter metric calculations in this work.
- On narrow screens, stack details and preferences, allow tabs to scroll, and keep actions beside their sections.

## Visual hierarchy

- Use a neutral page background, dark primary text and neutral gray secondary text.
- Reserve Katalist purple for selected navigation, focus and the primary action.
- Use consistent monochrome line icons; remove decorative colored icon backgrounds.
- Start with 28px page title, 18px section headings, 14–16px body text and 8/16/24/32px spacing. Confirm these against the existing type system before implementation.
- Use 8–12px corners for controls and any necessary panels. Remove resting panel shadows; retain elevation for menus and dialogs.
- Keep Coey as a small contextual assistant in one consistent location. Remove its duplicate cover treatment and decorative appearance in the cover control.

## Interactions

- Give preference rows clear hover and keyboard focus states with the whole row as the target.
- Preserve existing destinations and edit flows, including Work/Home, working time, Coey, notifications and appearance.
- Keep sign out visually separate from preference navigation. Keep Recently Shredded as a secondary utility with its existing behavior.
- Show metric explanations on demand rather than repeating long subtitles beneath each number.
- Preserve accessible labels, keyboard operation and visible focus; verify contrast during implementation.

## Recommended first change

Implement this on /me first: compact header, restrained surfaces, neutral typography, simpler preference rows, metrics under Activity, and one Coey placement. Avoid a global theme rewrite until the page direction is reviewed.

## Validation

Review desktop and mobile screenshots and exercise profile editing, tabs and every preference destination. Ask users to locate timezone, working hours and notification settings, then describe whether the page feels trustworthy and recognizably Katalist. Use those observations before extending the styling to other pages.
