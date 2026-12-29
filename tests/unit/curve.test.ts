import { expect, test } from 'vitest';
import { positionAt, segments, timeAt } from '../../src/audio/curve';

const c = { rate: 0.95, hold: 16, glide: 30 };

test('holds, then glides to natural speed', () => {
  expect(positionAt(c, 16)).toBeCloseTo(15.2, 6);
  expect(positionAt(c, 46)).toBeCloseTo(15.2 + 29.25, 6);
  expect(positionAt(c, 50) - positionAt(c, 49)).toBeCloseTo(1, 6);
});

test('timeAt undoes positionAt', () => {
  for (const t of [0, 5, 16, 30, 46, 60]) expect(timeAt(c, positionAt(c, t))).toBeCloseTo(t, 6);
});

test('segments join without jumps', () => {
  const s = segments(c, 12);
  expect(s[0]).toEqual({ output: 0, input: 12, rate: 0.95 });
  expect(s.at(-1)!.rate).toBe(1);
  for (let i = 1; i < s.length; i++) {
    const p = s[i - 1];
    expect(s[i].input).toBeCloseTo(p.input + (s[i].output - p.output) * p.rate, 6);
  }
});
