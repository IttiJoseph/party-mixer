import { expect, test } from 'vitest';
import { firstStrongBar, loudness } from '../../src/analysis/shape';

const RATE = 8000;
/** A tone at each level in turn, for that many seconds. */
function parts(...list: [seconds: number, level: number][]): Float32Array {
  return Float32Array.from(
    list.flatMap(([seconds, level]) => Array.from({ length: seconds * RATE }, (_, i) => level * Math.sin(i * 0.3))),
  );
}
const grid = { bpm: 120, firstBar: 0 };

test('loudness runs from 0 to 1', () => {
  const levels = loudness(parts([2, 0.1], [2, 0.4]), RATE);
  expect(levels.length).toBe(800);
  expect(Math.max(...levels)).toBeCloseTo(1, 5);
  expect(levels[200]).toBeCloseTo(0.25, 1);
  expect([...loudness(new Float32Array(RATE), RATE)].every((v) => v === 0)).toBe(true);
});

test('skips a quiet intro', () => {
  // 10 s of intro is 5 bars.
  expect(firstStrongBar(loudness(parts([10, 0.1], [40, 0.5]), RATE), grid, 1)).toBe(6);
});

test('starts at the first bar when there is no intro, no sound or almost no song', () => {
  expect(firstStrongBar(loudness(parts([30, 0.5]), RATE), grid, 1)).toBe(1);
  expect(firstStrongBar(new Float32Array(2000), grid, 1)).toBe(1);
  expect(firstStrongBar(new Float32Array(10), grid, 2)).toBe(2);
});
