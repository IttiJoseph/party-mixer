# Party Mixer: design

Date: 2026-12-29
Status: approved 2026-12-29. **Partly replaced on 2026-12-30** by the next section.

Items marked **(my call)** were chosen by Claude and not explicitly discussed. Everything else was agreed in conversation.

## What changed when the party app was built

Where the rest of this document says something else, this section wins.

| Before | Now |
|---|---|
| One stacked screen, the Setlist, with the music below it | Split screen: now playing and Up next on the left, the catalog on the right |
| A set stays one item and is never split | The host picks parts of a set and may cut them into songs. The songs move as one until they're pulled apart, and one can be dropped. Where a set's own songs still follow each other, it plays as recorded |
| Tempos, keys and bar numbers on screen | None. The app says "speed fits", "a new part starts here" or "not sure this will sound clean, have a listen" |
| Keys are detected | They aren't, and nothing claims they are |
| Five styles; Auto falls back to a short blend | Six, with Crossfade added, in which both songs keep their own speed. Auto blends if the speeds fit and it's sure where bars start, echoes out if the speeds don't fit, and otherwise crossfades |
| Lengths of 1 to 16 bars | Short, Medium, Long |
| Live beat controls during a change-over | Not built. Beats are lined up beforehand, in the change-over pop-up |
| Leave and start points are remembered per song | Choices are remembered per pair of songs |
| Saved in `party-mixer.json` in the music folder | Saved in the browser. Line-ups can be saved to a file and opened again. The music folder is only read |
| A change-over locks one bar ahead | Four seconds ahead |
| "Earlier" and "Later" move by small steps | In the pop-up they jump to the next good or likely place, shown as dots. Dragging does the rest |

New: at most two tags per song (how big it feels, guessed from its sound, and its kind),
search in plain words, suggestions for what goes next and for swaps, and a row of bars
that shows the shape of the night.

**How it plays.** Files are read piece by piece, so an hour-long video never has to fit in
memory. Each song is decoded in one go from start to end, because decoding a file twice
gives slightly different sound. Sound is put on the audio clock well ahead of time, so a
busy screen can't hold it up.

## What this is and why

A simple tool for mixing music at a house party. The host picks songs, sets how each one leads into the next, and goes back to their guests. The tool plays the queue and performs the transitions.

Mixxx can do this but takes a lot of learning. A playlist with crossfade is easy, but it doesn't match tempos, offers one kind of transition, and gives no say over where songs meet. This tool sits between the two.

The host is not a DJ. Every screen must make sense without DJ knowledge.

**It works if:** the host walks up every 5 to 10 minutes, lines up a few songs in about a minute, walks away, and the transitions sound deliberate.

## The music

The host mostly plays hip-hop, rap, pop and dance from the 2000s, drum and bass, and Bollywood from the 2000s and 2010s. Song analysis is judged on these styles first.

## Goals

- Detect each song's tempo, beats, key and loudness.
- Match tempos and line up beats automatically during a transition, then return to the song's natural speed.
- Offer several transition styles.
- Let the host choose the bar where one song is left and the bar where the next one starts.
- Handle 6 to 10 minute clips cut from DJ sets as well as ordinary songs.
- Check that beats really line up before each transition, and let the host correct them live.
- Let the host prepare and preview before the party, and still add songs on the spot.
- Never interrupt the playing song when the queue is edited.
- Run on a friend's Mac while being built on a Windows PC.

## Not included

- Filling the queue when it runs out. The host keeps it topped up. The last song plays to its end and the music stops.
- Streaming services. Only audio files the host has.
- Manual EQ, scratching, loops, DJ hardware, microphone, recording.
- Detecting overlapping vocals, or changing a song's key. Some clashing during a transition is acceptable.
- Previewing through headphones during the party. It could be added later.
- Phones, Safari and Firefox.

## What would make it a failure

- Beats audibly out of step during a transition the app presented as tempo-matched.
- Dropouts, crackles or unexpected silence.
- A queue edit that disturbs the current song.
- Needing DJ terms to understand the screen.

## Approaches considered

