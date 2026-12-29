import { expect, test } from 'vitest';
import { matchGain } from '../../src/analysis/level';

/** A sine whose average (RMS) level is `db` dBFS. */
function tone(db: number): Float32Array {
  const peak = Math.SQRT2 * 10 ** (db / 20);
  return Float32Array.from({ length: 44100 }, (_, i) => peak * Math.sin((2 * Math.PI * 441 * i) / 44100));
}

test('turns a loud tone down to -14 dBFS', () => {
  expect(Math.abs(matchGain(tone(-8)) - 0.5)).toBeLessThanOrEqual(0.02);
});

test('never raises a quiet tone more than 2x', () => {
  expect(matchGain(tone(-40))).toBe(2);
});

test('leaves silence alone', () => {
  expect(matchGain(new Float32Array(1000))).toBe(1);
  expect(matchGain(new Float32Array(0))).toBe(1);
});
