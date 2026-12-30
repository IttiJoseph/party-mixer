/** The transition test page: two songs, where and how they meet, and a button to hear it. */
import './main.css';
import { pickLeave, pickStart, reasonAt, type Reason } from '../../analysis/points';
import { firstStrongBar, loudness } from '../../analysis/shape';
import type { Curve } from '../../audio/curve';
import { GLIDE_SECONDS, planMix, type MixPlan } from '../../audio/plan';
import { scheduleMix, type Style as AnyStyle } from '../../audio/play';
import { prepareIncoming, type Prepared } from '../../audio/prepare';
import { barLength, barTime, matchTempo, nearestBar, type Grid } from '../../audio/tempo';
import { UNSURE, firstBarInside, mixDown, readSong, type Song } from '../../song';
import { CLOSE, WHOLE, drawLane, secondsPerPixel, type Lane } from './wave';

/** Loaded at the start if they are in the project's `songs` folder. They are never published. */
const DEFAULT_SONGS = import.meta.env.DEV
  ? ['06. Nadia.mp3', '01 Ram Sampath - Jiya Lage Na (Hellkitty Jungle Edit).m4a']
  : [];
/** Listening starts this long before the mix, and goes on this long after the last change. */
const LEAD_IN = 10;
const AFTER = 10;
/** After a shift made while listening, the music picks up this long before the mix. */
const AGAIN = 3;
const FADE_OUT = 1.5;
const START_DELAY = 0.1;
/** Preparing in advance waits until the settings have been left alone for this long. */
const SETTLE_MS = 300;
const MIN_BPM = 35;
const MAX_BPM = 360;
/** A speed change smaller than this can't be heard. */
const SAME_SPEED = 0.003;

/** Every style here matches the songs' speeds where it can. The main app also has one that never does. */
type Style = Exclude<AnyStyle, 'fade'>;

const STYLES: Record<Style, { name: string; about: string; out: string; in: string; overlaps: boolean }> = {
  blend: {
    name: 'Smooth blend',
    about: 'One song fades out while the other fades in.',
    out: 'M2 4C20 4 28 20 46 20',
    in: 'M2 20C20 20 28 4 46 4',
    overlaps: true,
  },
  bass: {
    name: 'Bass swap',
    about: 'Both songs play, then the bass switches from one to the other.',
    out: 'M2 5H24V19H46',
    in: 'M2 19H24V5H46',
    overlaps: true,
  },
  echo: {
    name: 'Echo out',
    about: 'The first song stops and trails off in echoes while the second comes in.',
    out: 'M4 20V4M12 20V8M20 20V12M28 20V16',
    in: 'M26 20L34 4H46',
    overlaps: false,
  },
  sweep: {
    name: 'Filter sweep',
    about: 'The first song thins out while the second opens up.',
    out: 'M2 6H16Q30 6 38 20',
    in: 'M10 20Q18 6 32 6H46',
    overlaps: true,
  },
  cut: {
    name: 'Quick cut',
    about: 'Switches straight over, right on the beat.',
    out: 'M2 5H23V20',
    in: 'M25 20V5H46',
    overlaps: false,
  },
};

interface Loaded extends Song {
  title: string;
  levels: Float32Array;
  /** The tempo and bar lines as found, before any correction. */
  found: Grid;
}

function find<T extends Element = HTMLElement>(selector: string, within: ParentNode = document): T {
  return within.querySelector<T>(selector)!;
}

const slots = ['.slot.first', '.slot.second'].map((selector) => {
  const slot = find(selector);
  return {
    name: find('.name', slot),
    warning: find('.warning', slot),
    facts: find('.facts', slot),
    choose: find('.choose', slot),
    file: find<HTMLInputElement>('input', slot),
  };
});
const canvases = [find<HTMLCanvasElement>('#wave-first'), find<HTMLCanvasElement>('#wave-second')];
const closeUps = [find<HTMLCanvasElement>('#close-first'), find<HTMLCanvasElement>('#close-second')];
const listenButtons = document.querySelectorAll<HTMLButtonElement>('.listen-button');
const beats = find<HTMLDialogElement>('#beats');
const swapButton = find<HTMLButtonElement>('#swap');
const state = find('#state');
const colours = ['--first', '--second'].map((name) => getComputedStyle(document.documentElement).getPropertyValue(name));

