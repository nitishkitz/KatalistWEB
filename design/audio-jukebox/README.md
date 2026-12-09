# Katalist audio jukebox (review-only)

Standalone Web Audio earcon review. **Not wired into the app.** No binary clips, no `src/` imports, no toast hooks.

## How to open

```bash
# from repo root — any static server works
npx --yes serve design/audio-jukebox/review
# then open the printed URL
```

Or open `design/audio-jukebox/review/index.html` directly (`file://`). Click anywhere once to unlock audio (browser gesture rule; same constraint as the call ringtone).

## Aesthetic

**Soft / calm product** — Linear / Apple-ish, not gamey. **v2:** each clip is a distinct gesture (filtered noise, pitch glide, low thud, stair, swipe, glass bell) so they don’t all sound like the same soft beep.

| Rule | Target |
|------|--------|
| Duration | 40–160ms (auth unlock up to ~220ms) |
| Waveforms | sine, soft triangle — no square/saw aggression |
| Families | tick / confirm / resolve / error / attention / brand unlock |

## Core 10 (playable in the HTML player)

| id | Feel | Product trigger |
|----|------|-----------------|
| `ui-tick` | near-silent soft tick | OTP digit / low-stakes press |
| `ui-confirm` | soft short confirm | generic success toast |
| `ui-error` | soft low blip | generic error toast / toss error |
| `ui-toss-success` | warmer confirm | Magic Box toss landed |
| `ui-caught-it` | gentle “done” | Caught It |
| `ui-sorted` | brighter soft resolve | Mark Sorted |
| `ui-catchup-resolve` | soft stack advance | Catch Up action success |
| `ui-chat-send` | very short send tick | list chat send |
| `ui-auth-unlock` | soft two-note welcome | Auth “You’re in.” |
| `ui-attention` | soft chime | nudge / foreground notification |

Brand-facing clips (`ui-toss-success`, `ui-auth-unlock`, `ui-attention`) have **A** (default) and **B** (quieter) variants in the player.

## Explicitly excluded

- Looping call ringtone (`src/features/calls/ringtone.ts`) — keep as-is
- Coey voice / TTS
- WebRTC call media

## Deferred (manifest only)

Pace change, snooze, shred, attachment add, call join/leave, PWA install, Catch Up empty settle. Synthesize only if the core set feels too thin after review.

## Review gate

1. Audition each core id in `review/index.html`.
2. Mark keep / tweak / drop (and A vs B where offered) in [`REVIEW-CHECKLIST.md`](./REVIEW-CHECKLIST.md).
3. Confirm deferred list.
4. **Only then** plan app wiring (`playSfx(id)`, shared `AudioContext` / `unlockAudio`, Me mute + reduced-motion).

## Future wiring notes (do not implement here)

- Reuse one shared `AudioContext` (extend or sibling of `unlockAudio` in `ringtone.ts`).
- Honor mute + reduced-motion preferences.
- Never fight Coey or live call audio.
- Do not put assets in `public/` until winners are chosen.

See [`manifest.json`](./manifest.json) for the machine-readable map.
