import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/browser/harness.html');
  await page.waitForFunction(() => window.h);
});

type Night = Parameters<typeof window.h.playNight>[0];

/** Plays a night, and looks for flaws between two moments, when given. */
const play = (page: Page, night: Night, clean?: [number, number]) =>
  page.evaluate(
    async ([made, span]) => {
      const { audio, ...rest } = await window.h.playNight(made);
      const levels = Array.from({ length: Math.floor(audio.duration) }, (_, i) => window.h.peak(audio, i, i + 1));
      return { ...rest, levels, flaws: span && window.h.flaws(audio, ...span) };
    },
    [night, clean] as const,
  );

/** A 100 Hz tone at this level bends by no more than this from one sample to the next. A click bends far more. */
const SMOOTH = 0.0006;

test('streams a long song in pieces without a gap or a click', async ({ page }) => {
  const { flaws, late } = await play(page, { files: { long: { duration: 400, hz: 100 } }, queue: [{ file: 'long', start: 100, end: 300 }], seconds: 180 }, [0.2, 179]);
  expect(flaws!.jump).toBeLessThan(SMOOTH);
  expect(flaws!.silence).toBeLessThan(0.001);
  expect(late).toBe(0);
});

test('pieces that follow on from each other play as recorded', async ({ page }) => {
  const files = { set: { duration: 400, hz: 100 } };
  const queue = [{ file: 'set', start: 100, end: 130 }, { file: 'set', start: 130, end: 145.5 }, { file: 'set', start: 145.5, end: 190 }];
  const { flaws, on } = await play(page, { files, queue, seconds: 80 }, [0.2, 79]);
  expect(flaws!.jump).toBeLessThan(SMOOTH);
  expect(flaws!.silence).toBeLessThan(0.001);
  expect(on.map(({ row }) => row)).toEqual(['set', ]);
});

test('crosses over at the picked end, without a gap or a click, one song after another', async ({ page }) => {
  const files = { a: { duration: 300, hz: 100 }, b: { duration: 300, hz: 80 }, c: { duration: 300, hz: 60 } };
  const queue = [{ file: 'a', start: 50, end: 90 }, { file: 'b', start: 20, end: 60 }, { file: 'c', start: 10, end: 50 }];
  const { flaws, on, levels, log } = await play(page, { files, queue, seconds: 120 }, [0.2, 100]);
  expect(log.map(({ style }) => style)).toEqual(['fade', 'fade']);
  expect(flaws!.jump).toBeLessThan(2 * SMOOTH);
  expect(flaws!.silence).toBeLessThan(0.001);
  // a: 40 s, then b and c with 8 s of each shared.
  expect(on.map(({ row }) => row)).toEqual(['a', 'b', 'c', undefined]);
  expect(on.at(-1)!.at).toBeGreaterThan(103.9);
  expect(on.at(-1)!.at).toBeLessThan(104.8);
  // The last one fades out, and then there is silence.
  expect(levels[103]).toBeLessThan(0.2);
  expect(levels[106]).toBe(0);
});

test('beats stay in step through a blend at another speed, and after it', async ({ page }) => {
  const files = { a: { duration: 240, bpm: 120, known: true }, b: { duration: 240, bpm: 126, known: true } };
  const result = await page.evaluate(async (files) => {
    const { audio, log, on } = await window.h.playNight({ files, queue: [{ file: 'a', start: 100, end: 164 }, { file: 'b' }], seconds: 150 });
    // The first song's beats are every half second. When they blend, the second's fall in the same places.
    const expected = Array.from({ length: 300 }, (_, i) => 0.1 + i / 2);
    const times = window.h.clickTimes(audio, expected);
    // From there the second song goes back to its own speed, and its beats with it.
    const [{ start, curve, leave }] = log;
    const beats = Array.from({ length: 230 }, (_, i) => (i * 60) / 126).filter((beat) => beat > start! + 20 && beat < start! + 80);
    const own = beats.map((beat) => 0.1 + leave! - 100 + window.h.timeAt(curve!, beat - start!));
    const heard = window.h.clickTimes(audio, own);
    return { log, off: times.map((time, i) => time - expected[i]), after: heard.map((time, i) => time - own[i]) };
  }, files);
  const [{ style, leave, overlap }] = result.log;
  expect(style).toBe('blend');
  expect(leave! + overlap!).toBeCloseTo(164, 1);
  const from = Math.round((leave! - 100) * 2);
  const during = result.off.slice(from + 1, from + 2 * overlap! - 1);
  expect(Math.max(...during.map(Math.abs))).toBeLessThan(0.02);
  expect(result.after.length).toBeGreaterThan(100);
  expect(Math.max(...result.after.map(Math.abs))).toBeLessThan(0.02);
});