const context = new AudioContext();
/** A safety limit, for when the two songs add up to more than the speakers can take. */
const limiter = new DynamicsCompressorNode(context, { threshold: -3, knee: 0, ratio: 20, attack: 0.003, release: 0.25 });
limiter.connect(context.destination);

let songs: (Loaded | undefined)[] = [undefined, undefined];
/** Goes up when a slot is given a file, to drop the reading of one that has since been replaced. */
const loads = [0, 0];
const reading = [false, false];

let style: Style = 'blend';
let bars = 8;
/** The bar the first song leaves at, and the one the second song comes in at. */
const points = { leave: 1, start: 1 };

/** The last preparation asked for. It is kept, so that listening twice prepares once. */
let latest: { song: Loaded; key: string; prepared: Promise<Prepared> } | undefined;
let settle: number | undefined;

/** Goes up whenever the music is stopped, so that a start still in progress gives up. */
let runs = 0;
let playing: { mixAt: number; endsAt: number; plan: MixPlan; stop(): void } | undefined;
let gettingReady = false;

const pair = () => (songs[0] && songs[1] ? ([songs[0], songs[1]] as const) : undefined);
/** A quick cut has no length of its own. One bar is kept at the first song's speed. */
const chosenBars = () => (style === 'cut' ? 1 : bars);

async function load(slot: number, data: Blob, file: string): Promise<void> {
  const turn = ++loads[slot];
  stop();
  reading[slot] = true;
  slots[slot].warning.textContent = '';
  show();
  let song: Loaded | undefined;
  try {
    const read = await readSong(context, data, file);
    const levels = loudness(mixDown(read.buffer), read.buffer.sampleRate);
    song = { ...read, title: title(file), levels, found: { ...read.grid } };
  } catch {
    // The slot keeps the song it had.
  }
  if (turn !== loads[slot]) return;
  reading[slot] = false;
  if (song) {
    songs[slot] = song;
    choose();
  } else {
    slots[slot].warning.textContent = `Can't play ${file}`;
  }
  changed();
}

/** A file's name without its ending or a track number such as "06." or "01". */
function title(file: string): string {
  return file.replace(/\.[^.]*$/, '').replace(/^(\d{1,2}\.|0\d) +(?=.)/, '');
}

const WHY: Record<Reason, string> = {
  phrase: 'A bar starts here, and probably a new phrase.',
  bar: 'A bar starts here.',
  unsure: 'Not sure that a bar starts here. Listen closely.',
};

/** What is known about a bar. Nothing, once the bar lines have been moved by hand. */
function known(song: Loaded, bar: number): Reason {
  const { grid, found } = song;
  return grid.bpm === found.bpm && grid.firstBar === found.firstBar ? reasonAt(song, bar) : 'unsure';
}

/** Picks the meeting points, style and length for the two songs. */
function choose(): void {
  const both = pair();
  if (!both) return;
  const [a, b] = both;
  const start = pickStart(b, firstStrongBar(b.levels, b.grid, firstBarInside(b.grid)));
  const fits = matchTempo(a.grid.bpm, b.grid.bpm).matched && a.confidence > 0 && b.confidence > 0;
  const leave = pickLeave(a, fits ? 8 : 2);
  // If it isn't known where bars start, the songs may not line up, so they are together for less time.
  const sure = leave.reason !== 'unsure' && start.reason !== 'unsure';
  style = fits ? 'blend' : 'echo';
  bars = !fits ? 2 : sure ? 8 : 4;
  points.leave = inside(a, leave.bar);
  points.start = inside(b, start.bar);
}