1. **Browser app (chosen).** Opened from a link in Chrome. Nothing to install, nearly the same on Windows and Mac, updated by pushing to GitHub. Drawback: the tab can be closed by accident.
2. **Desktop app.** Its own window, but macOS warns about or blocks downloads unless we pay Apple's yearly fee or the friend overrides it, and the Mac version can't be tested on the PC.
3. **Cut-down Mixxx.** Proven sound engine, but far the most work, because most of the code would have to be removed or rewired.

Most of approach 1 could be reused in approach 2 later.

## Screens

### Main screen: the Setlist

```
 Paper Lanterns                          [Pause] [Mix into next now]
 Nadia Fell, 118 BPM, A minor
 ███████████░░░░░░░░░░░░░░░░░░░░░░░░░░  1:15        2:19 left

 ┌ Paper Lanterns      playing now        118 BPM  A minor
 │  ⤷ Auto: smooth blend, 8 bars   Slowed 3%   Keys fit
 ├ Second Sunrise                         122 BPM  C major   ↑ ↓ ✕
 │  ⤷ Echo out, 2 bars             Tempos too far apart to match
 ├ Good Neighbors                         104 BPM  D minor   ↑ ↓ ✕

 Your music   [search]                                [Choose folder]
 Glass Elevator    125 BPM  E minor   Good next song            [Add]
```

- Songs are listed top to bottom, with the transition shown between each pair.
- Songs can be added, removed and reordered, by dragging or with buttons.
- Song name, time left and next song must be readable from a few steps away in a dim room.
- Tempo and key notes are hints. They never block anything.
- The clickable mockup in `docs/mockups/queue-layouts.html` is the visual reference (Setlist tab). Where they differ, this document wins; for example, the mockup shows lengths in seconds.

### Transition editor: a zoomed-in timeline

Opens when a transition is clicked. It shows both songs' waveforms, one above the other, with bar lines.

```
 Song A   ▂▅▇▇▅▇▇▅▇▇▅▃▂▂▁
                  |← leave at bar 97
 Song B            ▁▂▂▃▅▇▇▅▇▇▅▇▇
                  |← start at bar 9
                  └ 8 bars ┘
 [Auto] [Smooth blend] [Bass swap] [Echo out] [Filter sweep] [Quick cut]
 Length: 8 bars            [Preview]    Bar line off? [◀ beat] [beat ▶]
```

- **Leave point:** the bar in song A where the transition begins.
- **Start point:** the bar in song B where B begins playing.
- Dragging either waveform changes its point. Points snap to bars.
- Length is 1, 2, 4, 8 or 16 bars **(my call)**, counted in song A's bars.
- **Beat nudge** moves a song's bar lines by one beat when the app counted the bar wrongly.
- **Half / double** corrects a tempo detected at half or twice the right speed.
- **Preview** plays from about 8 seconds before the transition to 8 seconds after. It is unavailable while the party queue is playing, because it would come out of the speakers.

## How the mixing behaves

### Tempo

1. B is played at A's *actual current* tempo, with B's pitch unchanged, and its bars lined up with A's.
2. The transition plays with both songs in step.
3. Once A is silent, B glides back to its natural tempo over about 30 seconds.

Half and double tempos count as equal: 85 and 170 BPM need no stretching. "Gap" below means the smallest gap after allowing for this.

| Gap | Behaviour |
|---|---|
| Up to 6% | Match |
| 6 to 8% | Match, and say it's a big stretch |
| Over 8% | Don't match. Auto uses Echo out. Styles that overlap beats show a warning if chosen by hand |

When tempos aren't matched, B plays at its natural speed from the start and there is no glide.

Where a song has no clear beat, such as a quiet intro, bar lines are extended backwards or forwards from the nearest part that has one.

The exact limits are **(my call)** and should be tuned by ear.

### Clips from DJ sets

Some files are 6 to 10 minute MP3s cut from recorded DJ sets, each containing 2 or 3 songs already mixed together. They stay as one item in the queue. They differ from ordinary songs in three ways:

- **Tempo, key and bar count can change partway through.** Every file is therefore scanned along its length, not given one overall tempo. Mixing in uses the tempo, key and bars near the start point; mixing out uses those near the leave point. The list shows a range, such as "124 to 128 BPM", when they differ.
- **They can start and stop abruptly,** with no intro or ending. Auto starts at the first full bar and leaves early enough to fit the whole transition before the cut.
- **They contain someone else's transitions,** where the beat can be unclear. Auto never places a mix point in a stretch where the beat is unclear or the tempo is shifting.