test('skips at the next bar, a few seconds after being asked', async ({ page }) => {
  const files = { a: { duration: 240, bpm: 120, known: true }, b: { duration: 240, bpm: 120, known: true } };
  const { log, on } = await play(page, { files, queue: [{ file: 'a' }, { file: 'b' }], seconds: 60, acts: [{ at: 20, skip: true }] });
  expect(log).toHaveLength(1);
  // It starts on a bar: every 2 s.
  expect(log[0].leave! % 2).toBeCloseTo(0, 5);
  const turned = on.find(({ row }) => row === 'b')!.at;
  expect(turned).toBeGreaterThan(20);
  expect(turned).toBeLessThan(32);
});

test('an edit redoes the change-over, however late, until it is locked', async ({ page }) => {
  const files = { a: { duration: 240, hz: 100 }, b: { duration: 240, hz: 80 }, c: { duration: 240, hz: 60 } };
  const queue = [{ file: 'a', start: 0, end: 60 }, { file: 'b', start: 0, end: 60 }];
  // The change-over starts at 52 s, so it is locked from 48 s on.
  const early = await play(page, { files, queue, seconds: 80, acts: [{ at: 47, insert: { file: 'c', start: 30, end: 90 } }] }, [0.2, 79]);
  expect(early.log.map(({ row }) => row)).toEqual(['c']);
  expect(early.flaws!.silence).toBeLessThan(0.001);
  expect(early.flaws!.jump).toBeLessThan(2 * SMOOTH);
  const locked = await play(page, { files, queue, seconds: 80, acts: [{ at: 50, insert: { file: 'c', start: 30, end: 90 } }] }, [0.2, 79]);
  expect(locked.log[0].row).toBe('b');
  expect(locked.left).toEqual(['c']);
});

test('taking everything out lets the song end by itself, and a late one still comes in', async ({ page }) => {
  const files = { a: { duration: 240, hz: 100 }, b: { duration: 240, hz: 80 } };
  const queue = [{ file: 'a', start: 0, end: 40 }, { file: 'b', start: 0, end: 60 }];
  const empty = await play(page, { files, queue, seconds: 60, acts: [{ at: 20, clear: true }] });
  expect(empty.on.at(-1)!.row).toBeUndefined();
  expect(empty.on.at(-1)!.at).toBeCloseTo(40.25, 0);
  const late = await play(page, { files, queue, seconds: 80, acts: [{ at: 20, clear: true }, { at: 38, insert: { file: 'b', start: 5, end: 60 } }] }, [41.5, 79]);
  expect(late.on.map(({ row }) => row)).toEqual(['a', 'b']);
  expect(late.flaws!.silence).toBeLessThan(0.001);
});

test('passes over a file that fails, and leaves one that breaks while playing', async ({ page }) => {
  const files = { a: { duration: 240, hz: 100 }, bad: { duration: 240, hz: 50, breaks: 0 }, half: { duration: 240, hz: 80, breaks: 40 }, c: { duration: 240, hz: 60 } };
  const queue = [{ file: 'a', start: 0, end: 30 }, { file: 'bad' }, { file: 'half' }, { file: 'c' }];
  const { on, failed, flaws, left } = await play(page, { files, queue, seconds: 120 }, [0.2, 119]);
  expect(on.map(({ row }) => row)).toEqual(['a', 'half', 'c']);
  expect(failed).toEqual(['bad']);
  expect(left).toEqual(['bad']);
  expect(flaws!.silence).toBeLessThan(0.001);
});

test('every style goes from one song to the next without silence', async ({ page }) => {
  const files = { a: { duration: 240, hz: 100, known: true }, b: { duration: 240, hz: 80, known: true } };
  for (const style of ['blend', 'fade', 'bass', 'echo', 'sweep', 'cut'] as const) {
    const { log, flaws, on } = await play(page, { files, queue: [{ file: 'a', start: 0, end: 40 }, { file: 'b', start: 0, end: 60, choice: { style } }], seconds: 60 }, [0.2, 59]);
    expect(log[0].style).toBe(style);
    expect(on.map(({ row }) => row)).toEqual(['a', 'b']);
    expect(flaws!.silence, style).toBeLessThan(0.01);
  }
});

test('very short pieces, quick skips and slow disks don’t stop the music', async ({ page }) => {
  const files = {
    a: { duration: 240, hz: 100, known: true, slow: 60 },
    b: { duration: 240, hz: 80, known: true, slow: 60 },
    c: { duration: 240, hz: 60, slow: 60 },
  };
  const queue = [
    { file: 'a', start: 0, end: 12 }, { file: 'b', start: 30, end: 36 }, { file: 'c', start: 10, end: 15 }, { file: 'a', start: 50, end: 53 },
    { file: 'b', start: 80, end: 120 }, { file: 'c' }, { file: 'a' }, { file: 'b' }, { file: 'c' },
  ];
  const acts = [40, 41, 47, 53, 54, 70].map((at) => ({ at, skip: true as const }));
  const { flaws, on, late } = await play(page, { files, queue, seconds: 120, acts }, [0.2, 119]);
  expect(flaws!.silence).toBeLessThan(0.03);
  expect(late).toBe(0);
  expect(on.length).toBeGreaterThan(6);
});