/** The number of the last whole bar in the song. */
function lastBar({ grid, duration }: Song): number {
  return Math.floor((duration - grid.firstBar) / barLength(grid) + 1e-9);
}

/** The nearest whole bar that lies within the song. */
function inside(song: Song, bar: number): number {
  return Math.max(firstBarInside(song.grid), Math.min(bar, lastBar(song)));
}

/** The mix as chosen, or the reason there is none. */
function plan(a: Song, b: Song): MixPlan | string {
  const choice = { leaveBar: points.leave, startBar: points.start, bars: chosenBars() };
  try {
    return planMix(a, b, choice, { mustMatch: STYLES[style].overlaps });
  } catch (error) {
    const { message } = error as Error;
    return matchTempo(a.grid.bpm, b.grid.bpm).matched ? message : `${message}. Try Echo out or Quick cut.`;
  }
}

/** Gets the second song ready, unless it already is or is on its way. */
function prepare(song: Loaded, mix: MixPlan): Promise<Prepared> {
  const key = JSON.stringify([mix.startB, mix.curve, mix.renderSeconds]);
  if (latest?.song === song && latest.key === key) return latest.prepared;
  // One at a time: side by side they only slow each other down.
  const before = latest?.prepared.catch(() => {}) ?? Promise.resolve();
  const entry = { song, key, prepared: before.then(() => prepareIncoming(song.buffer, mix)) };
  latest = entry;
  entry.prepared.catch((error) => {
    console.error(error);
    if (latest === entry) latest = undefined;
  });
  return entry.prepared;
}

/** Stops the music and brings the page up to date. */
function changed(): void {
  stop();
  show();
  window.clearTimeout(settle);
  settle = window.setTimeout(() => {
    const both = pair();
    const mix = both && plan(...both);
    if (typeof mix === 'object') prepare(both![1], mix).catch(() => {});
  }, SETTLE_MS);
}

async function listen(lead = LEAD_IN): Promise<void> {
  const both = pair();
  const mix = both && plan(...both);
  if (!both || typeof mix !== 'object') return;
  const run = runs;
  gettingReady = true;
  show();
  let prepared: Prepared;
  try {
    [prepared] = await Promise.all([prepare(both[1], mix), context.resume()]);
  } catch {
    if (run !== runs) return;
    stop();
    show();
    state.textContent = "Couldn't get the second song ready. Try again.";
    return;
  }
  if (run !== runs) return;
  gettingReady = false;

  const [a, b] = both;
  const volume = new GainNode(context);
  volume.connect(limiter);
  const leadIn = Math.min(lead, mix.leaveA);
  const timing = { when: context.currentTime + START_DELAY, leadIn };
  const scheduled = scheduleMix(context, volume, a, b, mix, prepared, timing, style);
  const { rate, hold, glide } = mix.curve;
  const settled = hold + (sameSpeed(rate) ? 0 : glide) + AFTER;
  const endsAt = Math.min(scheduled.mixAt + settled, scheduled.endsAt);
  volume.gain.setValueAtTime(1, Math.max(endsAt - FADE_OUT, scheduled.mixAt));
  volume.gain.linearRampToValueAtTime(0, endsAt);
  playing = {
    mixAt: scheduled.mixAt,
    endsAt,
    plan: mix,
    stop() {
      scheduled.stop();
      volume.disconnect();
    },
  };
  show();
  requestAnimationFrame(follow);
}

function stop(): void {
  runs++;
  gettingReady = false;
  playing?.stop();
  playing = undefined;
}

/** Keeps the page in step with the music. */
function follow(): void {
  if (!playing) return;
  if (context.currentTime >= playing.endsAt) {
    stop();
    show();
    return;
  }
  showMoment();
  draw();
  requestAnimationFrame(follow);
}

