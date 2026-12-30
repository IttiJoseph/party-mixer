import { expect, test } from 'vitest';
import { loudnessChanges } from '../../src/analysis/shape';
import { barTime } from '../../src/audio/tempo';
import { jumpPoints, spots, stretchAt, type Look, type Stretch } from '../../src/media/look';
import type { Song } from '../../src/night/night';
import { meetingSpots, planJoin, type Side } from '../../src/player/join';

/** Bars of 2 seconds, unless told otherwise. A new part starts every 8 bars. */
function stretch(from: number, to: number, { bpm = 120, sure = 1, offset = 0.5 } = {}): Stretch {
  const grid = { bpm, firstBar: from + offset };
  const count = Math.floor((to - from - offset) / (240 / bpm));
  const phrases = Array.from({ length: count }, (_, i) => ({ part: i % 8 === 0 ? 1 : 0, line: i % 8 === 0 ? 1 : 0 }));
  return { from, to, grid, sure: Array.from({ length: count }, () => sure), phrases, confidence: 0.9 };
}
const look = (duration: number, stretches: Stretch[]): Look => ({
  duration, stretches, gain: 1, feel: [], chapters: [], levels: new Uint8Array(duration * 200).fill(200),
});
const whole = (name: string, duration: number, options = {}): Side => ({
  song: { title: name, file: name, start: 0, end: duration, whole: true },
  look: look(duration, [stretch(0, duration, options)]),
});
/** Part of an hour-long set whose speed is known in stretches of two minutes. */
function part(start: number, end: number, options = {}): Side {
  const stretches = Array.from({ length: 59 }, (_, i) => stretch(i * 60, i * 60 + 120, options));
  const song: Song = { title: 'part', file: 'set', start, end };
  return { song, look: look(3600, stretches) };
}

test('sure bars and close speeds give a smooth blend, where new parts start', () => {
  const join = planJoin(whole('a', 200), whole('b', 200, { bpm: 124 }), {});
  expect(join).toMatchObject({ style: 'blend', auto: true, stretched: true, fits: true, why: ['phrase', 'phrase'] });
  expect(join.leave).toBeCloseTo(144.5);
  expect(join.start).toBeCloseTo(0.5);
  expect(join.plan.overlap).toBeCloseTo(16);
});

test('speeds too far apart give an echo', () => {
  expect(planJoin(whole('a', 200), whole('b', 200, { bpm: 140 }), {})).toMatchObject({ style: 'echo', stretched: false, fits: false });
});

test('without sure bars, a crossfade is the safe choice, each song at its own speed', () => {
  for (const [a, b] of [[whole('a', 200, { sure: 0.5 }), whole('b', 200, { bpm: 124 })], [whole('a', 200), whole('b', 200, { bpm: 140, sure: 0 })]]) {
    const join = planJoin(a, b, {});
    expect(join).toMatchObject({ style: 'fade', auto: true, stretched: false });
    expect(join.plan.curve.rate).toBe(1);
    expect(join.plan.overlap).toBe(8);
  }
});

test('songs the app has not listened to yet can still change over', () => {
  const join = planJoin({ song: whole('a', 200).song }, { song: whole('b', 100).song }, {});
  expect(join).toMatchObject({ style: 'fade', leave: 192, start: 0, why: ['unsure', 'unsure'], fits: undefined });
});

test('a picked part is played up to its end, not left at three quarters', () => {
  const join = planJoin(part(600, 1380.5), whole('b', 200), {});
  expect(join.style).toBe('blend');
  expect(join.leave + join.plan.overlap).toBeCloseTo(1380.5);
  // The end was picked a little off the beat, so it moves to a bar.
  const off = planJoin(part(600, 1381.3), whole('b', 200), {});
  expect(off.leave).toBeCloseTo(1364.5);
});

test('a picked part starts where it was picked, on a bar', () => {
  expect(planJoin(whole('a', 200), part(600.6, 900), {}).start).toBeCloseTo(600.5);
  expect(planJoin(whole('a', 200), part(601.5, 900), {}).start).toBeCloseTo(602.5);
  const unsure = planJoin(whole('a', 200), part(601.5, 900, { sure: 0.2 }), {});
  expect(unsure).toMatchObject({ start: 601.5, style: 'fade' });
});