test('no change-over starts with a click, whenever it starts', async ({ page }) => {
  // Times are rounded to whole samples, so many are tried.
  const files = { a: { duration: 240, hz: 100 }, b: { duration: 240, hz: 80 } };
  for (let i = 0; i < 16; i++) {
    const end = 12 + i / 10;
    const { flaws } = await play(page, { files, queue: [{ file: 'a', start: 0, end }, { file: 'b', start: 30.003, end: 90 }], seconds: 15 }, [0.2, 14]);
    expect(flaws!.jump, `after ${end} s`).toBeLessThan(2 * SMOOTH);
  }
});

test('a song added at the last moment still starts in time from a slow disk', async ({ page }) => {
  const files = { a: { duration: 240, hz: 100, known: true, grid: 120 }, b: { duration: 240, hz: 80, known: true, grid: 126, lag: 2.5 } };
  const night = { files, queue: [{ file: 'a', start: 200, end: 240 }], acts: [{ at: 34, insert: { file: 'b', start: 10.3, end: 100 } }], seconds: 48, pace: 50 };
  const { flaws, on } = await play(page, night, [0.2, 47]);
  expect(on.map(({ row }) => row)).toEqual(['a', 'b']);
  expect(flaws!.silence).toBeLessThan(0.1);
});

test('moves ahead and back in the song that is on, without a click, and the change-over still comes as planned', async ({ page }) => {
  const files = { a: { duration: 240, hz: 100 }, b: { duration: 240, hz: 80 } };
  const queue = [{ file: 'a', start: 10, end: 80 }, { file: 'b', start: 30, end: 90 }];
  const jumps = [{ at: 10, jump: 5 }, { at: 15, jump: -5 }, { at: 20, jump: -50 }, { at: 25, jump: 5 }, { at: 25, jump: 5 }, { at: 25, jump: 5 }];
  const { heard, log, flaws, late } = await play(page, { files, queue, seconds: 80, acts: jumps }, [0.2, 79]);
  const at = (seconds: number) => heard[Math.round(seconds * 4) - 1];
  // It started at 10 in its file.
  expect(at(9)).toBeCloseTo(19, 0);
  expect(at(12)).toBeCloseTo(27, 0);
  expect(at(17)).toBeCloseTo(27, 0);
  // No further back than where it was picked to start.
  expect(at(22)).toBeCloseTo(12, 0);
  // Presses in quick succession add up.
  expect(at(27)).toBeCloseTo(32, 0);
  expect(log).toHaveLength(1);
  expect(log[0].leave).toBeCloseTo(72, 1);
  expect(flaws!.silence).toBeLessThan(0.03);
  expect(flaws!.jump).toBeLessThan(5 * SMOOTH);
  expect(late).toBe(0);
});

test('moving ahead stops short of the change-over, and does nothing during it', async ({ page }) => {
  const files = { a: { duration: 240, hz: 100 }, b: { duration: 240, hz: 80 } };
  const queue = [{ file: 'a', start: 0, end: 60 }, { file: 'b', start: 0, end: 60 }];
  const presses = [...Array.from({ length: 14 }, (_, i) => ({ at: 5 + i / 4, jump: 5 })), { at: 14, jump: -5 }];
  const { heard, log, on, flaws } = await play(page, { files, queue, seconds: 40, acts: presses, pace: 20 }, [0.2, 39]);
  expect(heard[8.5 * 4]).toBeGreaterThan(44);
  expect(heard[8.5 * 4]).toBeLessThan(48);
  expect(log).toHaveLength(1);
  expect(log[0].leave).toBeCloseTo(52, 1);
  expect(on.map(({ row }) => row)).toEqual(['a', 'b']);
  expect(flaws!.silence).toBeLessThan(0.03);
});

test('moving right after a change-over leaves the song before behind', async ({ page }) => {
  const files = { a: { duration: 240, hz: 100, known: true, grid: 120 }, b: { duration: 240, hz: 80, known: true, grid: 124 } };
  const { on, heard, flaws, failed } = await play(page, { files, queue: [{ file: 'a', start: 0, end: 60 }, { file: 'b', start: 0, end: 200 }], seconds: 80, acts: [{ at: 54, jump: 5 }, { at: 56, jump: -5 }] }, [0.2, 79]);
  expect(on.map(({ row }) => row)).toEqual(['a', 'b']);
  expect(failed).toEqual([]);
  expect(heard.at(-1)).toBeGreaterThan(20);
  expect(flaws!.silence).toBeLessThan(0.03);
});
