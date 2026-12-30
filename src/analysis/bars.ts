/**
 * Finds where a song's bars start, and how sure that is at each one.
 *
 * Every likely bar length and starting point is compared over the whole song.
 * The winner is then checked again near each bar, because a loose intro, two
 * extra beats or a drifting drummer can throw off one part of a song.
 */
import { fitAll } from './grid';
import { chance, last, run, shares, type Net } from './net';
import { BANDS, FRAMES, bandsBetween, hitAt, type Picture } from './picture';
import type { Grid } from '../audio/tempo';

/** Moments looked at in each bar. */
const SLOTS = 16;
export const BAR_CLUES = SLOTS * 8 + 6;
/** Readings are filled in this many times over before looking for a tempo. */
const FINER = 8;
/** Bars shorter or longer than this, in seconds, aren't considered. */
const SHORTEST = 1.1;
const LONGEST = 4.4;
/** How many bars before and after a spot are checked. */
const NEARBY = 8;
/** Where else in the bar the start is looked for when checking nearby, in eighths of a bar. */
export const SHIFTS = 8;

/** A guess at a song's bars: how long they are, and when the first one starts. */
export interface Guess {
  length: number;
  first: number;
  /** How well its tempo fits, next to the best tempo. */
  fit: number;
}

export interface Side {
  /** How likely the bars found are right here. */
  own: number;
  /** How likely the best rival is. */
  rival: number;
  /** How far the hits are from the beat, in seconds. */
  slip: number;
}

export interface BarNets {
  whole: Net;
  nearby: Net;
  /** Weights that turn all checks into one chance. */
  sure: number[];
}

export interface Bars {
  grid: Grid;
  /** For each bar, from bar 1: how likely it is that a bar really starts there, from 0 to 1. */
  sure: number[];
}

/** The app's onset curve, taken from a picture, with `rate` readings a second. */
export function pictureCurve(picture: Picture): { curve: Float32Array; rate: number } {
  const coarse = new Float32Array(picture.length);
  for (const bands of bandsBetween([0, 200, 2000, Infinity])) {
    let before = 0;
    picture.frames.forEach((frame, i) => {
      const now = Math.sqrt(bands.reduce((sum, band) => sum + 10 ** (frame[band] / 10), 0));
      if (i > 0) coarse[i] += Math.max(0, now - 1.1 * before);
      before = now;
    });
  }
  const curve = Float32Array.from({ length: coarse.length * FINER }, (_, i) => {
    const at = i / FINER + picture.lag * FRAMES;
    const j = Math.floor(at);
    const from = coarse[j] ?? 0;
    return from + (at - j) * ((coarse[j + 1] ?? 0) - from);
  });
  return { curve, rate: FRAMES * FINER };
}

/** Every bar length and start worth comparing, judging by the hits between two times. */
export function guesses(picture: Picture, from: number, to: number): Guess[] {
  const { curve, rate } = pictureCurve(picture);
  const start = Math.round(from * rate);
  const all = fitAll(curve.slice(start, Math.round(to * rate)), rate).filter(({ score }) => score > 0);
  const tempos: typeof all = [];
  for (const fit of all) {
    if (tempos.length < 3 && !tempos.some(({ bpm }) => Math.abs(bpm / fit.bpm - 1) < 0.01)) tempos.push(fit);
  }
  const list: Guess[] = [];
  for (const { bpm, phase, score } of tempos) {
    const beat = 60 / bpm;
    // The tempo may be double or half the real one, and the beat half a beat off.
    for (const beats of [2, 4, 8]) {
      const length = beat * beats;
      if (length < SHORTEST || length > LONGEST) continue;
      for (let half = 0; half < beats * 2; half++) {
        const first = ((start + phase) / rate + (half * beat) / 2) % length;
        const same = list.some((other) => {
          const gap = Math.abs(other.first - first);
          return Math.abs(other.length / length - 1) < 0.003 && Math.min(gap, length - gap) < 0.06;
        });
        if (!same) list.push({ length, first, fit: score / all[0].score });
      }
    }
  }
  return list;
}

