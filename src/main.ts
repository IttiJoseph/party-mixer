/** The sound test page: load two songs, pick where they meet, and listen to the blend. */
import './style.css';
import { findGrid } from './analysis/grid';
import { matchGain } from './analysis/level';
import { planMix, type MixPlan } from './audio/plan';
import { scheduleMix, type Track } from './audio/play';
import { prepareIncoming } from './audio/prepare';
import { Repeat, type Direction } from './audio/repeat';
import { StallCounter, UnderrunCounter, type PlaybackStats } from './audio/stalls';
import { barLength, barTime, nearestBar, type Grid } from './audio/tempo';

/** Play starts this long before the leave point. */
const LEAD_IN = 10;
/** Time to get a mix scheduled before it has to sound. */
const START_DELAY = 0.1;
const TICK_MS = 250;
/** Preparing waits until the settings have been left alone for this long. */
const SETTLE_MS = 300;
const UNSURE = 0.6;

interface Song extends Track {
  file: string;
  duration: number;
  grid: Grid;
  confidence: number;
}

/** What is being heard. Times are on the audio clock. */
interface Heard {
  plan: MixPlan;
  mixAt: number;
  /** Which of the two songs the blend leaves and which it enters. */
  from: 'first' | 'second';
  to: 'first' | 'second';
}

interface Player {
  /** Undefined once it has all been played. */
  heard(now: number): Heard | undefined;
  stop(): void;
}

function find<T extends Element = HTMLElement>(selector: string, within: ParentNode = document): T {
  return within.querySelector<T>(selector)!;
}

const panels = ['#first', '#second'].map((id) => {
  const panel = find(id);
  return {
    file: find<HTMLInputElement>('input[type="file"]', panel),
    name: find('.name', panel),
    bpm: find('.bpm', panel),
    bar: find<HTMLInputElement>('.bar', panel),
    warning: find('.warning', panel),
    buttons: [...panel.querySelectorAll('button')],
  };
});
const length = find<HTMLSelectElement>('#length');
const status = find('#status');
const message = find('#message');
const oneWay = find('#one-way');
const playButton = find<HTMLButtonElement>('#play');
const repeatButton = find<HTMLButtonElement>('#repeat');

const context = new AudioContext();
/** A safety limit, for when the two songs add up to more than the speakers can take. */
const limiter = new DynamicsCompressorNode(context, { threshold: -3, knee: 0, ratio: 20, attack: 0.003, release: 0.25 });
limiter.connect(context.destination);

const songs: (Song | undefined)[] = [undefined, undefined];
/** How many files each panel has been given, to drop the reading of one that has since been replaced. */
const loads = [0, 0];

/** Goes up with every change of settings. Work begun under an earlier number is thrown away. */
let settings = 0;
/** First song into second, once prepared. */
let forward: Direction | undefined;
/** Second song into first, which only Repeat uses. Prepared the first time it is wanted. */
let backward: (() => Promise<Direction>) | undefined;
/** Why there is no blend from the second song into the first, if there isn't. */
let backwardProblem = '';
/** Settles, without failing, once the last preparation asked for is over. */
let lastPreparation: Promise<unknown> = Promise.resolve();

/** Goes up whenever playback is stopped, so that a start still in progress gives up. */
let runs = 0;
let player: Player | undefined;
let timer: number | undefined;
let startedAt = 0;
/** True while Repeat is preparing audio in the background. */
let rehearsing = false;

async function load(slot: number, file: File): Promise<void> {
  const panel = panels[slot];
  const turn = ++loads[slot];
  songs[slot] = undefined;
  panel.name.textContent = 'Reading…';
  panel.bar.value = '';
  showSong(slot);
  void update();

  let buffer: AudioBuffer;
  try {
    buffer = await context.decodeAudioData(await file.arrayBuffer());
  } catch {
    if (turn !== loads[slot]) return;
    panel.name.textContent = 'No song yet';
    panel.warning.textContent = `Can't play ${file.name}`;
    return;
  }
  if (turn !== loads[slot]) return;

  const mono = mixDown(buffer);
  const { confidence, ...grid } = findGrid(mono, buffer.sampleRate, 0.25 * buffer.duration, 0.75 * buffer.duration);
  songs[slot] = { file: file.name, buffer, duration: buffer.duration, grid, confidence, gain: matchGain(mono) };
  panel.name.textContent = file.name.replace(/\.[^.]*$/, '');
  panel.bar.value = String(slot === 0 ? defaultLeaveBar(songs[slot]!) : 1);
  showSong(slot);
  void update();
}

function mixDown(buffer: AudioBuffer): Float32Array {
  const mono = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    buffer.getChannelData(c).forEach((sample, i) => (mono[i] += sample / buffer.numberOfChannels));
  }
  return mono;
}

/** The bar nearest three quarters of the way through. */
function defaultLeaveBar({ grid, duration }: Song): number {
  return Math.max(1, nearestBar(grid, 0.75 * duration));
}