const sameSpeed = (rate: number) => Math.abs(rate - 1) < SAME_SPEED;
const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

function setText(element: Element, text: string): void {
  // Setting the same text again would have it read out again.
  if (element.textContent !== text) element.textContent = text;
}

function show(): void {
  slots.forEach((slot, i) => {
    const song = songs[i];
    setText(slot.name, reading[i] ? 'Reading…' : song ? song.title : 'No song yet');
    setText(slot.facts, song && !reading[i] ? `${tempo(song)}, ${clock(song.duration)}` : '');
    setText(slot.choose, song ? 'Change file' : 'Choose file');
    if (song && !reading[i] && !slot.warning.textContent?.startsWith("Can't")) {
      setText(
        slot.warning,
        song.confidence >= UNSURE ? '' : song.confidence > 0 ? 'Not sure about the beat. Listen closely.' : "Couldn't find a beat",
      );
    }
  });

  const both = pair();
  const busy = reading.includes(true);
  swapButton.disabled = !both || busy;
  find('#empty').hidden = both !== undefined || busy;
  find('#mix').hidden = !both || busy;
  if (!both || busy) return;

  const [a, b] = both;
  const mix = plan(a, b);
  find('#leave').textContent = `${clock(barTime(a.grid, points.leave))} (bar ${points.leave})`;
  find('#start').textContent = `${clock(barTime(b.grid, points.start))} (bar ${points.start})`;
  setText(find('#leave-why'), WHY[known(a, points.leave)]);
  setText(find('#start-why'), WHY[known(b, points.start)]);
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-style]')) {
    button.setAttribute('aria-pressed', String(button.dataset.style === style));
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-bars]')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.bars) === bars));
  }
  find('#about').textContent = STYLES[style].about;
  find('#lengths').hidden = style === 'cut';
  find('#seconds').textContent = `about ${Math.max(1, Math.round(bars * barLength(a.grid)))} seconds`;
  document.querySelectorAll('.shifted').forEach((element, i) => setText(element, describeShift(both[i])));
  document.querySelectorAll('.tempo').forEach((element, i) => (element.textContent = `(${tempo(both[i])})`));
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-factor]')) {
    const bpm = both[Number(button.dataset.song)].grid.bpm * Number(button.dataset.factor);
    button.disabled = bpm < MIN_BPM || bpm > MAX_BPM;
  }

  for (const button of listenButtons) {
    button.disabled = typeof mix === 'string';
    setText(button, playing || gettingReady ? '■ Stop' : '▶ Listen');
  }
  if (playing) showMoment();
  else setText(state, gettingReady ? 'Getting ready…' : typeof mix === 'string' ? mix : describe(mix, a, b));
  draw();
}

function describeShift({ grid, found }: Loaded): string {
  // Bar lines further into the song mean that its sound comes earlier against them.
  const seconds = grid.firstBar - found.firstBar;
  if (Math.abs(seconds) < 0.001) return 'Not shifted';
  return `Shifted ${Math.abs(seconds).toFixed(2)} s ${seconds > 0 ? 'earlier' : 'later'}`;
}

const tempo = ({ grid, confidence }: Song) => (confidence > 0 ? `${Math.round(grid.bpm)} BPM` : 'No tempo');

/** What will happen, in a sentence or two. */
function describe({ bars: fitted, curve: { rate } }: MixPlan, a: Song, b: Song): string {
  const percent = Math.max(1, Math.round(Math.abs(rate - 1) * 100));
  const speed = !matchTempo(a.grid.bpm, b.grid.bpm).matched
    ? 'Their speeds are too far apart to match, so each song keeps its own.'
    : sameSpeed(rate)
      ? 'Both songs already run at the same speed.'
      : `The second song is ${rate < 1 ? 'slowed down' : 'sped up'} ${percent}% to match, then returns to normal.`;
  if (fitted >= chosenBars()) return speed;
  return `${speed} Shortened to ${fitted} ${fitted === 1 ? 'bar' : 'bars'}, because the first song ends.`;
}

