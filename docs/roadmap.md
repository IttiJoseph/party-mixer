# Where the project is, and what's next

Last updated: 30 December 2026

## The idea in short

You're hosting a party. You walk up to the laptop, line up a few songs, choose
how each one leads into the next, and go back to your guests. The app matches the
tempos and plays the transitions. You don't need to know how to DJ.

The music is mostly hip-hop, rap, pop and dance from the 2000s, drum and bass, and
Bollywood from the 2000s and 2010s.

- [Full design](design.md): what the
  app does and why.
- [Clickable mockup](mockups/queue-layouts.html): download it and open it in a
  browser. We chose the **Setlist** tab as the main screen, with a zoomed-in
  timeline for editing a transition.
- [MVP mockup](mockups/mvp.html): the design of the first version, one screen for
  testing the transition between two songs. **It's built:** run the project to use it.
- [Party screens mockup](mockups/party-screens.html): how the setlist, music folder
  and party mode could look later.

## Where we are

| Stage | What happens in it | Status |
|---|---|---|
| 1. Concept | Decide what the app does, who it's for and how it behaves | **Done** |
| 2. Prototype (MVP) | Prove that two songs can be mixed well in a browser | **Built. Needs listening tests** |
| 3. UI design | Design every screen, and try the designs on people | **Done as wireframes.** Not yet tried by someone new to it |
| 4. Backend | Song scanning, saved data and the mixing engine | **Built** |
| 5. Frontend | Build the designed screens and connect them to the backend | **Built** |
| 6. Testing | Try to break it, then rehearse on the party laptop and speakers | **Started.** Automated tests and runs with real files. Nobody has judged the sound yet |
| 7. Release | Publish the finished app and write a short how-to | Not started |

There's no server. "Backend" here means the part of the app you don't see. It
runs in the browser too, so songs never leave the computer.

## What to do next

1. **Listen.** Tests can show that beats land together and nothing clicks or stops, not
   that a change-over sounds good. Try blends, echoes and crossfades with your own songs.
2. **Rehearse** for at least an hour on the party laptop, with the real speakers.
3. Let someone who has never DJed line up a night without help.
4. Then decide on what isn't there yet:
   - hearing previews in headphones while the party plays;
   - correcting the beats during a change-over;
   - working without internet once published;
   - more places that are surely good to jump in or out. The change-over pop-up also shows likely
     ones, which are only guesses; picking part of a set shows the near-certain ones alone.

[design.md](design.md) starts with what changed since the plan below was written.

## The original plan, stage by stage

### 3. UI design

- **Setlist (main screen):** what's playing, what's next, the queue, and the
  transition between each pair of songs.
- **Your music:** choose a folder, search it, add songs, and see scanning progress.
- **Transition editor:** two waveforms, where they meet, style, length and preview.
- **During a transition:** the beat strips and the "earlier / later" controls.
- **When things go wrong:** empty queue, unreadable file, wrong browser, and
  picking up again after a crash.
- Colours, text sizes and buttons that work from a few steps away in a dim room.
- A clickable version, tried by someone who has never DJed.

### 4. Backend

- **Song scanning:** tempo, beats, bars, key and loudness, using the analysis code
  from Mixxx. Includes 6 to 10 minute clips cut from DJ sets, where tempo and key
  can change partway through.
- **Saved data:** scan results, corrections and the queue, in `party-mixer.json`
  in the music folder.
- **Mixing engine:** song after song without a break, the Auto choice, all five
  transition styles, and the check that beats line up.

### 5. Frontend

- Build the screens from stage 3, first with made-up songs, then with the real
  backend.
- Add, remove and reorder songs without disturbing the one that's playing.
- Preview, live beat corrections, staying awake, working offline, and recovery
  after a crash.

### 6. Testing

- Automated tests are written along with the code, not left until here.
- Real songs, DJ-set clips, and two 10-minute files in a row.
- At least an hour on the party laptop with the real speakers.

## Suggested split

A proposal, to change as we like. The two sides mostly touch different files.

| | Person A: what you see | Person B: what you hear |
|---|---|---|
| Now | UI design | Listening tests, then song scanning |
| Next | Frontend, with made-up songs | Saved data and mixing engine |
| Files | New `src/ui/` and `src/queue/` | `src/analysis/`, `src/audio/`, new `src/library/` |
| Together | Connecting the two, testing and release | Connecting the two, testing and release |

### What a scanned song looks like (to agree on)

A starting point for what the backend hands to the frontend. The UI design can use
made-up songs in this shape:

| Field | Meaning |
|---|---|
| `path`, `size`, `title`, `artist`, `duration` | Which file it is |
| `sections` | Stretches of steady tempo, each with a start, end, tempo, first bar, key and how clear the beat is |
| `gain` | Volume change that evens out loudness |
| `leaveAt`, `startAt` | Remembered mix points, if the host has set them |

Ordinary songs have one section. DJ-set clips can have several.

## Things we learned from the prototype

- **Beats can be found half a beat off.** It happened with a real song. The app
  needs a half-beat correction, not only a whole-beat one.
- **The tempo finder can be confidently wrong** in short stretches with little
  drumming, so its confidence score is only a hint. The real song scanning replaces it.
- **It now finds where bars start, or says that it isn't sure.** See
  [what was tested](jump-points.md). It still needs listening to, above all with Bollywood songs.
- **Prepare the audio ahead of time.** A minute takes about a second, and nothing
  heavy happens during playback.
- **Playing continuously needed new code.** It is in `src/player/`; `scheduleMix` is
  still used by the two-song page.
- **Decoding a file twice gives slightly different sound,** so a song is read in one go.
- **Save at once.** A change that waits to be saved is lost if the page closes.
- **Count dropouts with Chrome's `AudioContext.playbackStats`.** Comparing clocks
  misses short ones.

## Working together

- Make a branch for each piece of work and open a pull request. The other person
  reviews it before it goes into `main`.
- Run `npm test`, `npm run test:browser` and `npm run build` first.
- **Never commit music.** The project is public. Common audio formats are ignored,
  but check what you're adding.
- The project is licensed under the GPL, because we plan to reuse code from Mixxx.