The host can leave a clip at any bar, for example after its first song. The app does not split clips or label the songs inside them **(my call)**.

### Checking that beats line up

**Before the transition.** As soon as the next song is prepared, usually minutes ahead, the app silently works through the coming transition and compares where the two songs' beats actually land. Small errors are corrected automatically. The result is shown on the transition:

| Mark | Meaning |
|---|---|
| In sync | The beats land together |
| Check this | They don't, or the app can't tell |

- The check runs again whenever the transition is edited.
- If an *Auto* transition can't be confirmed, it changes to a shorter Smooth blend, over 4 bars. If the tempos don't match or there is no clear beat, it uses Echo out. Transitions chosen by hand are kept and only marked.
- Styles that don't overlap beats need no mark.
- Limit: the check is good at finding beats that are slightly early, late or drifting. It is less reliable at noticing a song that is off by a whole beat or more, because the beats still land together. Previewing and listening remain the backstop.

**During the transition.** The main screen shows both songs' beats as two moving strips, with large controls:

```
 Second Sunrise   |   |   |   |   |   |
 Kitchen Floor     |   |   |   |   |   |
 [◀ Earlier]  [Later ▶]      [◀ 1 beat]  [1 beat ▶]
```

- **Earlier / Later** slides the incoming song in small steps, or continuously while held. It does this by briefly changing its speed, so there is no skip.
- **1 beat** moves it by a whole beat when the bars are miscounted.
- These work from the moment a transition locks until the old song is gone. They only move the incoming song.
- Corrections are saved to that song's bar lines.

### Transition styles

| Style | What happens |
|---|---|
| Smooth blend | A fades out while B fades in, with overall loudness held steady |
| Bass swap | Both play, with only one song's bass at a time. Bass switches at the halfway bar |
| Echo out | A stops and trails off in echoes timed to its beat, while B comes in |
| Filter sweep | A thins out as B opens up |
| Quick cut | Switches on a bar line, with a very short fade to avoid a click. No length setting |

### Auto

Auto is the default. The result it picked is always shown, and choosing any setting by hand overrides it. Rules **(my call)**:

- Tempos match and both songs have a clear beat at that point: Smooth blend over 8 bars if the keys fit, Bass swap over 4 bars if they don't.
- Tempos match, but it isn't sure where bars start in one of the songs: Smooth blend over 4 bars.
- Tempos too far apart, or no clear beat: Echo out over 2 bars.
- Leave point: the bar where the song's ending begins to wind down, always leaving room for the full transition.
- Start point: the first bar with a clear beat; otherwise the first sound.

### Saved points

Changing a leave or start point applies to that transition and becomes that song's remembered default. A song added later uses its remembered points, or Auto if it has none. Transitions already in the queue don't change **(my call)**.

### Live control

- **Mix into next now** starts the planned transition at the next bar line, shortened if the song is about to end. It is disabled when nothing is queued.
- **Pause** pauses everything, including a transition in progress.
- A transition locks one bar before it starts **(my call)**. The incoming song, style and length can't be changed after that, but the live sync controls still work.
- If the next song changes, its audio is prepared immediately. If it isn't ready in time, the current song plays on and the transition happens as soon as possible. If the current song ends first, the next one simply starts once ready.

### Loudness

Songs are brought to about the same perceived loudness, mostly by turning louder ones down. A limiter prevents distortion while two songs overlap.

## Music folder and saved work

- The host chooses a folder and the app scans its songs in the background. Formats: MP3, M4A/AAC, WAV and FLAC. Copy-protected files are reported as unsupported.
- Scan results, corrections, remembered points and the queue are saved in one file, `party-mixer.json`, in the music folder. Songs are identified by path relative to that folder, plus file size.
- Copying the folder to the Mac brings all preparation with it.
- Songs never leave the computer. The app makes no uploads.
- New files can be added during the party. They need a short scan before they can be tempo-matched.

## When things go wrong