/** How far into the mix the sound now leaving the speakers is. The audio clock runs ahead of it. */
function heardAt(): number | undefined {
  return playing && context.currentTime - context.outputLatency - playing.mixAt;
}

function showMoment(): void {
  const { plan: mix } = playing!;
  const t = heardAt()!;
  const { rate, hold, glide } = mix.curve;
  const both = style === 'cut' ? 0 : hold;
  setText(
    state,
    t < 0
      ? 'First song'
      : t < both
        ? 'Both songs'
        : !sameSpeed(rate) && t < hold + glide
          ? 'Second song, returning to its normal speed'
          : 'Second song',
  );
}

function draw(): void {
  const both = pair();
  if (!both) return;
  const [a, b] = both;
  const mix = plan(a, b);
  const { rate, matched } = matchTempo(a.grid.bpm, b.grid.bpm);
  const planned = typeof mix === 'object' ? mix.bars : chosenBars();
  const hold = planned * barLength(a.grid);
  const curve: Curve = { rate: matched ? rate : 1, hold, glide: GLIDE_SECONDS };
  const layout = {
    scale: a.grid,
    overlap: style === 'cut' ? 0 : hold,
    playhead: heardAt(),
  };
  const lanes: Lane[] = [
    { ...a, at: barTime(a.grid, points.leave), colour: colours[0], side: 'before' },
    { ...b, at: barTime(b.grid, points.start), curve, colour: colours[1], side: 'after' },
  ];
  lanes.forEach((lane, i) => {
    drawLane(canvases[i], lane, layout, WHOLE);
    drawLane(closeUps[i], lane, layout, CLOSE);
  });
}

function setPoint(which: 'leave' | 'start', bar: number): void {
  const song = songs[which === 'leave' ? 0 : 1]!;
  const next = inside(song, bar);
  if (next === points[which]) return;
  points[which] = next;
  changed();
}

/** Changes a song's bar lines, keeping its point at the same moment as nearly as the new ones allow. */
function correct(slot: 0 | 1, change: (grid: Grid) => void): void {
  const song = songs[slot]!;
  const which = slot === 0 ? 'leave' : 'start';
  const moment = barTime(song.grid, points[which]);
  change(song.grid);
  points[which] = inside(song, nearestBar(song.grid, moment));
  changed();
}

/** Slides a song's sound against the beat lines, `later` seconds from where `firstBar` had it. */
function shift(slot: 0 | 1, later: number, firstBar = songs[slot]!.grid.firstBar): void {
  correct(slot, (grid) => (grid.firstBar = firstBar - later));
}

/** Makes a change, and if the music was playing starts it again just before the mix. */
function whileListening(change: () => void): void {
  const again = playing !== undefined || gettingReady;
  change();
  if (again) void listen(AGAIN);
}

for (const [key, { name, out, in: into }] of Object.entries(STYLES)) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.style = key;
  button.innerHTML = `<svg viewBox="0 0 48 24" aria-hidden="true"><path d="${out}"/><path d="${into}"/></svg>${name}`;
  button.addEventListener('click', () => {
    style = key as Style;
    changed();
  });
  find('#styles').append(button);
}

slots.forEach(({ file }, slot) => {
  file.addEventListener('change', () => {
    const chosen = file.files?.[0];
    // Left filled in, it would ignore the same file being chosen again.
    file.value = '';
    if (chosen) void load(slot, chosen, chosen.name);
  });
});

