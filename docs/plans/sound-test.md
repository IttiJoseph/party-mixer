# Sound Test Implementation Plan (Stage 1 of 6)

> **Finished.** Kept as a record of how the first part was built. Some files have moved since.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A bare web page that takes two songs, matches their tempo, plays one smooth blend and glides the second song back to its natural speed, so we can judge the sound on the PC and the friend's Mac.

**Architecture:** Tempo-adjusted audio is *prepared before it is needed* with an `OfflineAudioContext`, then played as ordinary buffers scheduled on the audio clock. Nothing is stretched during playback. All tempo and timing math lives in pure functions; browser audio code is a thin layer on top.

**Tech Stack:** TypeScript, Vite, Web Audio, signalsmith-stretch 1.3.2 (MIT, vendored with a small patch), Vitest, Playwright using installed Chrome.

**Spec:** `docs/design.md`

## Why this is only stage 1

The spec makes stage 1 a gate: its result decides whether the rest goes ahead as designed. Each later stage gets its own plan once the one before it works.

| Stage | Delivers |
|---|---|
| **1. Sound test (this plan)** | Two songs, one blend, glide; tested on both computers |
| 2. Song scanning | Folder access, tempo/beat/key/loudness along the whole file, corrections, `party-mixer.json`, DJ-set clips |
| 3. Queue and Setlist | Main screen, Auto, all five styles, automatic sync check, live sync controls, Mix into next now |
| 4. Transition editor | Two waveforms, draggable mix points, preview |
| 5. Party safety | Recovery after a crash, stay-awake, offline use, error handling |
| 6. Rehearsal | An hour or more on the Mac with the real speakers |

## What an experiment already showed

A throwaway test in desktop Chrome on the development PC, on 2026-12-29:

- 56 s of stretched audio, including a 30 s glide, took about 1.1 s to prepare.
- 105 beats of a click track landed within 2.8 ms of the predicted time. The limit is 20 ms.
- At natural speed, prepared audio closely matches the original (correlation 0.96, about 5 ms apart), so switching back needs a small alignment step and a short crossfade.
- The library's own `schedule()` cannot hold several future changes. Task 3 adds a `setTimeMap()` method that can.

## Global Constraints

- Current desktop Chrome only.
- Licence is GPL-3.0-or-later. Credit Mixxx, and keep signalsmith-stretch's MIT notice.
- **Music files are never committed.** `.gitignore` covers audio formats and `.superpowers/` before the first commit.
- Songs never leave the computer. No uploads, analytics or outside requests.
- Transitions are scheduled on the audio clock, never on screen timers.
- Half and double tempos count as equal. Match up to an 8% gap; don't match above it.
- Pitch stays unchanged when tempo changes.
- Glide lasts 30 seconds and starts when song A is silent.
- Beats stay within 20 ms through a transition.
- Text on screen uses no DJ jargon.

## Review Focus

1. **Song A is nearly over at the chosen exit bar:** shorten to the whole bars that fit; if none fit, say so. (Task 2)
2. **Song B ends before the glide does:** play to its end without an error or a jump. (Task 4)
3. **Mono file:** plays from both speakers. (Task 3)
4. **Files with different sample rates (44.1 and 48 kHz):** beats still line up. (Task 4)
5. **An unsupported or broken file:** a clear message naming the file, with the other song kept. (Task 6)

## File Structure

| File | Responsibility |
|---|---|
| `src/audio/tempo.ts` | Tempo matching and bar arithmetic |
| `src/audio/curve.ts` | Song position over time through hold and glide |
| `src/audio/plan.ts` | Turns two songs and choices into a `MixPlan` |
| `src/audio/prepare.ts` | Renders stretched audio and finds the join with the original |
| `src/audio/play.ts` | Schedules a prepared mix |
| `src/audio/stalls.ts` | Counts playback interruptions |
| `src/analysis/grid.ts` | Finds tempo and beat position |
| `src/analysis/level.ts` | Simple loudness matching |
| `src/vendor/signalsmith-stretch.mjs`, `.d.mts` | Patched library and its types |
| `src/main.ts`, `index.html`, `src/style.css` | The test page |
| `tests/unit/*.test.ts` | Vitest, pure functions |
| `tests/browser/*.spec.ts`, `harness.html`, `harness.ts` | Playwright, real Chrome audio |