/** How much the sound changes at `time`, comparing `width` seconds either side. */
function changeAt({ sums, length, lag }: Picture, time: number, width: number): number | undefined {
  const at = Math.round((time + lag) * FRAMES);
  const size = Math.max(1, Math.round(width * FRAMES));
  if (at < size || at + size > length) return undefined;
  const [a, b, c] = [sums[at - size], sums[at], sums[at + size]];
  let sum = 0;
  for (let band = 0; band < BANDS; band++) sum += Math.abs(c[band] - 2 * b[band] + a[band]);
  return sum / BANDS / size;
}

/**
 * What the sound does at each sixteenth of a bar on average, if bars of
 * `length` start at `first`: four kinds of hits, and changes over four widths.
 * Undefined if there are too few bars between the two times.
 */
export function barClues(picture: Picture, length: number, first: number, from: number, to: number): Float32Array | undefined {
  const clues = new Float32Array(BAR_CLUES);
  const counts = new Float32Array(SLOTS * 8);
  let bars = 0;
  for (let bar = first + Math.ceil((from - first) / length) * length; bar + length <= to + 1e-6; bar += length) {
    bars++;
    for (let slot = 0; slot < SLOTS; slot++) {
      const time = bar + (slot * length) / SLOTS;
      for (let kind = 0; kind < 4; kind++) {
        clues[kind * SLOTS + slot] += hitAt(picture, kind, time);
        counts[kind * SLOTS + slot]++;
        if (slot % 2 === 1) continue;
        const change = changeAt(picture, time, (length / 4) * 2 ** kind);
        if (change === undefined) continue;
        // Over the longer widths, a few big changes matter more than many small ones.
        clues[(4 + kind) * SLOTS + slot] += kind > 1 ? change * change : change;
        counts[(4 + kind) * SLOTS + slot]++;
      }
    }
  }
  if (bars < 4) return undefined;
  for (let row = 0; row < 8; row++) {
    const slots = Array.from({ length: SLOTS }, (_, slot) => row * SLOTS + slot).filter((i) => counts[i] > 0);
    const usual = slots.reduce((sum, i) => sum + (clues[i] /= counts[i]), 0) / Math.max(1, slots.length);
    for (const i of slots) clues[i] = usual > 1e-6 ? Math.min(4, clues[i] / usual) - 1 : 0;
  }
  return clues;
}

/** How alike the hits are to those `gap` seconds before. */
function repeats({ hits }: Picture, gap: number, from: number, to: number): number {
  const lag = Math.round(gap * FRAMES);
  const start = Math.max(0, Math.round(from * FRAMES));
  const end = Math.min(hits[0].length, Math.round(to * FRAMES));
  let total = 0;
  for (const curve of hits) {
    let mean = 0;
    for (let i = start; i < end; i++) mean += curve[i] / Math.max(1, end - start);
    let ab = 0;
    let aa = 0;
    let bb = 0;
    for (let i = start + lag; i < end; i++) {
      const a = curve[i] - mean;
      const b = Math.max(curve[i - lag - 1] ?? 0, curve[i - lag], curve[i - lag + 1] ?? 0) - mean;
      ab += a * b;
      aa += a * a;
      bb += b * b;
    }
    if (aa > 0 && bb > 0) total += ab / Math.sqrt(aa * bb);
  }
  return total / hits.length;
}

/** The clues for each guess, with how well its length fits added. Guesses with too few bars are left out. */
export function compareGuesses(picture: Picture, list: Guess[], from: number, to: number): { guess: Guess; clues: Float32Array }[] {
  const known = new Map<number, number>();
  const repeat = (gap: number) => {
    const key = Math.round(gap * 1000);
    if (!known.has(key)) known.set(key, repeats(picture, gap, from, to));
    return known.get(key)!;
  };
  return list.flatMap((guess) => {
    const clues = barClues(picture, guess.length, guess.first, from, to);
    if (!clues) return [];
    const size = Math.log2(guess.length / 2.1);
    clues.set([size, size * size, repeat(guess.length), repeat(guess.length / 2), repeat(guess.length * 2), guess.fit], SLOTS * 8);
    return [{ guess, clues }];
  });
}