/** Multiplies a song's tempo, renumbering the chosen bar so that it stays at the same moment. */
function changeTempo({ grid }: Song, bar: HTMLInputElement, factor: number): void {
  const time = barTime(grid, bar.valueAsNumber);
  grid.bpm *= factor;
  // An empty box has no moment to keep.
  if (!Number.isNaN(time)) bar.value = String(Math.max(1, nearestBar(grid, time)));
}

/** The number of the first bar that doesn't start before the song does. */
function firstBarInside(grid: Grid): number {
  // The tolerance matches planMix's, for a bar line that rounding has left just below 0.
  return Math.max(1, Math.ceil(1 - (grid.firstBar + 1e-9) / barLength(grid)));
}

function showSong(slot: number): void {
  const song = songs[slot];
  const panel = panels[slot];
  panel.bpm.textContent = song && song.confidence > 0 ? `${song.grid.bpm.toFixed(2)} BPM` : '';
  panel.bar.disabled = !song;
  for (const button of panel.buttons) button.disabled = !song;
  panel.warning.textContent = !song || song.confidence >= UNSURE
    ? ''
    : song.confidence === 0
      ? `Couldn't find a beat in ${song.file}`
      : `Not sure about the beat in ${song.file}. Listen closely.`;
}

/** Plans a blend, or says in words why there is none. */
function tryPlan(a: Song, b: Song, leaveBar: number, startBar: number, bars: number): MixPlan | string {
  if (!Number.isInteger(leaveBar) || !Number.isInteger(startBar)) return 'Choose a bar number';
  try {
    return planMix(a, b, { leaveBar, startBar, bars });
  } catch (error) {
    return (error as Error).message;
  }
}

/** Prepares one blend, after any preparation still going: side by side they only slow each other down. */
function prepare(a: Track, b: Track, plan: MixPlan): Promise<Direction> {
  const direction = lastPreparation.then(async () => ({ a, b, plan, prepared: await prepareIncoming(b.buffer, plan) }));
  lastPreparation = direction.catch(() => {});
  return direction;
}

/** Stops the music at once, and gets ready for the new settings once they have settled. */
async function update(): Promise<void> {
  const version = ++settings;
  stop();
  forward = backward = undefined;
  backwardProblem = '';
  playButton.disabled = repeatButton.disabled = true;
  status.textContent = message.textContent = '';

  const [a, b] = songs;
  if (!a || !b || a.confidence === 0 || b.confidence === 0) return;

  const bars = Number(length.value);
  const plan = tryPlan(a, b, panels[0].bar.valueAsNumber, panels[1].bar.valueAsNumber, bars);
  const back = tryPlan(b, a, defaultLeaveBar(b), firstBarInside(a.grid), bars);
  if (typeof back !== 'string') {
    let prepared: Promise<Direction> | undefined;
    backward = () => (prepared ??= prepare(b, a, back));
  } else {
    // planMix calls the song it leaves the first one, which here is the page's second.
    backwardProblem = back.replace(/first|second/g, (word) => (word === 'first' ? 'second' : 'first'));
  }
  if (typeof plan === 'string') {
    message.textContent = plan;
    repeatButton.disabled = !backward;
    return;
  }
  if (plan.bars < bars) {
    message.textContent = `Shortened to ${plan.bars} ${plan.bars === 1 ? 'bar' : 'bars'} to fit the first song`;
  }

  status.textContent = 'Second song: preparing…';
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  // One begun under earlier settings can't be called off, so it is left to finish before the clock starts.
  if (version === settings) await lastPreparation;
  if (version !== settings) return;
  const began = performance.now();
  let direction: Direction;
  try {
    direction = await prepare(a, b, plan);
  } catch (error) {
    console.error(error);
    if (version === settings) {
      status.textContent = '';
      message.textContent = 'Couldn\'t get the second song ready';
      repeatButton.disabled = !backward;
    }
    return;
  }
  if (version !== settings) return;

  forward = direction;
  const seconds = ((performance.now() - began) / 1000).toFixed(1);
  status.textContent = `Second song: ${describeSpeed(plan.curve.rate)}, prepared in ${seconds} s`;
  playButton.disabled = repeatButton.disabled = false;
}

function describeSpeed(rate: number): string {
  const percent = (Math.abs(rate - 1) * 100).toFixed(1);
  if (percent === '0.0') return 'same speed';
  return `${rate < 1 ? 'slowed' : 'sped up'} ${percent}%`;
}

async function playOnce(): Promise<void> {
  stop();
  const run = runs;
  const direction = forward;
  await context.resume();
  if (run !== runs || !direction) return;

  const { a, b, plan, prepared } = direction;
  const when = context.currentTime + START_DELAY;
  const leadIn = Math.min(LEAD_IN, plan.leaveA);
  const mix = scheduleMix(context, limiter, a, b, plan, prepared, { when, leadIn });
  start({
    heard: (now) => (now < mix.endsAt ? { plan, mixAt: mix.mixAt, from: 'first', to: 'second' } : undefined),
    stop: () => mix.stop(),
  });
}