---

### Task 1: Project setup and tempo matching

**Files:**
- Create: `.gitignore`, `LICENSE`, `README.md`, `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/audio/tempo.ts`
- Test: `tests/unit/tempo.test.ts`

**Interfaces:**
- Produces:
  - `interface Grid { bpm: number; firstBar: number }` (`firstBar` in seconds; bars are 4 beats)
  - `matchTempo(from: number, to: number): { rate: number; gap: number; matched: boolean }` where `rate` is the speed applied to the incoming song
  - `barLength(grid: Grid): number`
  - `barTime(grid: Grid, bar: number): number` (bar 1 is at `firstBar`)
  - `nearestBar(grid: Grid, seconds: number): number`

- [ ] **Step 1: Create `.gitignore` and run `git init -b main`**

`.gitignore` contains `node_modules/`, `dist/`, `test-results/`, `playwright-report/`, `.superpowers/`, `*.mp3`, `*.m4a`, `*.aac`, `*.wav`, `*.flac`.

Run: `git status --short`
Expected: neither song and no `.superpowers/` is listed.

The repository will be public, and every commit shows its author's email. Before the first commit, ask the user which name and email to use, suggesting GitHub's private `noreply` address, and set them for this repository only.

- [ ] **Step 2: Set up the project**

Exact dev dependencies: `vite@8.4.6`, `vitest@5.1.2`, `typescript@7.1.2`, `@playwright/test@1.66.1`. No runtime dependencies. Scripts: `dev`, `build` (`tsc --noEmit && vite build`), `test` (`vitest run`), `test:browser` (`playwright test`). TypeScript is `strict`. Vite's `base` is `'./'` so the page works from a GitHub Pages subfolder. `LICENSE` is the GPL-3.0 text. `README.md` says what the app is, how to run it, and credits Mixxx and Signalsmith Stretch.

- [ ] **Step 3: Write the failing tests**

```ts
test('slows a faster song to match', () => {
  const m = matchTempo(120, 125);
  expect(m.rate).toBeCloseTo(0.96, 5);
  expect(m.matched).toBe(true);
});
test.each([[85, 170], [170, 85]])('treats %d and %d as equal', (a, b) => {
  expect(matchTempo(a, b)).toEqual({ rate: 1, gap: 0, matched: true });
});
test('combines half tempo with a small stretch', () => {
  expect(matchTempo(85, 174).rate).toBeCloseTo(170 / 174, 5);
});
test('matches at 8% and refuses above it', () => {
  expect(matchTempo(108, 100).matched).toBe(true);
  expect(matchTempo(109, 100).matched).toBe(false);
});
test('bar arithmetic', () => {
  const g = { bpm: 120, firstBar: 0.5 };
  expect(barLength(g)).toBe(2);
  expect(barTime(g, 1)).toBe(0.5);
  expect(barTime(g, 9)).toBe(16.5);
  expect(nearestBar(g, 16.9)).toBe(9);
});
```

- [ ] **Step 4: Run `npm test`.** Expected: FAIL, `tempo.ts` not found.
- [ ] **Step 5: Implement `src/audio/tempo.ts`.** Compare `to` × 0.5, 1 and 2 and keep the rate closest to 1. `gap` is `|rate - 1|`; `matched` is `gap <= 0.08` with a `1e-9` tolerance.
- [ ] **Step 6: Run `npm test`.** Expected: PASS.
- [ ] **Step 7: Commit** as `set up project and tempo matching`.

---

### Task 2: Glide curve and mix plan

**Files:**
- Create: `src/audio/curve.ts`, `src/audio/plan.ts`
- Test: `tests/unit/curve.test.ts`, `tests/unit/plan.test.ts`

