# Party Mixer

A simple tool for mixing music at a house party, for hosts who are not DJs.
Pick your songs, choose how each one leads into the next, and go back to your
guests. It runs in desktop Chrome, and your songs stay on your computer.

**Status:** early development. The first version, now built, is a test page: choose
two songs, pick where and how one leads into the other, and listen.
See the [roadmap](docs/ROADMAP.md) for what's next and how to help.

## Running it

You need [Node.js](https://nodejs.org/) 22.12 or newer and Google Chrome.

```sh
npm install
npm run dev
```

Then open the address it prints in Chrome.

Your own songs can sit in the project folder. Audio files there are never committed.

Other commands:

- `npm test` runs the unit tests.
- `npm run test:browser` runs the audio tests in your installed Chrome.
- `npm run build` checks the types and builds the site into `dist/`.

## Credits

- [Mixxx](https://mixxx.org/), the free DJ software this project learns from.
- [Signalsmith Stretch](https://github.com/Signalsmith-Audio/signalsmith-stretch)
  by Geraint Luff (MIT licence), for changing tempo without changing pitch.

## Licence

GPL-3.0-or-later. See [LICENSE](LICENSE).
