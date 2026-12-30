import { barLength, barTime, type Grid } from '../audio/tempo';

/** Loudness readings per second. */
export const READINGS = 200;
const STEADY_BARS = 4;
const STRONG = 0.8;

/** A song's loudness over time, from 0 to 1 where 1 is its loudest moment. */
export function loudness(mono: Float32Array, sampleRate: number): Float32Array {
  const size = sampleRate / READINGS;
  const levels = new Float32Array(Math.floor(mono.length / size));
  let most = 0;
  for (let i = 0; i < levels.length; i++) {
    const from = Math.round(i * size);
    const to = Math.round((i + 1) * size);
    let sum = 0;
    for (let j = from; j < to; j++) sum += mono[j] * mono[j];
    levels[i] = Math.sqrt(sum / (to - from));
    most = Math.max(most, levels[i]);
  }
  return most > 0 ? levels.map((level) => level / most) : levels;
}

/**
 * The first bar from which the song is about as loud as it usually is, to skip
 * a quiet intro. Looks no further than halfway, and never before `earliest`.
 */
export function firstStrongBar(levels: Float32Array | Uint8Array, grid: Grid, earliest: number): number {
  const bars: number[] = [];
  for (let bar = earliest; ; bar++) {
    const from = Math.round(barTime(grid, bar) * READINGS);
    const to = Math.round((barTime(grid, bar) + barLength(grid)) * READINGS);
    if (to > levels.length) break;
    const part = levels.subarray(Math.max(from, 0), to);
    let sum = 0;
    for (const level of part) sum += level;
    bars.push(sum / part.length);
  }
  const usual = [...bars].sort((a, b) => a - b)[Math.floor(bars.length / 2)];
  const found = bars.findIndex(
    (_, i) => i <= bars.length / 2 && bars.slice(i, i + STEADY_BARS).every((level) => level >= STRONG * usual),
  );
  return earliest + Math.max(found, 0);
}

/** The music is averaged over this many seconds on either side of a moment, to tell whether it changes there. */
const SIDE = 4;
/** Changes closer together than this, in seconds, are taken as one: the biggest. */
const APART = 6;
/** By how much the loudness has to change: 1 is twice as loud, or half. */
const CHANGE = 0.5;
/** How many moments a second are looked at. */
const LOOKS = 20;

/** The moments at which the music clearly gets louder or quieter and stays that way, such as a drop or a break. In seconds. */
export function loudnessChanges(levels: Uint8Array): { time: number; size: number }[] {
  const sums = new Float64Array(levels.length + 1);
  levels.forEach((level, i) => (sums[i + 1] = sums[i] + level * level));
  const side = SIDE * READINGS;
  // The bit added keeps near silence from counting as a big change.
  const loud = (from: number) => Math.sqrt((sums[from + side] - sums[from]) / side) + 2;
  const step = READINGS / LOOKS;
  const sizes: number[] = [];
  for (let i = side; i + side <= levels.length; i += step) sizes.push(Math.abs(Math.log2(loud(i) / loud(i - side))));
  const found = sizes.flatMap((size, i) => (size >= CHANGE ? [{ time: (side + i * step) / READINGS, size }] : []));
  const kept: typeof found = [];
  for (const one of found.sort((a, b) => b.size - a.size)) {
    if (kept.every(({ time }) => Math.abs(time - one.time) >= APART)) kept.push(one);
  }
  return kept.sort((a, b) => a.time - b.time);
}
