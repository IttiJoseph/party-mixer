# Where the project is, and what's next

Last updated: 30 December 2026

## The idea in short

You're hosting a party. You walk up to the laptop, line up a few songs, choose
how each one leads into the next, and go back to your guests. The app matches the
tempos and plays the transitions. You don't need to know how to DJ.

- [Full design](superpowers/specs/2026-12-29-party-mixer-design.md): what the
  app does and why.
- [Clickable mockup](mockup/queue-layouts.html): download it and open it in a
  browser. We chose the **Setlist** tab as the main screen, with a zoomed-in
  timeline for editing a transition.

## Where we are

| Stage | What it delivers | Status |
|---|---|---|
| 1. Sound test | Two songs, one blend, matched in tempo | **Built. Needs listening tests** |
| 2. Song scanning | Tempo, beats, key and loudness for a whole music folder | Not started |
| 3. Queue and main screen | Line up songs and let it play | Not started |
| 4. Transition editor | Choose where two songs meet, and preview it | Not started |
| 5. Party safety | Recovery after a crash, staying awake, working offline | Not started |
| 6. Rehearsal | An hour or more on the real laptop and speakers | Not started |

**Stage 1 is a gate.** If the blends don't sound good, we rethink the approach
before building more. The automated tests pass, but the listening results still
have to be filled in: [sound test results](sound-test-results.md).

## What to do first

1. Both run the sound test and listen, including a pair of songs whose tempos
   differ by 4 to 6%.
2. One of us runs the 30-minute test on the Mac that will be used at the party.
3. Agree on what a scanned song looks like (below), so we can work separately.

## Suggested split

A proposal, to change as we like. The two tracks touch different files.

### Track A: songs (stage 2)

Everything the app knows about a song. Mostly logic, with little screen work.

- Choose a music folder and scan it in the background.
- Find tempo, beats, bars, key and loudness, using the analysis code from Mixxx.
- Handle 6 to 10 minute clips cut from DJ sets, where tempo and key can change
  partway through.
- Save everything in `party-mixer.json` in the music folder.
- Files: `src/analysis/`, and a new `src/library/`.

### Track B: the party screen (stage 3)

Everything the host sees and hears. It can start with made-up song data.

- The Setlist screen: add, remove and reorder without interrupting the music.
- Play song after song without a break.
- The Auto choice, and the other four transition styles.
- The sync check before each transition, and the live "earlier / later" controls.
- Files: `src/audio/`, and new `src/queue/` and `src/ui/`.

Stage 4 needs both tracks, so we'd plan it together.

### What a scanned song looks like (to agree on)

A starting point for the handover between the tracks:

| Field | Meaning |
|---|---|
| `path`, `size`, `title`, `artist`, `duration` | Which file it is |
| `sections` | Stretches of steady tempo, each with a start, end, tempo, first bar, key and how clear the beat is |
| `gain` | Volume change that evens out loudness |
| `leaveAt`, `startAt` | Remembered mix points, if the host has set them |

Ordinary songs have one section. DJ-set clips can have several.

## Things we learned in stage 1

- **Beats can be found half a beat off.** It happened with a real song. The app
  needs a half-beat correction, not only a whole-beat one.
- **The tempo finder can be confidently wrong** in short stretches with little
  drumming, so its confidence score is only a hint. Stage 2 replaces it.
- **It doesn't know which beat starts a bar.** Mixxx's analysis library includes a
  bar finder worth trying first: `lib/qm-dsp/dsp/tempotracking/DownBeat.cpp`.
- **Prepare the audio ahead of time.** A minute takes about a second, and nothing
  heavy happens during playback.
- **Playing continuously needs new code.** `scheduleMix` starts its own first song,
  so it can't yet carry on from a song that is already playing.
- **Count dropouts with Chrome's `AudioContext.playbackStats`.** Comparing clocks
  misses short ones.

## Working together

- Make a branch for each piece of work and open a pull request. The other person
  reviews it before it goes into `main`.
- Run `npm test`, `npm run test:browser` and `npm run build` first.
- **Never commit music.** The project is public. Common audio formats are ignored,
  but check what you're adding.
- The project is licensed under the GPL, because we plan to reuse code from Mixxx.