**Interfaces:**
- Consumes: Task 1's functions
- Produces:
  - `interface Curve { rate: number; hold: number; glide: number }`
  - `positionAt(c: Curve, t: number): number`: seconds of song played after `t` seconds
  - `timeAt(c: Curve, position: number): number`: its inverse
  - `interface Segment { output: number; input: number; rate: number }`
  - `segments(c: Curve, songStart: number): Segment[]`
  - `interface MixPlan { bars: number; overlap: number; leaveA: number; startB: number; curve: Curve; renderSeconds: number; joinsOriginal: boolean }`
  - `planMix(a: { grid: Grid; duration: number }, b: { grid: Grid; duration: number }, choice: { leaveBar: number; startBar: number; bars: number }): MixPlan`

- [ ] **Step 1: Write the failing curve tests**

```ts
const c = { rate: 0.95, hold: 16, glide: 30 };
test('holds, then glides to natural speed', () => {
  expect(positionAt(c, 16)).toBeCloseTo(15.2, 6);
  expect(positionAt(c, 46)).toBeCloseTo(15.2 + 29.25, 6);
  expect(positionAt(c, 50) - positionAt(c, 49)).toBeCloseTo(1, 6);
});
test('timeAt undoes positionAt', () => {
  for (const t of [0, 5, 16, 30, 46, 60]) expect(timeAt(c, positionAt(c, t))).toBeCloseTo(t, 6);
});
test('segments join without jumps', () => {
  const s = segments(c, 12);
  expect(s[0]).toEqual({ output: 0, input: 12, rate: 0.95 });
  expect(s.at(-1)!.rate).toBe(1);
  for (let i = 1; i < s.length; i++) {
    const p = s[i - 1];
    expect(s[i].input).toBeCloseTo(p.input + (s[i].output - p.output) * p.rate, 6);
  }
});
```

- [ ] **Step 2: Write the failing plan tests**

```ts
const a = { grid: { bpm: 120, firstBar: 0 }, duration: 200 };
const b = { grid: { bpm: 125, firstBar: 1 }, duration: 200 };
test('plans an 8 bar blend', () => {
  const p = planMix(a, b, { leaveBar: 81, startBar: 5, bars: 8 });
  expect(p.leaveA).toBe(160);
  expect(p.overlap).toBe(16);
  expect(p.startB).toBeCloseTo(8.68, 6);
  expect(p.curve).toEqual({ rate: 0.96, hold: 16, glide: 30 });
  expect(p.joinsOriginal).toBe(true);
});
test('shortens to the whole bars left in song A', () => {
  expect(planMix(a, b, { leaveBar: 98, startBar: 1, bars: 8 }).bars).toBe(3);
});
test('refuses when no whole bar is left', () => {
  expect(() => planMix(a, b, { leaveBar: 101, startBar: 1, bars: 8 }))
    .toThrow('The first song is too close to its end');
});
test('refuses tempos that are too far apart', () => {
  expect(() => planMix(a, { ...b, grid: { bpm: 100, firstBar: 0 } }, { leaveBar: 1, startBar: 1, bars: 8 }))
    .toThrow('These songs are too far apart in tempo to match');
});
test('does not rejoin the original when song B ends first', () => {
  const p = planMix(a, { ...b, duration: 30 }, { leaveBar: 81, startBar: 1, bars: 8 });
  expect(p.joinsOriginal).toBe(false);
  expect(p.renderSeconds).toBeCloseTo(timeAt(p.curve, 29), 6);
});
```

- [ ] **Step 3: Run `npm test`.** Expected: FAIL, modules not found.
- [ ] **Step 4: Implement `curve.ts`.** Speed rises linearly from `rate` to 1 during the glide, so during it `position = hold*rate + u*rate + (1-rate)*u*u/(2*glide)` with `u = t - hold`. `segments` uses 0.1 s steps during the glide, each one's rate being the average over its step.
- [ ] **Step 5: Implement `plan.ts`.** `overlap` is `bars` of song A. `renderSeconds` is `hold + glide + 1`, or the time song B ends if that comes sooner, in which case `joinsOriginal` is false.
- [ ] **Step 6: Run `npm test`.** Expected: PASS.
- [ ] **Step 7: Commit** as `add glide curve and mix planning`.