| Situation | Behaviour |
|---|---|
| File missing or unreadable | Checked when added and again when prepared. It is marked in the list and skipped, with an Auto transition to the following song |
| Tab closed by accident | The browser asks for confirmation while music is playing |
| Browser reloads or crashes | One click restores the folder, queue and position. Browsers require that click |
| Laptop would go to sleep | The app asks the system to stay awake. Closing the lid will still stop the music, and the app says so |
| No internet | Works after the first visit |
| Wrong browser | A message says to use Chrome |
| Folder can't be written to | Mixing still works, with a visible warning that changes aren't being saved |

## Technical constraints

- Web app for current desktop Chrome, published with GitHub Pages from a public repository.
- Transitions are scheduled on the audio clock, not screen timers, so a busy screen can't affect timing.
- Tempo-adjusted audio is prepared in advance and played as ordinary audio, so nothing is stretched during playback. An experiment on 2026-12-29 prepared 56 seconds in about 1.1 seconds on the development PC, with beats within 2.8 ms of their target. **Mix into next now** may therefore wait a bar or two if the audio isn't ready.
- Only the current and next songs are held in memory as decoded audio. A 10-minute clip takes roughly 230 MB, so test with two in a row.
- **Licence:** GPL, because we reuse GPL code. Credit Mixxx and the Queen Mary DSP library.
- **Music files must never be committed.** Audio formats and `.superpowers/` go in `.gitignore` before the first commit.

### Reused from Mixxx

| Part | Where in Mixxx | How |
|---|---|---|
| Beat and key detection | `lib/qm-dsp`, wrapped in `src/analyzer/plugins` | Compile for the browser |
| Steady-loudness fading | `src/engine/enginexfader.cpp` | Port the calculation |
| Silence trimming | `src/analyzer/analyzersilence.cpp` | Port the rule (-60 dB) |
| Transition timing | `src/library/autodj/autodjprocessor.cpp` | Reference only. It does no beat matching |

The Queen Mary library also contains a bar-line detector (`dsp/tempotracking/DownBeat.cpp`) that Mixxx's beat analyzer doesn't appear to use. Try it before writing one. The glide, mix points and all screens are new.

## The two test songs

Rough measurements from a quick script, to be confirmed by the real analysis:

| | Jiya Lage Na (Hellkitty Jungle Edit) | Nadia |
|---|---|---|
| Format | AAC, 48 kHz | MP3, 44.1 kHz |
| Length | 2:04 | 5:02 |
| Tempo | about 85 / 170 BPM | about 85 / 170 BPM |
| Loudness | -9 LUFS | -12 LUFS |
| Beat | Clear throughout | No clear beat for about the first minute or last 30 seconds |

They're a good test: they need almost no stretching, but only if half and double tempo are treated as equal. They also cover different formats, different loudness, and an intro without a clear beat. They do **not** test stretching or the glide, so a second pair with a 4 to 6% tempo gap is needed. A DJ-set clip is also needed, to test tempo and key changes within one file.

## Building order

The [roadmap](roadmap.md) now organises the work into ordinary development stages. The six steps below are the original order, and older documents use their numbers. The conditions in step 1 still apply.

1. **Sound test.** Two songs, tempo matching, one Smooth blend and the glide, with almost no interface. Run on the PC and on the friend's Mac. Continue only if:
   - 30 minutes of playback has no audible dropouts;
   - beats stay in step through the transition, measured within 20 ms;
   - the host is happy with how the glide sounds.
2. **Song scanning,** with the saved file and corrections, tested on DJ-set clips.
3. **Queue and Setlist,** with Auto, all transition styles, the sync check and live sync controls.
4. **Transition editor,** with mix points and preview.
5. **Party safety:** recovery, stay-awake, offline use and error handling.
6. **Rehearsal** on the friend's Mac with the real speakers, for at least an hour.

## Left to the builder

- Interface framework, build tools and the tempo-stretching library, chosen in step 1 by sound quality, reliability and GPL compatibility.
- How bar lines are detected, if the library's detector isn't good enough.
- Exact filter, echo and glide curves, tuned by ear with the host.
- Final colours and type, starting from the mockup.

## Still unknown

- The age of the friend's Mac and which speakers will be used. Step 1 on that Mac answers whether it is fast enough.
