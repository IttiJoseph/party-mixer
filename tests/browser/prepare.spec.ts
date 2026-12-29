import { expect, test } from '@playwright/test';
import type {} from './harness';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/browser/harness.html');
  await page.waitForFunction(() => window.h !== undefined, undefined, { timeout: 10_000 });
});

test('beats land within 20 ms while stretched and gliding', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { clicks, clickTimes, planMix, prepareIncoming, timeAt } = window.h;
    const song = clicks(125, 60, 1, 44100, 2);
    const plan = planMix(
      { grid: { bpm: 120, firstBar: 0 }, duration: 200 },
      { grid: { bpm: 125, firstBar: 1 }, duration: song.duration },
      { leaveBar: 1, startBar: 3, bars: 8 },
    );
    const { audio } = await prepareIncoming(song, plan);

    const expected: number[] = [];
    for (let k = 0; 1 + k * 0.48 < song.duration; k++) {
      const position = 1 + k * 0.48 - plan.startB;
      if (position < -1e-9) continue;
      const time = timeAt(plan.curve, Math.max(0, position));
      // A click needs a moment to sound before the render stops.
      if (time < plan.renderSeconds - 0.1) expected.push(time);
    }
    const measured = clickTimes(audio, expected);
    const errors = measured.map((time, i) => Math.abs(time - expected[i]));
    return {
      curve: plan.curve,
      length: audio.length,
      wanted: Math.round(plan.renderSeconds * 44100),
      beats: errors.length,
      worst: Math.max(...errors),
    };
  });

  console.log(`beats: ${result.beats}, worst error ${(result.worst * 1000).toFixed(2)} ms`);
  expect(result.curve).toEqual({ rate: 0.96, hold: 16, glide: 30 });
  expect(result.length).toBe(result.wanted);
  expect(result.beats).toBeGreaterThan(90);
  expect(result.worst).toBeLessThanOrEqual(0.02);
});

test('pitch does not change', async ({ page }) => {
  const strongest = await page.evaluate(async () => {
    const { planMix, prepareIncoming } = window.h;
    const sampleRate = 44100;
    const song = new AudioBuffer({ length: 60 * sampleRate, sampleRate, numberOfChannels: 2 });
    for (let c = 0; c < 2; c++) {
      song.getChannelData(c).forEach((_, i, data) => (data[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / sampleRate)));
    }
    const plan = planMix(
      { grid: { bpm: 93, firstBar: 0 }, duration: 200 },
      { grid: { bpm: 100, firstBar: 0 }, duration: song.duration },
      { leaveBar: 1, startBar: 1, bars: 2 },
    );
    const { audio } = await prepareIncoming(song, plan);

    // Two seconds from the part held at the slower speed.
    const slice = audio.getChannelData(0).subarray(2 * sampleRate, 4 * sampleRate);
    let best = 0;
    let most = 0;
    for (let hz = 300; hz <= 600; hz += 0.25) {
      let re = 0;
      let im = 0;
      for (let i = 0; i < slice.length; i++) {
        const angle = (2 * Math.PI * hz * i) / sampleRate;
        re += slice[i] * Math.cos(angle);
        im += slice[i] * Math.sin(angle);
      }
      const power = re * re + im * im;
      if (power > most) {
        most = power;
        best = hz;
      }
    }
    return best;
  });

  console.log(`strongest frequency: ${strongest} Hz`);
  expect(Math.abs(strongest - 440)).toBeLessThanOrEqual(2);
});

test('mono songs fill both channels', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { clicks, planMix, prepareIncoming } = window.h;
    const song = clicks(125, 60, 0, 48000, 1);
    const plan = planMix(
      { grid: { bpm: 120, firstBar: 0 }, duration: 200 },
      { grid: { bpm: 125, firstBar: 0 }, duration: song.duration },
      { leaveBar: 1, startBar: 1, bars: 2 },
    );
    const { audio } = await prepareIncoming(song, plan);
    return {
      sampleRate: audio.sampleRate,
      rms: Array.from({ length: audio.numberOfChannels }, (_, c) => {
        const data = audio.getChannelData(c);
        return Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);
      }),
    };
  });

  expect(result.sampleRate).toBe(48000);
  expect(result.rms).toHaveLength(2);
  for (const rms of result.rms) expect(rms).toBeGreaterThan(0.01);
});

test('joins the original closely', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { clicks, planMix, prepareIncoming, timeAt } = window.h;
    const sampleRate = 44100;
    const song = clicks(125, 60, 1, sampleRate, 2);
    for (let c = 0; c < 2; c++) {
      song.getChannelData(c).forEach((v, i, data) => (data[i] = v + 0.3 * Math.sin((2 * Math.PI * 220 * i) / sampleRate)));
    }
    const plan = planMix(
      { grid: { bpm: 120, firstBar: 0 }, duration: 200 },
      { grid: { bpm: 125, firstBar: 1 }, duration: song.duration },
      { leaveBar: 1, startBar: 3, bars: 8 },
    );
    const { audio, joinOffset } = await prepareIncoming(song, plan);

    const join = plan.curve.hold + plan.curve.glide + 0.5;
    // Where the original is when the prepared audio reaches `join`: past the glide both run at natural speed.
    let low = 0;
    let high = song.duration;
    for (let i = 0; i < 60; i++) {
      const middle = (low + high) / 2;
      if (timeAt(plan.curve, middle) < join) low = middle;
      else high = middle;
    }
    const a = Math.round(join * sampleRate);
    const b = Math.round((plan.startB + low + joinOffset) * sampleRate);
    const prepared = audio.getChannelData(0);
    const original = song.getChannelData(0);
    let dot = 0;
    let p = 0;
    let q = 0;
    for (let i = 0; i < 0.4 * sampleRate; i++) {
      dot += prepared[a + i] * original[b + i];
      p += prepared[a + i] ** 2;
      q += original[b + i] ** 2;
    }
    return { joinOffset, correlation: dot / Math.sqrt(p * q) };
  });

  console.log(`join offset ${(result.joinOffset * 1000).toFixed(2)} ms, correlation ${result.correlation.toFixed(4)}`);
  expect(Math.abs(result.joinOffset)).toBeLessThanOrEqual(0.0151);
  expect(result.correlation).toBeGreaterThan(0.9);
});

test('does not look for a join when the song ends first', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { clicks, planMix, prepareIncoming } = window.h;
    const song = clicks(125, 30, 0, 44100, 2);
    const plan = planMix(
      { grid: { bpm: 120, firstBar: 0 }, duration: 200 },
      { grid: { bpm: 125, firstBar: 0 }, duration: song.duration },
      { leaveBar: 1, startBar: 1, bars: 8 },
    );
    const { audio, joinOffset } = await prepareIncoming(song, plan);
    return {
      joinsOriginal: plan.joinsOriginal,
      joinOffset,
      length: audio.length,
      wanted: Math.round(plan.renderSeconds * 44100),
    };
  });

  expect(result.joinsOriginal).toBe(false);
  expect(result.joinOffset).toBe(0);
  expect(result.length).toBe(result.wanted);
});
