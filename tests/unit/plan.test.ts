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

test('refuses when what is left of song B is shorter than the overlap', () => {
  // 16 s of overlap uses 15.36 s of song B, which starts at 1 s.
  expect(() => planMix(a, { ...b, duration: 16.3 }, { leaveBar: 81, startBar: 1, bars: 8 }))
    .toThrow('The second song is too close to its end');
  expect(() => planMix(a, b, { leaveBar: 81, startBar: 200, bars: 8 }))
    .toThrow('The second song is too close to its end');
});

test('allows song B to last exactly as long as the overlap', () => {
  expect(planMix(a, { ...b, duration: 16.36 }, { leaveBar: 81, startBar: 1, bars: 8 }).bars).toBe(8);
});

test('judges song B against the shortened overlap', () => {
  expect(planMix(a, { ...b, duration: 8 }, { leaveBar: 98, startBar: 1, bars: 8 }).bars).toBe(3);
});

test('refuses a leave or start point before the song begins', () => {
  expect(() => planMix(a, b, { leaveBar: 0, startBar: 1, bars: 8 })).toThrow('Choose a later bar');
  expect(() => planMix(a, b, { leaveBar: 81, startBar: 0, bars: 8 })).toThrow('Choose a later bar');
  expect(() => planMix(a, { ...b, grid: { bpm: 125, firstBar: -0.24 } }, { leaveBar: 81, startBar: 1, bars: 8 }))
    .toThrow('Choose a later bar');
});

test('treats a bar line a rounding error before the start as the start', () => {
  const p = planMix(a, { ...b, grid: { bpm: 125, firstBar: -1e-15 } }, { leaveBar: 81, startBar: 1, bars: 8 });
  expect(p.startB).toBe(0);
});

test('plays song B at its own speed when the tempos need not match and are too far apart', () => {
  const far = { ...b, grid: { bpm: 100, firstBar: 0 } };
  const p = planMix(a, far, { leaveBar: 81, startBar: 1, bars: 2 }, { mustMatch: false });
  expect(p.curve.rate).toBe(1);
  // Close enough to match is still matched.
  expect(planMix(a, b, { leaveBar: 81, startBar: 1, bars: 2 }, { mustMatch: false }).curve.rate).toBe(0.96);
});
