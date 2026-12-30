# Party Mixer

A simple tool for mixing music at a house party, for hosts who are not DJs.
Line up your songs and the best parts of the DJ sets you've downloaded, choose how each
one leads into the next, and go back to your guests. It runs in desktop Chrome, and your
music stays on your computer.

**Status:** the party app is built and works with real files, but it hasn't been used at
a party yet, and how the change-overs sound still has to be judged by ear. See the
[roadmap](docs/roadmap.md) for what's next.

## Running it

You need [Node.js](https://nodejs.org/) 22.12 or newer and Google Chrome.

```sh
npm install
npm run dev
```

Then open the address it prints in Chrome, press **Choose a music folder**, and add as
many folders as you like. Nothing is uploaded or changed in them. Chrome may ask to
allow the folders again the next time you open the page.

## Using it

- **Left: what's playing and what's next. Right: your catalog.** Drag a song to the left,
  between two others to add it or onto one to replace it. Drag it back to take it out.
  Everything can be undone, and nothing you change stops the music.
- **← and →** move the song that is on 5 seconds back or ahead. So do the small arrows beside
  its progress bar.
- **Pick part of a set:** click a long file, drag across it, and save the part or add it to
  the queue. Cut it into songs by pressing C while it plays, by pasting a track list, or
  with a notes file that lies next to the music.
- **Change-overs** are chosen for you. Click the blue pill between two songs to move the
  place where they meet, line up the beats, listen, or pick another style.
- **Search** in plain words, such as "more mellow", "hip hop" or half a name.
- **⇄** on a song offers something calmer, much the same, or bigger in its place.
- Your line-up, tags and place in the night are kept in the browser. **Line-ups** can also
  save them to a file.

Other commands:

- `npm test` runs the unit tests.
- `npm run test:browser` runs the audio tests in your installed Chrome.
- `npm run build` checks the types and builds the site into `dist/`.

## Where things are

| Folder | What's in it |
|---|---|
| `src/ui/` | The party app's screens |
| `src/night/` | The rules: the queue, parts of sets, tags, search, suggestions and track lists |
| `src/player/` | Playing the queue without a break, change-overs and previews |
| `src/media/`, `src/library/` | Reading big files piece by piece, folders and saved work |
| `src/audio/` | Matching tempos, preparing songs and playing transitions |
| `src/analysis/` | Finding a song's tempo, beats, bars, phrases and loudness |
| `src/pages/` | Pages for trying things out: `transition/` (two songs, at `/transition.html`), `long-test/` (30-minute test) and `bar-check/` (a listening check) |
| `src/vendor/` | The library that changes tempo without changing pitch |
| `tests/` | `unit/` for calculations, `browser/` for sound and pages in Chrome |
| `docs/` | [Roadmap](docs/roadmap.md), [design](docs/design.md), [listening results](docs/sound-test-results.md), [jump point tests](docs/jump-points.md) and mockups |
| `tools/` | [Teaching and testing](tools/jump-points/README.md) the bar and phrase finders |
| `songs/` | Your own songs, which stay on your computer |

## Credits

- [Mixxx](https://mixxx.org/), the free DJ software this project learns from.
- [Signalsmith Stretch](https://github.com/Signalsmith-Audio/signalsmith-stretch)
  by Geraint Luff (MIT licence), for changing tempo without changing pitch.
- [The Harmonix Set](https://github.com/urinieto/harmonixset) by Oriol Nieto and others, the marked
  songs that the bar and phrase finders learned from.

## Licence

GPL-3.0-or-later. See [LICENSE](LICENSE).
