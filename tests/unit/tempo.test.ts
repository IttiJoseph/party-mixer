import { expect, test } from 'vitest';
import { barLength, barTime, matchTempo, nearestBar } from '../../src/audio/tempo';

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