for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-point]')) {
  const which = button.dataset.point as 'leave' | 'start';
  button.addEventListener('click', () => setPoint(which, points[which] + Number(button.dataset.by)));
}
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-bars]')) {
  button.addEventListener('click', () => {
    bars = Number(button.dataset.bars);
    changed();
  });
}
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-nudge], [data-quarter]')) {
  const slot = Number(button.dataset.song) as 0 | 1;
  const { nudge, quarter } = button.dataset;
  button.addEventListener('click', () => {
    const later = nudge ? Number(nudge) : (Number(quarter) * 15) / songs[slot]!.grid.bpm;
    whileListening(() => shift(slot, later));
  });
}
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-factor]')) {
  button.addEventListener('click', () =>
    correct(Number(button.dataset.song) as 0 | 1, (grid) => (grid.bpm *= Number(button.dataset.factor))),
  );
}
find('#reset').addEventListener('click', () => {
  for (const song of songs) Object.assign(song!.grid, song!.found);
  choose();
  changed();
});
swapButton.addEventListener('click', () => {
  songs = [songs[1], songs[0]];
  for (const { warning } of slots) warning.textContent = '';
  choose();
  changed();
});
for (const button of listenButtons) {
  button.addEventListener('click', () => {
    // In the pop-up, only the moment the songs meet is of interest.
    if (!playing && !gettingReady) return void listen(beats.open ? AGAIN : LEAD_IN);
    stop();
    show();
  });
}
find('#open-beats').addEventListener('click', () => {
  beats.showModal();
  // There is nothing to draw on until it is open.
  draw();
});
find('#close-beats').addEventListener('click', () => beats.close());
find('#unshift').addEventListener('click', () => {
  whileListening(() => {
    for (const slot of [0, 1] as const) shift(slot, 0, songs[slot]!.found.firstBar);
  });
});

canvases.forEach((canvas) => {
  const which = canvas.dataset.point as 'leave' | 'start';
  let drag: { x: number; bar: number } | undefined;
  canvas.addEventListener('pointerdown', (event) => {
    drag = { x: event.clientX, bar: points[which] };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    const both = pair();
    if (!drag || !both) return;
    const [a, b] = both;
    const seconds = (event.clientX - drag.x) * secondsPerPixel(a.grid, canvas.clientWidth, WHOLE);
    const { rate, matched } = matchTempo(a.grid.bpm, b.grid.bpm);
    const moved = which === 'leave' ? seconds / barLength(a.grid) : (seconds * (matched ? rate : 1)) / barLength(b.grid);
    setPoint(which, drag.bar - Math.round(moved));
  });
  for (const end of ['pointerup', 'pointercancel']) canvas.addEventListener(end, () => (drag = undefined));
});
closeUps.forEach((canvas, i) => {
  const slot = i as 0 | 1;
  let drag: { x: number; firstBar: number; again: boolean } | undefined;
  canvas.addEventListener('pointerdown', (event) => {
    const again = playing !== undefined || gettingReady;
    drag = { x: event.clientX, firstBar: songs[slot]!.grid.firstBar, again };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    const both = pair();
    if (!drag || !both || event.clientX === drag.x) return;
    const [a, b] = both;
    const { rate, matched } = matchTempo(a.grid.bpm, b.grid.bpm);
    const seconds = (event.clientX - drag.x) * secondsPerPixel(a.grid, canvas.clientWidth, CLOSE);
    shift(slot, slot === 1 && matched ? seconds * rate : seconds, drag.firstBar);
  });
  for (const end of ['pointerup', 'pointercancel']) {
    canvas.addEventListener(end, () => {
      if (drag?.again && !playing) void listen(AGAIN);
      drag = undefined;
    });
  }
});
window.addEventListener('resize', draw);

async function loadDefault(slot: number, file: string): Promise<void> {
  const response = await fetch(`./songs/${encodeURIComponent(file)}`).catch(() => undefined);
  // The development server answers with a page when there is no such file.
  if (!response?.ok || response.headers.get('content-type')?.includes('html')) return;
  // By now a file may have been chosen by hand.
  if (loads[slot] === 0) await load(slot, await response.blob(), file);
}

show();
DEFAULT_SONGS.forEach((file, slot) => void loadDefault(slot, file));
