import { expect, test } from 'vitest';
import { fadeGains } from '../../src/audio/play';

test('fade keeps loudness steady', () => {
  expect(fadeGains(0)).toEqual([1, 0]);
  expect(fadeGains(1)).toEqual([0, 1]);
  for (const p of [0.1, 0.5, 0.8]) {
    const [a, b] = fadeGains(p);
    expect(a * a + b * b).toBeCloseTo(1, 6);
  }
});