/** The clues for a bar starting at `time` or a few eighths of a bar later, from the bars just before (-1) or after (1). */
export function nearbyClues(picture: Picture, length: number, time: number, side: -1 | 1): Float32Array[] | undefined {
  const end = picture.length / FRAMES;
  const from = side < 0 ? time - NEARBY * length : time;
  const to = from + NEARBY * length;
  if (from < -0.5 * length || to > end + 0.5 * length) return undefined;
  const list: Float32Array[] = [];
  for (let shift = 0; shift < SHIFTS; shift++) {
    const later = (shift / SHIFTS) * length;
    const clues = barClues(picture, length, time + later, Math.max(0, from - 0.01), Math.min(end, to + later + 0.01));
    if (!clues) return undefined;
    list.push(clues);
  }
  return list;
}

/** How far the hits near a spot are from its half beats, in seconds. */
export function slipAt({ hits, lag, length: size }: Picture, length: number, time: number, side: -1 | 1): number {
  const half = length / 8;
  const strength = (t: number) => {
    const at = (t + lag) * FRAMES;
    const i = Math.floor(at);
    return hits.reduce((sum, curve) => sum + (curve[i] ?? 0) + (at - i) * ((curve[i + 1] ?? 0) - (curve[i] ?? 0)), 0);
  };
  let best = 0;
  let most = -1;
  for (let step = -6; step <= 6; step++) {
    const slip = step * 0.015;
    let sum = 0;
    for (let k = 0; k < NEARBY * 8; k++) {
      const t = time + (side < 0 ? k - NEARBY * 8 : k) * half;
      if (t >= 0 && t < size / FRAMES) sum += strength(t + slip);
    }
    if (sum > most) [most, best] = [sum, slip];
  }
  return best;
}

/** Everything known about a spot, as inputs for the final verdict. */
export function verdictClues(whole: number, before: Side | undefined, after: Side | undefined): number[] {
  const odds = (p: number) => Math.log((p + 1e-3) / (1 - p + 1e-3)) / 3;
  const [a, b] = [odds(before?.own ?? 0.5), odds(after?.own ?? 0.5)];
  return [
    1,
    odds(whole),
    a,
    b,
    before ? 0 : 1,
    after ? 0 : 1,
    Math.min(a, b),
    Math.abs(before?.slip ?? 0.03) * 20,
    Math.abs(after?.slip ?? 0.03) * 20,
    Math.max(before?.rival ?? 0, after?.rival ?? 0),
  ];
}

/** The best guess and how likely it is, against all others and against none being right. */
export function bestGuess(picture: Picture, net: Net): { guess: Guess; share: number } | undefined {
  const end = picture.length / FRAMES;
  const list = compareGuesses(picture, guesses(picture, 0.25 * end, 0.75 * end), 0, end);
  if (list.length === 0) return undefined;
  const parts = shares([...list.map(({ clues }) => run(net, clues)), last(net)]).slice(0, -1);
  const best = parts.indexOf(Math.max(...parts));
  return { guess: list[best].guess, share: parts[best] };
}

export function checkSide(picture: Picture, net: Net, length: number, time: number, side: -1 | 1): Side | undefined {
  const clues = nearbyClues(picture, length, time, side);
  if (!clues) return undefined;
  const parts = shares([...clues.map((list) => run(net, list)), last(net)]);
  return { own: parts[0], rival: Math.max(...parts.slice(1, SHIFTS)), slip: slipAt(picture, length, time, side) };
}

/** Finds a song's bars. Undefined if there is nothing to go on, such as silence. */
export function findBars(picture: Picture, nets: BarNets): Bars | undefined {
  const best = bestGuess(picture, nets.whole);
  if (!best) return undefined;
  const { length, first } = best.guess;
  const sure: number[] = [];
  for (let time = first; time + length <= picture.length / FRAMES; time += length) {
    const [before, after] = ([-1, 1] as const).map((side) => checkSide(picture, nets.nearby, length, time, side));
    const clues = verdictClues(best.share, before, after);
    sure.push(chance(clues.reduce((sum, clue, i) => sum + clue * nets.sure[i], 0)));
  }
  return { grid: { bpm: 240 / length, firstBar: first }, sure };
}
