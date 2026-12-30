import { expect, test } from '@playwright/test';
import { clicks, text, wav } from './sounds';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/browser/harness.html');
  await page.waitForFunction(() => window.h);
});

const song = [...wav(clicks(120, 25))];

test('streams a file in pieces that join up exactly', async ({ page }) => {
  const worst = await page.evaluate(async (bytes) => {
    const reader = await window.h.Reader.open(new Blob([new Uint8Array(bytes)]));
    const [whole] = await reader.read(48000, 48000 * 20);
    let at = 0;
    let most = 0;
    for await (const [left] of reader.stream(48000, 50001)) {
      for (let i = 0; i < left.length && at < whole.length; i++, at++) most = Math.max(most, Math.abs(left[i] - whole[at]));
      if (at >= whole.length) break;
    }
    reader.close();
    return most;
  }, song);
  expect(worst).toBe(0);
});

test('is silent after the end, and before the start', async ({ page }) => {
  const [before, during, after] = await page.evaluate(async (bytes) => {
    const reader = await window.h.Reader.open(new Blob([new Uint8Array(bytes)]));
    const loudest = async (from: number, to: number) => (await reader.read(from * 48000, to * 48000))[0].reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    return [await loudest(-2, -1), await loudest(24, 26), await loudest(26, 28)];
  }, song);
  expect(before).toBe(0);
  expect(during).toBeGreaterThan(0.3);
  expect(after).toBe(0);
});

test('scans the whole file, one piece at a time', async ({ page }) => {
  const lengths = await page.evaluate(async (bytes) => {
    const reader = await window.h.Reader.open(new Blob([new Uint8Array(bytes)]));
    const list: number[] = [];
    for await (const { mono, rate } of reader.scan(10)) list.push(mono.length / rate);
    return list;
  }, song);
  expect(lengths).toEqual([10, 10, 5]);
});

test('refuses a file without sound', async ({ page }) => {
  const failed = page.evaluate((bytes) => window.h.Reader.open(new Blob([new Uint8Array(bytes)])), [...text('not music')]);
  await expect(failed).rejects.toThrow();
});

test('says so when a file breaks off before its time, instead of going on in silence', async ({ page }) => {
  const { duration, heard, error } = await page.evaluate(async () => {
    const reader = await window.h.Reader.open(await window.h.halfFile(60));
    let heard = 0;
    try {
      for await (const [left] of reader.stream(0, 5 * 48000)) {
        if (left.subarray(-4800).every((v) => Math.abs(v) < 1e-3) || heard > 70) break;
        heard += 5;
      }
      return { duration: reader.facts.duration, heard, error: '' };
    } catch (problem) {
      return { duration: reader.facts.duration, heard, error: String(problem) };
    }
  });
  expect(duration).toBeGreaterThan(59);
  expect(error).toContain('breaks off');
  expect(heard).toBeGreaterThanOrEqual(20);
  expect(heard).toBeLessThanOrEqual(30);
});
