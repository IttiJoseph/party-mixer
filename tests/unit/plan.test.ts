import { expect, test } from 'vitest';
import { timeAt } from '../../src/audio/curve';
import { planMix } from '../../src/audio/plan';

const a = { grid: { bpm: 120, firstBar: 0 }, duration: 200 };
const b = { grid: { bpm: 125, firstBar: 1 }, duration: 200 };

test('plans an 8 bar blend', () => {
  const p = planMix(a, b, { leaveBar: 81, startBar: 5, bars: 8 });
  expect(p.leaveA).toBe(160);
  expect(p.overlap).toBe(16);
  expect(p.startB).toBeCloseTo(8.68, 6);
  expect(p.curve).toEqual({ rate: 0.96, hold: 16, glide: 30 });
  expect(p.joinsOriginal).toBe(true);
});

test('shortens to the whole bars left in song A', () => {
  expect(planMix(a, b, { leaveBar: 98, startBar: 1, bars: 8 }).bars).toBe(3);
});

test('refuses when no whole bar is left', () => {
  expect(() => planMix(a, b, { leaveBar: 101, startBar: 1, bars: 8 }))
    .toThrow('The first song is too close to its end');
});

test('refuses tempos that are too far apart', () => {
  expect(() => planMix(a, { ...b, grid: { bpm: 100, firstBar: 0 } }, { leaveBar: 1, startBar: 1, bars: 8 }))
    .toThrow('These songs are too far apart in tempo to match');
});

test('does not rejoin the original when song B ends first', () => {
  const p = planMix(a, { ...b, duration: 30 }, { leaveBar: 81, startBar: 1, bars: 8 });
  expect(p.joinsOriginal).toBe(false);
  expect(p.renderSeconds).toBeCloseTo(timeAt(p.curve, 29), 6);
});
