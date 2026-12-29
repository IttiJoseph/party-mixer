import { expect, test } from '@playwright/test';
import type {} from './harness';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/browser/harness.html');
  await page.waitForFunction(() => window.h !== undefined, undefined, { timeout: 10_000 });
});

test('alternates faded excerpts, lines each up early, lets go of old ones and ends on time', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { tone, peak, planMix, prepareIncoming, Repeat } = window.h;
    const songs = [tone(440, 60, 48000), tone(330, 60, 48000)];
    const directions = await Promise.all(
      [0, 1].map(async (from) => {
        const a = songs[from];
        const b = songs[1 - from];
        const grid = { bpm: 120, firstBar: 0 };
        const plan = planMix({ grid, duration: 60 }, { grid, duration: 60 }, { leaveBar: 9, startBar: 1, bars: 1 });
        return { a: { buffer: a, gain: 1 }, b: { buffer: b, gain: 1 }, plan, prepared: await prepareIncoming(b, plan) };
      }),
    );

    const context = new OfflineAudioContext(2, 140 * 48000, 48000);
    // 120 s of repeating: two whole excerpts of 52 s, and a third cut short.
    const repeat = new Repeat(context, context.destination, directions, 0, 120);
    const seen: { direction: number; startsAt: number; endsAt: number; noticed: number }[] = [];
    let mostHeld = 0;
    const tick = () => {
      repeat.tick();
      mostHeld = Math.max(mostHeld, repeat.excerpts.length);
      for (const { direction, startsAt, endsAt } of repeat.excerpts) {
        if (!seen.some((e) => e.startsAt === startsAt)) {
          seen.push({ direction, startsAt, endsAt, noticed: context.currentTime });
        }
      }
    };
    tick();
    for (let t = 1; t < 140; t++) {
      void context.suspend(t).then(() => {
        tick();
        void context.resume();
      });
    }
    const audio = await context.startRendering();
    tick();
    return {
      seen,
      mostHeld,
      left: repeat.excerpts.length,
      // Just either side of the join between the first two excerpts.
      join: peak(audio, 51.99, 52.01),
      halfFaded: peak(audio, 52.45, 52.55),
      full: peak(audio, 53.5, 54),
      lastSecond: peak(audio, 118.5, 118.9),
      after: peak(audio, 120.01, 140),
    };
  });

  expect(result.seen.map((e) => [e.direction, e.startsAt, e.endsAt])).toEqual([
    [0, 0, 52],
    [1, 52, 104],
    [0, 104, 120],
  ]);
  for (const excerpt of result.seen.slice(1)) expect(excerpt.startsAt - excerpt.noticed).toBeGreaterThanOrEqual(20);
  expect(result.mostHeld).toBeLessThanOrEqual(2);
  expect(result.left).toBe(0);
  expect(result.join).toBeLessThan(0.02);
  expect(result.halfFaded).toBeGreaterThan(0.2);
  expect(result.halfFaded).toBeLessThan(0.35);
  expect(result.full).toBeGreaterThan(0.45);
  expect(result.lastSecond).toBeGreaterThan(0.2);
  expect(result.after).toBe(0);
});