test("the host's choices come first", () => {
  const [a, b] = [whole('a', 200), whole('b', 200, { bpm: 124 })];
  const join = planJoin(a, b, { style: 'bass', length: 'short', leave: 100.1, start: 20 });
  expect(join).toMatchObject({ style: 'bass', auto: false, why: ['bar', 'bar'] });
  expect(join.leave).toBeCloseTo(100.5);
  expect(join.plan.overlap).toBeCloseTo(8);
  expect(planJoin(a, b, { leave: 100 })).toMatchObject({ style: 'blend', auto: true });
  expect(planJoin(a, b, { style: 'fade' })).toMatchObject({ style: 'fade', auto: false, stretched: false });
  // Speeds that don't fit are allowed by hand, and nothing is stretched.
  expect(planJoin(a, whole('b', 200, { bpm: 140 }), { style: 'blend' })).toMatchObject({ style: 'blend', stretched: false, fits: false });
});

test('beats lined up by hand move the bars', () => {
  const [a, b] = [whole('a', 200), whole('b', 200)];
  const join = planJoin(a, b, { shift: [0.2, 0] });
  expect(join.why).toEqual(['yours', 'phrase']);
  expect(join.leave).toBeCloseTo(144.3);
});

test('when it is too late for the best place, the next bar will do', () => {
  const [a, b] = [whole('a', 200), whole('b', 200)];
  expect(planJoin(a, b, {}, { earliest: 160.1 }).leave).toBeCloseTo(160.5);
  const late = planJoin(a, b, {}, { earliest: 187.3 });
  expect(late.leave).toBeGreaterThanOrEqual(187.3);
  expect(late.leave + late.plan.overlap).toBeLessThanOrEqual(200.2);
  const last = planJoin(a, b, {}, { earliest: 199 });
  expect(last.leave).toBeGreaterThanOrEqual(199);
  expect(last.leave + last.plan.overlap).toBeLessThanOrEqual(200.2);
});

test('skipping leaves at the next bar, briefly', () => {
  const join = planJoin(whole('a', 200), whole('b', 200), {}, { earliest: 31, soon: true });
  expect(join.leave).toBeCloseTo(32.5);
  expect(join.plan.overlap).toBeCloseTo(8);
  const unknown = planJoin({ song: whole('a', 200).song }, whole('b', 200), {}, { earliest: 31, soon: true });
  expect(unknown.leave).toBeCloseTo(31);
});

test('nothing is matched to a song that is still changing speed', () => {
  const join = planJoin(whole('a', 200), whole('b', 200, { bpm: 124 }), {}, { earliest: 31, soon: true, unsteady: true });
  expect(join).toMatchObject({ style: 'fade', stretched: false });
  expect(planJoin(whole('a', 200), whole('b', 200, { bpm: 124 }), { style: 'blend' }, { unsteady: true }).stretched).toBe(false);
});

test('a short song is not all change-over', () => {
  const join = planJoin(whole('a', 200), part(600.5, 620.5), {});
  expect(join.plan.overlap).toBeLessThanOrEqual(8.1);
  expect(planJoin(whole('a', 200), part(600.5, 602), {}).plan.overlap).toBeLessThanOrEqual(2.1);
});

test('no choice, however odd, ever breaks it', () => {
  let seed = 3;
  const random = (n: number) => ((seed = (seed * 48271) % 2147483647) / 2147483647) * n;
  const pick = <T>(list: T[]) => list[Math.floor(random(list.length))];
  for (let i = 0; i < 3000; i++) {
    const side = () => {
      const options = { bpm: 70 + random(110), sure: pick([0, 0.5, 1]), offset: random(2) };
      const start = random(3500);
      const made = random(1) < 0.5 ? whole('w', 10 + random(300), options) : part(start, start + 0.5 + random(90), options);
      return random(1) < 0.1 ? { song: made.song } : made;
    };
    const [a, b] = [side(), side()];
    const maybe = <T>(value: T) => (random(1) < 0.5 ? value : undefined);
    const choice = {
      style: maybe(pick(['blend', 'fade', 'bass', 'echo', 'sweep', 'cut'] as const)),
      length: maybe(pick(['short', 'medium', 'long'] as const)),
      leave: maybe(a.song.start + random(a.song.end - a.song.start)),
      start: maybe(b.song.start + random(b.song.end - b.song.start)),
      shift: maybe([random(1) - 0.5, random(1) - 0.5] as [number, number]),
    };
    const earliest = random(1) < 0.5 ? a.song.start + random(a.song.end - a.song.start) : undefined;
    const now = { earliest, soon: earliest !== undefined && random(1) < 0.5, unsteady: random(1) < 0.3 };
    const join = planJoin(a, b, choice, now);
    const about = JSON.stringify({ a: a.song, b: b.song, choice, now, join });
    expect(join.plan.overlap, about).toBeGreaterThan(0);
    expect(join.leave, about).toBeGreaterThanOrEqual((earliest ?? 0) - 1e-6);
    expect(join.leave + join.plan.overlap, about).toBeLessThanOrEqual(a.song.end + 0.2);
    expect(join.start, about).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(join.leave + join.start + join.plan.overlap), about).toBe(true);
  }
});

