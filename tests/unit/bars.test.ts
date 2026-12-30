import { expect, test } from 'vitest';
import { SURE } from '../../src/analysis/points';
import { barTime } from '../../src/audio/tempo';
import { readBars } from '../../src/song';
import { BUSY, PLAIN, RATE, ROCK, makeSong, noise, type MadeSong } from './songs';

const CHORDS = [0, 5, -4, 3];
const OTHERS = [3, 5, 0, 0];

/** How far each bar start it is sure about is from a real one, in seconds. */
function misses({ mono, bars }: MadeSong): number[] {
  const found = readBars(mono, RATE);
  if (!found) return [];
  return found.sure.flatMap((sure, i) => {
    const time = barTime(found.grid, i + 1);
    return sure >= SURE ? [Math.min(...bars.map((bar) => Math.abs(bar - time)))] : [];
  });
}

test('finds where bars start, to within a hundredth of a second', () => {
  const song = makeSong(
    [
      { bars: 8, chords: CHORDS, drums: ROCK, level: 0.5 },
      { bars: 24, chords: CHORDS, drums: BUSY },
      { bars: 16, chords: OTHERS, drums: ROCK },
    ],
    { bpm: 118 },
  );
  const off = misses(song);
  expect(off.length).toBeGreaterThan(24);
  expect(Math.max(...off)).toBeLessThan(0.01);
});

test('is not thrown by beats that come before the first bar', () => {
  // The beat finder alone lands half a beat off on this one.
  const song = makeSong(
    [{ bars: 8, chords: CHORDS, drums: ROCK, level: 0.5 }, { bars: 40, chords: CHORDS, drums: BUSY }],
    { bpm: 100, pickup: 3 },
  );
  const off = misses(song);
  expect(off.length).toBeGreaterThan(24);
  expect(Math.max(...off)).toBeLessThan(0.01);
});

test('never gives a wrong bar start when the count changes partway', () => {
  const song = makeSong(
    [{ bars: 24, chords: CHORDS, drums: ROCK, lastBar: 2 }, { bars: 24, chords: CHORDS, drums: BUSY }],
    { bpm: 110 },
  );
  expect(misses(song).filter((off) => off > 0.02)).toEqual([]);
});

test('says nothing when nothing tells where bars start', () => {
  const random = noise(3);
  expect(readBars(makeSong([{ bars: 48, drums: PLAIN }], { bpm: 124 }).mono, RATE)).toBeUndefined();
  expect(readBars(Float32Array.from({ length: 60 * RATE }, () => 0.3 * random()), RATE)).toBeUndefined();
  expect(readBars(new Float32Array(30 * RATE), RATE)).toBeUndefined();
  expect(readBars(new Float32Array(100), RATE)).toBeUndefined();
});