---

### Task 3: Prepare stretched audio

**Files:**
- Create: `src/vendor/signalsmith-stretch.mjs`, `src/vendor/signalsmith-stretch.d.mts`, `src/audio/prepare.ts`, `playwright.config.ts`, `tests/browser/harness.html`, `tests/browser/harness.ts`
- Test: `tests/browser/prepare.spec.ts`

**Interfaces:**
- Consumes: `MixPlan`, `segments`, `timeAt`
- Produces:
  - `interface Prepared { audio: AudioBuffer; joinOffset: number }`. `joinOffset` is the correction in seconds to add to the original's position so it lines up with the prepared audio.
  - `prepareIncoming(song: AudioBuffer, plan: MixPlan): Promise<Prepared>`
  - Harness helpers on `window.h`: `clicks(bpm, seconds, firstBeat, sampleRate, channels)` returning an `AudioBuffer`, and `clickTimes(buffer, expected: number[])` returning the measured time nearest each expected time

- [ ] **Step 1: Vendor the library.** Get `SignalsmithStretch.mjs` from `signalsmith-stretch@1.3.2`. Put its MIT licence notice, author (Geraint Luff) and a note of the change at the top. In `remoteMethods`, beside `dropBuffers`, add:

```js
setTimeMap: segments => {
	this.timeMap = segments;
	return segments.length;
},
```