test('jump points are the sure starts of new parts, once each', () => {
  const { look: set } = part(0, 100);
  const points = jumpPoints(set!);
  expect(points.every((time, i) => i === 0 || time - points[i - 1] > 1)).toBe(true);
  expect(points.length).toBeGreaterThan(100);
  expect(jumpPoints(look(300, [stretch(0, 300, { sure: 0.5 })]))).toEqual([]);
  const near = stretchAt(set!, 1000)!;
  expect(Math.abs((near.from + near.to) / 2 - 1000)).toBeLessThanOrEqual(30);
  expect(barTime(near.grid, 1)).toBeGreaterThanOrEqual(near.from);
});

/** Loud from 40 to 90 seconds, and quiet around it. */
const swelling = () => new Uint8Array(200 * 200).map((_, i) => (i >= 40 * 200 && i < 90 * 200 ? 200 : 60));

test('finds the moments where the music gets louder or quieter for good', () => {
  const found = loudnessChanges(swelling());
  expect(found.map(({ time }) => time)).toEqual([40, 90]);
  expect(loudnessChanges(new Uint8Array(200 * 200).fill(200))).toEqual([]);
  // A short stop is no change, nor is a file of a second or two.
  expect(loudnessChanges(new Uint8Array(200 * 200).fill(200).fill(0, 20_000, 20_100))).toEqual([]);
  expect(loudnessChanges(new Uint8Array(300))).toEqual([]);
});

test('places worth jumping to are the sure ones, and then those where the music seems to change', () => {
  const sure = whole('a', 200).look!;
  expect(spots(sure).every((spot) => spot.sure)).toBe(true);
  expect(spots(sure).map(({ time }) => time)).toEqual(jumpPoints(sure));
  const vague: Look = { ...look(200, [{ ...stretch(0, 200), sure: [], phrases: [] }]), levels: swelling() };
  expect(jumpPoints(vague)).toEqual([]);
  expect(spots(vague)).toEqual([{ time: 40, sure: false }, { time: 90, sure: false }]);
});

test('every place to meet is where the songs really meet once it is picked', () => {
  const vague: Side = { song: whole('v', 200).song, look: { ...look(200, [{ ...stretch(0, 200), sure: [], phrases: [] }]), levels: swelling() } };
  const loud: Side = { ...whole('l', 200, { offset: 0.9 }), look: { ...whole('l', 200, { offset: 0.9 }).look!, levels: swelling() } };
  for (const other of [vague, loud, whole('w', 200, { bpm: 124 }), part(600, 900)]) {
    for (const style of ['blend', 'fade', 'echo', 'cut'] as const) {
      for (const shift of [undefined, [0.07, 0.07] as [number, number]]) {
        const { onBars } = planJoin(other, other, { style, shift });
        const places = meetingSpots(other, onBars, shift?.[0]);
        expect(places.length).toBeGreaterThan(1);
        for (const { time } of places) {
          expect(planJoin(whole('a', 200), other, { style, start: time, shift: shift && [0, shift[1]] }).start).toBeCloseTo(time, 5);
          if (time < other.song.end - 20) expect(planJoin(other, whole('b', 200), { style, leave: time, shift: shift && [shift[0], 0] }).leave).toBeCloseTo(time, 5);
        }
      }
    }
  }
});
