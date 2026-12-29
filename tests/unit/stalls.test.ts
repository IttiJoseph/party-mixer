import { expect, test } from 'vitest';
import { StallCounter, UnderrunCounter } from '../../src/audio/stalls';

test('counts a stall when audio falls behind real time', () => {
  const s = new StallCounter();
  s.sample(0, 0); s.sample(250, 0.25); s.sample(500, 0.5);
  s.sample(750, 0.65); s.sample(1000, 0.9);
  expect(s.count).toBe(1);
});

/** Chrome's playback statistics, as far as they are used. */
const stats = (underrunEvents: number, underrunDuration: number) => ({ underrunEvents, underrunDuration });

test('counts nothing while no audio is lost, whatever was lost before', () => {
  const c = new UnderrunCounter(stats(5, 0.05));
  c.sample(stats(5, 0.05));
  c.sample(stats(5, 0.05));
  expect(c.count).toBe(0);
  expect(c.lostSeconds).toBe(0);
});

test('counts underruns in one sample or adjacent ones as one interruption', () => {
  const c = new UnderrunCounter(stats(5, 0.05));
  c.sample(stats(5, 0.05));
  c.sample(stats(8, 0.08));
  c.sample(stats(9, 0.09));
  c.sample(stats(9, 0.09));
  expect(c.count).toBe(1);
  expect(c.lostSeconds).toBeCloseTo(0.04, 6);
});

test('counts underruns with a clear sample between them separately', () => {
  const c = new UnderrunCounter(stats(0, 0));
  c.sample(stats(2, 0.02));
  c.sample(stats(2, 0.02));
  c.sample(stats(7, 0.07));
  expect(c.count).toBe(2);
  expect(c.lostSeconds).toBeCloseTo(0.07, 6);
});

test('copies its starting point, because Chrome updates one object in place', () => {
  const live = stats(1, 0.01);
  const c = new UnderrunCounter(live);
  live.underrunEvents = 3;
  live.underrunDuration = 0.03;
  c.sample(live);
  expect(c.count).toBe(1);
  expect(c.lostSeconds).toBeCloseTo(0.02, 6);
});