- [ ] **Step 2: Set up Playwright** with `channel: 'chrome'` (the bundled Chromium can't decode AAC), Vite's dev server as `webServer`, and autoplay allowed. `clicks` generates short decaying tones. `clickTimes` finds the loudest 1 ms window within 80 ms of each expected time, calibrated against the same measurement on an unstretched click.

- [ ] **Step 3: Write the failing tests**
  - `beats land within 20 ms while stretched and gliding`: 60 s of clicks at 125 BPM, `rate` 0.96, `hold` 16, `glide` 30. Every measured beat is within 0.020 s of `timeAt(curve, beat - startB)`.
  - `pitch does not change`: a 440 Hz sine at `rate` 0.93 has its strongest frequency within 2 Hz of 440.
  - `mono songs fill both channels`: a one-channel input gives two channels, each with RMS above 0.01.
  - `joins the original closely`: with clicks plus a 220 Hz tone, the correlation between the prepared audio and the original shifted by `joinOffset`, over 0.4 s at the join, is above 0.9.

- [ ] **Step 4: Run `npm run test:browser`.** Expected: FAIL, `prepare.ts` not found.
- [ ] **Step 5: Implement `prepare.ts`.** Use an `OfflineAudioContext` with 2 channels at the song's own sample rate and a stretch node with `numberOfInputs: 0`. Pass *copies* of only the part of the song needed, because `addBuffers` can take ownership of the memory. Await `setTimeMap` before rendering, supplying every field from the library's default time map. When `joinsOriginal`, search ±15 ms for the shift with the highest correlation at `hold + glide + 0.5`. Otherwise `joinOffset` is 0.
- [ ] **Step 6: Run `npm run test:browser`.** Expected: PASS.
- [ ] **Step 7: Commit** as `prepare tempo-matched audio ahead of time`.

---

### Task 4: Play the mix

**Files:**
- Create: `src/audio/play.ts`, `src/audio/stalls.ts`
- Test: `tests/unit/fade.test.ts`, `tests/unit/stalls.test.ts`, `tests/browser/play.spec.ts`

**Interfaces:**
- Consumes: `MixPlan`, `Prepared`
- Produces:
  - `interface Track { buffer: AudioBuffer; gain: number }`
  - `fadeGains(p: number): [number, number]`
  - `scheduleMix(ctx: BaseAudioContext, out: AudioNode, a: Track, b: Track, plan: MixPlan, prepared: Prepared, opts: { when: number; leadIn: number }): { mixAt: number; endsAt: number; stop(): void }`. Song A starts `leadIn` seconds before its leave point.
  - `class StallCounter { sample(wallMs: number, audioSeconds: number): void; readonly count: number }`

- [ ] **Step 1: Write the failing unit tests**

```ts
test('fade keeps loudness steady', () => {
  expect(fadeGains(0)).toEqual([1, 0]);
  expect(fadeGains(1)).toEqual([0, 1]);
  for (const p of [0.1, 0.5, 0.8]) {
    const [a, b] = fadeGains(p);
    expect(a * a + b * b).toBeCloseTo(1, 6);
  }
});
test('counts a stall when audio falls behind real time', () => {
  const s = new StallCounter();
  s.sample(0, 0); s.sample(250, 0.25); s.sample(500, 0.5);
  s.sample(750, 0.65); s.sample(1000, 0.9);
  expect(s.count).toBe(1);
});
```

- [ ] **Step 2: Write the failing browser tests,** rendering `scheduleMix` through an `OfflineAudioContext` at 48 kHz
  - `both songs' beats stay in step`: song A is 120 BPM clicks at 48 kHz and song B is 125 BPM clicks at 44.1 kHz. Render each alone by setting the other's gain to 0. Through the overlap, matching beats are within 0.020 s.
  - `no silence or jump at the join`: with a steady tone as song B, the level in every 20 ms window from 1 s before the join to 1 s after stays within 1.5 dB of its average.
  - `song B ending early plays to its end`: for a 30 s song B, rendering succeeds and output after `endsAt` is silent.

- [ ] **Step 3: Run `npm test` and `npm run test:browser`.** Expected: FAIL, modules not found.
- [ ] **Step 4: Implement `play.ts`.** `fadeGains` is Mixxx's constant-power crossfade at its default setting: `[1-p, p]` divided by `hypot(1-p, p)`. Credit `src/engine/enginexfader.cpp`. Apply it with `setValueCurveAtTime`. Rejoin the original at `hold + glide + 0.5` with a 60 ms linear crossfade.
- [ ] **Step 5: Implement `stalls.ts`.** Count a stall when audio falls more than 30 ms further behind the wall clock between two samples.
- [ ] **Step 6: Run both test commands.** Expected: PASS.
- [ ] **Step 7: Commit** as `play a tempo-matched blend with glide`.

---

### Task 5: Find tempo, beats and level

This is only good enough for the sound test. Stage 2 replaces it with the Queen Mary analysis used by Mixxx.

**Files:**
- Create: `src/analysis/grid.ts`, `src/analysis/level.ts`
- Test: `tests/unit/grid.test.ts`, `tests/unit/level.test.ts`

**Interfaces:**
- Consumes: `Grid`
- Produces:
  - `findGrid(mono: Float32Array, sampleRate: number, from: number, to: number): Grid & { confidence: number }`. Reads only `from` to `to` seconds. `firstBar` is the earliest beat at or after 0, extended backwards from that stretch. `confidence` runs from 0 to 1.
  - `matchGain(mono: Float32Array): number`, bringing average level to -14 dBFS, never above 2×, or 1 for silence

- [ ] **Step 1: Write the failing tests** using generated drum-like noise bursts
  - `finds tempo precisely`: 90 s at 87.3 BPM gives a value within 0.03 BPM of 87.3 or 174.6.
  - `finds beat position`: the first burst at 0.37 s puts some beat within 10 ms of 0.37.
  - `extends the grid back through a quiet intro`: 30 s of silence before the beat, reading 40 to 90 s, still predicts beats within 20 ms at 35 s.
  - `is unsure about noise`: steady random noise has lower `confidence` than half that of the drum bursts.
  - `level`: a tone at -8 dBFS RMS gives a gain of about 0.5 (±0.02); silence gives 1.

- [ ] **Step 2: Run `npm test`.** Expected: FAIL, modules not found.
- [ ] **Step 3: Implement `grid.ts`.** Build an onset curve from rises in low, middle and high band energy at about 5 ms steps. Find candidate tempos from 70 to 180 BPM by autocorrelation, then refine tempo and phase together by maximizing the onset curve summed at beat positions, in 0.01 BPM steps.
- [ ] **Step 4: Implement `level.ts`.**
- [ ] **Step 5: Run `npm test`.** Expected: PASS.
- [ ] **Step 6: Commit** as `find tempo, beats and level for the sound test`.

---

### Task 6: The test page

**Files:**
- Create: `src/main.ts`, `src/style.css`
- Modify: `index.html`
- Test: `tests/browser/page.spec.ts`

**Interfaces:**
- Consumes: everything above

```
 Sound test
 First song   [Choose file]  Nadia              85.02 BPM  [½] [×2]
              Leave at bar [ 61 ]               Bar line [◀ beat] [beat ▶]
 Second song  [Choose file]  Jiya Lage Na       85.00 BPM  [½] [×2]
              Start at bar [ 1 ]                Bar line [◀ beat] [beat ▶]
 Length [8 bars]          Second song: slowed 0.1%, prepared in 1.2 s
 [Play the transition]  [Repeat for 30 minutes]  [Stop]
 Now: blending          Interruptions: 0          Time: 02:14
```

- [ ] **Step 1: Write the failing tests** with generated WAV files
  - `plays a transition`: choosing two files and pressing Play shows `Playing first song`, then `Blending`, then `Returning to natural speed`.
  - `names a file it can't read`: choosing a text file renamed `broken.mp3` shows `Can't play broken.mp3`, and the other song stays loaded.
  - `explains tempos too far apart`: 100 and 125 BPM shows `These songs are too far apart in tempo to match`, and Play is disabled.
  - `pressing Play twice doesn't double the sound`: only one mix is active; the first is stopped.

- [ ] **Step 2: Run `npm run test:browser`.** Expected: FAIL.
- [ ] **Step 3: Build the page.** Decode with the page's `AudioContext`, so everything shares one sample rate. Analyze from 25% to 75% of each song. Changing any setting prepares the audio again. Play starts 10 s before the leave point. Send sound through each song's gain and then a `DynamicsCompressorNode` as a safety limit. Take the look from the approved mockup's colours.
- [ ] **Step 4: Add Repeat.** Alternate A into B and B into A for 30 minutes, always scheduling the next mix at least 20 s ahead on the audio clock. Feed `StallCounter` every 250 ms and display its count.
- [ ] **Step 5: Run `npm test`, `npm run test:browser` and `npm run build`.** Expected: all PASS, and the build creates `dist/`.
- [ ] **Step 6: Commit** as `add sound test page`.

---

### Task 7: Listen, then try it on the Mac

**Files:**
- Create: `.github/workflows/pages.yml`, `docs/sound-test-results.md`

- [ ] **Step 1: Try the user's two songs** on the PC. Mix Nadia into Jiya Lage Na and the reverse. Record detected tempos, preparation time and any corrections needed in `docs/sound-test-results.md`.
- [ ] **Step 2: The user listens on the PC.** Ask whether the beats sound together, whether the glide is noticeable, and whether the sound quality is good. This also needs a pair with a 4 to 6% tempo gap, because the first two songs barely need stretching.
- [ ] **Step 3: Add the GitHub Pages workflow.** On a push to `main`: `npm ci`, `npm test`, `npm run build`, publish `dist/`. Commit as `publish to GitHub Pages`.
- [ ] **Step 4: Ask before publishing.** The user creates a public GitHub repository and turns on Pages with GitHub Actions as the source. Before pushing, run `git ls-files` and confirm it lists no audio files. Push only after the user says yes.
- [ ] **Step 5: Run on the friend's Mac.** Open the link in Chrome, choose the songs, listen to one transition, then run Repeat for 30 minutes. Record the Mac's model, preparation time, interruptions and impressions.
- [ ] **Step 6: Decide.** Go on to stage 2 only if there were no audible dropouts in 30 minutes, the 20 ms tests pass, and the user is happy with the glide. Otherwise record what failed and revisit the design.
- [ ] **Step 7: Commit** as `record sound test results`.
