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
