import { expect, test } from 'vitest';
import { resampler } from '../../src/media/resample';

const wave = (hz: number, rate: number, seconds: number) =>
  Float32Array.from({ length: rate * seconds }, (_, i) => Math.sin((2 * Math.PI * hz * i) / rate));

const piece = (rate: number, song: Float32Array, from: number, to: number) => {
  const maker = resampler(rate);
  const [first, last] = maker.needs(from, to);
  return maker.run(song.slice(Math.max(first, 0), last), Math.max(first, 0), from, to);
};

test.each([44100, 48000, 22050, 32000, 96000])('keeps a tone the same at %i samples a second', (rate) => {
  const out = piece(rate, wave(440, rate, 1), 1000, 47000);
  const right = wave(440, 48000, 1).subarray(1000, 47000);
  expect(Math.max(...out.map((v, i) => Math.abs(v - right[i])))).toBeLessThan(0.002);
});

test('a song made in pieces is the same as one made whole', () => {
  const song = Float32Array.from({ length: 44100 }, () => Math.random() * 2 - 1);
  const whole = piece(44100, song, 0, 48000);
  const pieces = [0, 777, 20000, 20001, 48000].flatMap((to, i, all) => (i ? [...piece(44100, song, all[i - 1], to)] : []));
  expect(pieces).toEqual([...whole]);
});

test('is silent outside the song', () => {
  const [before, after] = [piece(44100, wave(440, 44100, 1), -2000, -1000), piece(44100, wave(440, 44100, 1), 50000, 51000)];
  expect([...before, ...after].every((v) => v === 0)).toBe(true);
});
