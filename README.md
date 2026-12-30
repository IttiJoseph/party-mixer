# Party Mixer

A simple tool for mixing music at a house party, for hosts who are not DJs.
Pick your songs, choose how each one leads into the next, and go back to your
guests. It runs in desktop Chrome, and your songs stay on your computer.

**Status:** early development. The first version, now built, is a test page: choose
two songs, pick where and how one leads into the other, and listen.
See the [roadmap](docs/roadmap.md) for what's next and how to help.

**Try it:** <https://ittijoseph.github.io/party-mixer/> in Chrome on a computer.
Choose two songs of your own; they aren't uploaded.

## Running it

You need [Node.js](https://nodejs.org/) 22.12 or newer and Google Chrome.

```sh
npm install
npm run dev
```

Then open the address it prints in Chrome.

To have songs at hand, put them in `songs/`. They are never uploaded.

Other commands:

- `npm test` runs the unit tests.
- `npm run test:browser` runs the audio tests in your installed Chrome.
- `npm run build` checks the types and builds the site into `dist/`.

## Where things are

| Folder | What's in it |
|---|---|
| `src/audio/` | Matching tempos, preparing songs and playing transitions |
| `src/analysis/` | Finding a song's tempo, beats, bars, phrases and loudness |
| `src/pages/` | The two pages: `transition/` (the main one) and `long-test/` (30-minute test). `bar-check/` is a listening check for development |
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
