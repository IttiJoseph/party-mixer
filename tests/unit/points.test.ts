import { expect, test } from 'vitest';
import { pickLeave, pickStart, reasonAt, type Analysis } from '../../src/analysis/points';

const NEW = { part: 0.9, line: 0.95 };
const NONE = { part: 0.05, line: 0.2 };

/** A song of 100 bars, 2 seconds each. Bars count from 1. */
function song({ sure = [] as number[], phrases = [] as number[] }): Analysis {
  const bars = Array.from({ length: 100 }, (_, i) => i + 1);
  return {
    grid: { bpm: 120, firstBar: 0 },
    duration: 200,
    sure: bars.map((bar) => (sure.includes(bar) ? 0.97 : 0.9)),
    phrases: bars.map((bar) => (phrases.includes(bar) ? NEW : NONE)),
  };
}

test('leaves at a new phrase, if a bar surely starts there', () => {
  expect(pickLeave(song({ sure: [70, 76, 80], phrases: [70, 77] }), 8)).toEqual({ bar: 70, reason: 'phrase' });
});

test('settles for a sure bar, and otherwise says it is guessing', () => {
  expect(pickLeave(song({ sure: [70, 80], phrases: [77] }), 8)).toEqual({ bar: 80, reason: 'bar' });
  // Near-certain isn't certain, and neither is a phrase without a bar.
  expect(pickLeave(song({ phrases: [77] }), 8)).toEqual({ bar: 76, reason: 'unsure' });
  // Too early in the song.
  expect(pickLeave(song({ sure: [20], phrases: [20] }), 8)).toEqual({ bar: 76, reason: 'unsure' });
});

test('leaves room for the whole mix', () => {
  expect(pickLeave(song({ sure: [60, 90], phrases: [90] }), 16)).toEqual({ bar: 60, reason: 'bar' });
});

test('starts at the first sure phrase once the song is at full strength', () => {
  expect(pickStart(song({ sure: [5, 9, 12, 17], phrases: [5, 17] }), 8)).toEqual({ bar: 17, reason: 'phrase' });
  expect(pickStart(song({ sure: [5, 9, 12], phrases: [5, 17] }), 8)).toEqual({ bar: 9, reason: 'bar' });
  expect(pickStart(song({ sure: [5], phrases: [17] }), 8)).toEqual({ bar: 8, reason: 'unsure' });
});

test('says what is known about any bar, and nothing about bars outside the song', () => {
  const one = song({ sure: [9, 12], phrases: [9, 13] });
  expect([9, 12, 13, 0, 101].map((bar) => reasonAt(one, bar))).toEqual(['phrase', 'bar', 'unsure', 'unsure', 'unsure']);
});