async function playRepeatedly(): Promise<void> {
  stop();
  const run = runs;
  const first = forward;
  const second = backward;
  let problem = backwardProblem;
  await context.resume();
  if (run !== runs) return;

  find('#now').textContent = 'Now: Preparing…';
  const directions: (Direction & Pick<Heard, 'from' | 'to'>)[] = [];
  if (first) directions.push({ ...first, from: 'first', to: 'second' });
  try {
    if (second) directions.push({ ...(await second()), from: 'second', to: 'first' });
  } catch (error) {
    // One direction is still worth repeating.
    console.error(error);
    problem = 'Couldn\'t get the first song ready';
  }
  if (run !== runs) return;
  if (directions.length === 0) {
    find('#now').textContent = 'Now: Nothing playing';
    message.textContent = problem;
    return;
  }
  if (directions.length === 1) {
    const { from, to } = directions[0];
    // Why the first song can't lead into the second is already on the page, in `message`.
    oneWay.textContent = `Only playing ${from} song into ${to}${first ? `. ${problem}` : ''}`;
  }

  const repeat = new Repeat(context, limiter, directions, context.currentTime + START_DELAY);
  let rehearsedAt: number | undefined;
  start({
    heard(now) {
      repeat.tick();
      const excerpt = repeat.excerpts.find((e) => now < e.endsAt);
      if (!excerpt) return undefined;
      const direction = directions[excerpt.direction];
      if (excerpt.startsAt !== rehearsedAt) {
        rehearsedAt = excerpt.startsAt;
        void rehearse(direction);
      }
      const { plan, from, to } = direction;
      return { plan, mixAt: excerpt.mixAt, from, to };
    },
    stop: () => repeat.stop(),
  });
}

/**
 * Prepares a blend again and throws the result away. The finished app will get
 * songs ready while others play, so the long test has to include that work.
 */
async function rehearse({ a, b, plan }: Direction): Promise<void> {
  if (rehearsing) return;
  rehearsing = true;
  try {
    await prepare(a, b, plan);
  } catch (error) {
    // Nothing being played depends on it.
    console.error(error);
  }
  rehearsing = false;
}

/** Counts interruptions from now on. Each call of the result looks again, and describes them. */
function watchInterruptions(): () => string {
  // Not yet among TypeScript's own types.
  const { playbackStats } = context as AudioContext & { playbackStats?: PlaybackStats };
  if (!playbackStats) {
    const stalls = new StallCounter();
    return () => {
      stalls.sample(performance.now(), context.currentTime);
      return `Interruptions: ${stalls.count}`;
    };
  }
  const underruns = new UnderrunCounter(playbackStats);
  return () => {
    underruns.sample(playbackStats);
    const { count, lostSeconds } = underruns;
    return `Interruptions: ${count}${count > 0 ? ` (${Math.round(lostSeconds * 1000)} ms lost)` : ''}`;
  };
}

function start(started: Player): void {
  player = started;
  startedAt = context.currentTime;
  const interruptions = watchInterruptions();
  find('#interruptions').textContent = interruptions();
  timer = window.setInterval(() => {
    find('#interruptions').textContent = interruptions();
    show();
  }, TICK_MS);
  show();
}

function show(): void {
  const now = context.currentTime;
  const heard = player?.heard(now);
  if (!heard) return stop();
  find('#now').textContent = `Now: ${describeMoment(heard, now)}`;
  const elapsed = Math.floor(now - startedAt);
  const digits = (n: number) => String(n).padStart(2, '0');
  find('#time').textContent = `Time: ${digits(Math.floor(elapsed / 60))}:${digits(elapsed % 60)}`;
}

function describeMoment({ plan, mixAt, from, to }: Heard, now: number): string {
  const { rate, hold, glide } = plan.curve;
  if (now < mixAt) return `Playing ${from} song`;
  if (now < mixAt + hold) return 'Blending';
  if (rate !== 1 && now < mixAt + hold + glide) return 'Returning to natural speed';
  return `Playing ${to} song`;
}

function stop(): void {
  runs++;
  window.clearInterval(timer);
  player?.stop();
  player = undefined;
  oneWay.textContent = '';
  find('#now').textContent = 'Now: Nothing playing';
}

panels.forEach((panel, slot) => {
  panel.file.addEventListener('change', () => {
    const file = panel.file.files?.[0];
    // Left filled in, it would ignore the same file being chosen again.
    panel.file.value = '';
    if (file) void load(slot, file);
  });
  panel.bar.addEventListener('input', () => void update());
  for (const button of panel.buttons) {
    button.addEventListener('click', () => {
      const song = songs[slot]!;
      const { tempo, shift } = button.dataset;
      if (tempo) changeTempo(song, panel.bar, Number(tempo));
      // Half a beat, in the direction given.
      else song.grid.firstBar += (Number(shift) * 30) / song.grid.bpm;
      showSong(slot);
      void update();
    });
  }
  showSong(slot);
});
length.addEventListener('input', () => void update());
playButton.addEventListener('click', () => void playOnce());
repeatButton.addEventListener('click', () => void playRepeatedly());
find('#stop').addEventListener('click', stop);
