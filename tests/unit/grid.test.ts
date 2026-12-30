import { expect, test } from 'vitest';
import { alignGrid, findGrid } from '../../src/analysis/grid';

const RATE = 44100;

/** Repeatable noise in -1 to 1. */
function noise(seed = 1): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return (state / 2147483647) * 2 - 1;
  };
}

/** Short decaying noise bursts, one per beat, the first at `first` seconds. */
function drums(seconds: number, bpm: number, first: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * RATE));
  const random = noise();
  for (let beat = 0; first + (beat * 60) / bpm < seconds; beat++) {
    const start = Math.round((first + (beat * 60) / bpm) * RATE);
    for (let i = 0; i < 0.08 * RATE && start + i < out.length; i++) {
      out[start + i] = 0.8 * random() * Math.exp(-i / (0.015 * RATE));
    }
  }
  return out;
}

/** How far `time` is from the nearest beat of the grid, in seconds. */
function offBeat({ bpm, firstBar }: { bpm: number; firstBar: number }, time: number): number {
  const beat = 60 / bpm;
  const beats = (time - firstBar) / beat;
  return Math.abs(beats - Math.round(beats)) * beat;
}

test('finds tempo precisely', () => {
  const { bpm } = findGrid(drums(90, 87.3, 0.37), RATE, 0, 90);
  expect(Math.min(Math.abs(bpm - 87.3), Math.abs(bpm - 174.6))).toBeLessThanOrEqual(0.03);
});

test('finds beat position', () => {
  const grid = findGrid(drums(90, 87.3, 0.37), RATE, 0, 90);
  expect(offBeat(grid, 0.37)).toBeLessThan(0.01);
  expect(grid.firstBar).toBeGreaterThanOrEqual(0);
  expect(grid.firstBar).toBeLessThan(60 / grid.bpm);
});

test('extends the grid back through a quiet intro', () => {
  const grid = findGrid(drums(90, 87.3, 30), RATE, 40, 90);
  const beat = 60 / 87.3;
  // The true beat nearest 35 s.
  const at35 = 30 + Math.round(5 / beat) * beat;
  expect(offBeat(grid, at35)).toBeLessThan(0.02);
});

test('is not fooled by a held bass note', () => {
  const song = drums(90, 87.3, 0.37);
  for (let i = 0; i < song.length; i++) song[i] = 0.2 * song[i] + 0.7 * Math.sin((2 * Math.PI * 52.3 * i) / RATE);
  const grid = findGrid(song, RATE, 0, 90);
  expect(Math.min(Math.abs(grid.bpm - 87.3), Math.abs(grid.bpm - 174.6))).toBeLessThanOrEqual(0.03);
  expect(offBeat(grid, 0.37)).toBeLessThan(0.01);
});

test('is unsure about a held bass note on its own', () => {
  const bass = Float32Array.from({ length: 90 * RATE }, (_, i) => 0.7 * Math.sin((2 * Math.PI * 52.3 * i) / RATE));
  expect(findGrid(bass, RATE, 0, 90).confidence).toBeLessThan(0.3);
});

test('is unsure about noise', () => {
  const random = noise(7);
  const steady = Float32Array.from({ length: 90 * RATE }, () => 0.3 * random());
  const unsure = findGrid(steady, RATE, 0, 90).confidence;
  const sure = findGrid(drums(90, 87.3, 0.37), RATE, 0, 90).confidence;
  expect(sure).toBeLessThanOrEqual(1);
  expect(unsure).toBeGreaterThanOrEqual(0);
  expect(unsure).toBeLessThan(sure / 2);
});

test('has no confidence in silence', () => {
  const grid = findGrid(new Float32Array(10 * RATE), RATE, 0, 10);
  expect(grid.confidence).toBe(0);
  expect(grid.bpm).toBeGreaterThan(0);
});

test('lines a slightly wrong grid up with the hits', () => {
  const found = alignGrid(drums(90, 87.3, 0.37), RATE, { bpm: 87.32, firstBar: 0.4 }, 20, 70)!;
  expect(found.bpm).toBeCloseTo(87.3, 1);
  for (const beat of [0, 40, 120]) expect(offBeat(found, 0.37 + (beat * 60) / 87.3)).toBeLessThan(0.01);
});

test('refuses a grid that the hits don’t fall on', () => {
  expect(alignGrid(drums(90, 87.3, 0.37), RATE, { bpm: 87.3, firstBar: 0.37 + 0.09 }, 20, 70)).toBeUndefined();
  expect(alignGrid(new Float32Array(90 * RATE), RATE, { bpm: 120, firstBar: 0 }, 20, 70)).toBeUndefined();
});
