import { expect, test, type Page } from '@playwright/test';
import type { Style } from '../../src/audio/play';
import type {} from './harness';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/browser/harness.html');
  await page.waitForFunction(() => window.h !== undefined, undefined, { timeout: 10_000 });
});

// 125 BPM has song B slowed down, 113 BPM has it sped up.
for (const bpm of [125, 113]) {
  test(`both songs' beats stay in step, song B at ${bpm} BPM`, async ({ page }) => {
    const result = await page.evaluate(async (bpm) => {
      const { clicks, clickTimes, planMix, prepareIncoming, renderMix } = window.h;
      const a = clicks(120, 40, 1, 48000, 2);
      const b = clicks(bpm, 90, 1, 44100, 2);
      const plan = planMix(
        { grid: { bpm: 120, firstBar: 1 }, duration: a.duration },
        { grid: { bpm, firstBar: 1 }, duration: b.duration },
        { leaveBar: 5, startBar: 3, bars: 8 },
      );
      const prepared = await prepareIncoming(b, plan);
      const timing = { when: 0.5, leadIn: 4 };
      const mixAt = timing.when + timing.leadIn;
      const seconds = mixAt + plan.overlap + 1;
      const onlyA = await renderMix({ buffer: a, gain: 1 }, { buffer: b, gain: 0 }, plan, prepared, timing, seconds);
      const onlyB = await renderMix({ buffer: a, gain: 0 }, { buffer: b, gain: 1 }, plan, prepared, timing, seconds);

      // Song B is still silent on the very first beat of the blend, so start at the second.
      const expected = Array.from({ length: 31 }, (_, k) => mixAt + (k + 1) * 0.5);
      const beatsA = clickTimes(onlyA.audio, expected);
      const beatsB = clickTimes(onlyB.audio, expected);
      return {
        rate: plan.curve.rate,
        mixAt: onlyA.mixAt,
        apart: Math.max(...beatsA.map((time, i) => Math.abs(time - beatsB[i]))),
        offA: Math.max(...beatsA.map((time, i) => Math.abs(time - expected[i]))),
      };
    }, bpm);

    expect(result.rate).toBeCloseTo(120 / bpm, 9);
    expect(result.mixAt).toBe(4.5);
    expect(result.offA).toBeLessThanOrEqual(0.02);
    expect(result.apart).toBeLessThanOrEqual(0.02);
  });
}

test('no silence or jump at the join', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { clicks, tone, planMix, prepareIncoming, renderMix } = window.h;
    const a = clicks(120, 40, 0, 48000, 2);
    const b = tone(440, 90, 44100);
    const plan = planMix(
      { grid: { bpm: 120, firstBar: 0 }, duration: a.duration },
      { grid: { bpm: 125, firstBar: 0 }, duration: b.duration },
      { leaveBar: 5, startBar: 3, bars: 4 },
    );
    const prepared = await prepareIncoming(b, plan);
    const timing = { when: 0, leadIn: 2 };
    const join = timing.leadIn + plan.curve.hold + plan.curve.glide + 0.5;
    const { audio } = await renderMix({ buffer: a, gain: 0 }, { buffer: b, gain: 1 }, plan, prepared, timing, join + 2);

    const data = audio.getChannelData(0);
    const size = 0.02 * audio.sampleRate;
    const levels: number[] = [];
    for (let i = 0; i < 100; i++) {
      const start = Math.round((join - 1) * audio.sampleRate) + i * size;
      levels.push(Math.sqrt(data.subarray(start, start + size).reduce((sum, v) => sum + v * v, 0) / size));
    }
    const average = levels.reduce((sum, v) => sum + v, 0) / levels.length;
    const changes = levels.map((level) => 20 * Math.log10(level / average));
    return { average, lowest: Math.min(...changes), highest: Math.max(...changes) };
  });

  expect(result.average).toBeGreaterThan(0.2);
  expect(result.lowest).toBeGreaterThanOrEqual(-1.5);
  expect(result.highest).toBeLessThanOrEqual(1.5);
});

test('beats stay on time after rejoining the original', async ({ page }) => {
  const worst = await page.evaluate(async () => {
    const { clicks, clickTimes, planMix, prepareIncoming, renderMix, timeAt } = window.h;
    const a = clicks(120, 40, 0, 48000, 2);
    const b = clicks(125, 90, 1, 44100, 2);
    const plan = planMix(
      { grid: { bpm: 120, firstBar: 0 }, duration: a.duration },
      { grid: { bpm: 125, firstBar: 1 }, duration: b.duration },
      { leaveBar: 5, startBar: 3, bars: 4 },
    );
    const prepared = await prepareIncoming(b, plan);
    const timing = { when: 0, leadIn: 2 };
    const join = plan.curve.hold + plan.curve.glide + 0.5;
    const { audio } = await renderMix({ buffer: a, gain: 0 }, { buffer: b, gain: 1 }, plan, prepared, timing, join + 8);

    // Song B's beats in the five seconds after the join.
    const expected: number[] = [];
    for (let k = 0; 1 + k * 0.48 < b.duration; k++) {
      const time = timeAt(plan.curve, 1 + k * 0.48 - plan.startB);
      if (time > join + 0.1 && time < join + 5) expected.push(timing.leadIn + time);
    }
    const measured = clickTimes(audio, expected);
    return { beats: expected.length, error: Math.max(...measured.map((time, i) => Math.abs(time - expected[i]))) };
  });

  expect(worst.beats).toBeGreaterThan(8);
  expect(worst.error).toBeLessThanOrEqual(0.02);
});

for (const { name, seconds, joins } of [
  { name: 'song B ending early plays to its end', seconds: 30, joins: false },
  { name: 'song B plays to its end after rejoining the original', seconds: 60, joins: true },
]) {
  test(name, async ({ page }) => {
    const result = await page.evaluate(async (seconds) => {
      const { clicks, tone, peak, planMix, prepareIncoming, renderMix } = window.h;
      const a = clicks(120, 40, 0, 48000, 2);
      const b = tone(440, seconds, 44100);
      const plan = planMix(
        { grid: { bpm: 120, firstBar: 0 }, duration: a.duration },
        { grid: { bpm: 125, firstBar: 0 }, duration: b.duration },
        { leaveBar: 5, startBar: 1, bars: 4 },
      );
      const prepared = await prepareIncoming(b, plan);
      const timing = { when: 0, leadIn: 2 };
      const length = timing.leadIn + seconds + 5;
      const { audio, endsAt } = await renderMix({ buffer: a, gain: 1 }, { buffer: b, gain: 1 }, plan, prepared, timing, length);
      return {
        joinsOriginal: plan.joinsOriginal,
        endsAt,
        before: peak(audio, endsAt - 0.1, endsAt - 0.05),
        after: peak(audio, endsAt + 0.02, audio.duration),
      };
    }, seconds);

    expect(result.joinsOriginal).toBe(joins);
    // Song B is slowed for the first part, so it ends a little later than its own length.
    expect(result.endsAt).toBeGreaterThan(2 + seconds);
    expect(result.before).toBeGreaterThan(0.2);
    expect(result.after).toBeLessThan(1e-4);
  });
}

test('song A starts at its beginning when the lead-in is longer than what comes before', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { tone, peak, planMix, prepareIncoming, renderMix } = window.h;
    const a = tone(440, 40, 48000);
    const b = tone(330, 30, 44100);
    const plan = planMix(
      { grid: { bpm: 120, firstBar: 0 }, duration: a.duration },
      { grid: { bpm: 120, firstBar: 0 }, duration: b.duration },
      { leaveBar: 2, startBar: 1, bars: 2 },
    );
    const prepared = await prepareIncoming(b, plan);
    // Song A has 2 s before its leave point, so 10 s of lead-in leaves 8 s of quiet first.
    const timing = { when: 1, leadIn: 10 };
    const { audio, mixAt } = await renderMix({ buffer: a, gain: 1 }, { buffer: b, gain: 0 }, plan, prepared, timing, 20);
    return {
      mixAt,
      quiet: peak(audio, 0, 8.99),
      playing: peak(audio, 9.01, 9.1),
      // Song A is gone once the 4 s overlap is over.
      over: peak(audio, mixAt + 4.01, 20),
    };
  });

  expect(result.mixAt).toBe(11);
  expect(result.quiet).toBe(0);
  expect(result.playing).toBeGreaterThan(0.2);
  expect(result.over).toBeLessThan(1e-4);
});

test('stop silences everything and can be called again', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { tone, peak, planMix, prepareIncoming, scheduleMix } = window.h;
    const a = tone(440, 40, 48000);
    const b = tone(330, 90, 44100);
    const plan = planMix(
      { grid: { bpm: 120, firstBar: 0 }, duration: a.duration },
      { grid: { bpm: 120, firstBar: 0 }, duration: b.duration },
      { leaveBar: 3, startBar: 1, bars: 2 },
    );
    const prepared = await prepareIncoming(b, plan);
    const context = new OfflineAudioContext(2, 60 * 48000, 48000);
    const mix = scheduleMix(context, context.destination, { buffer: a, gain: 1 }, { buffer: b, gain: 1 }, plan, prepared, {
      when: 0,
      leadIn: 2,
    });
    // In the middle of the overlap, with the rejoin still to come.
    context.suspend(3).then(() => {
      mix.stop();
      mix.stop();
      context.resume();
    });
    const audio = await context.startRendering();
    // Once everything has ended.
    mix.stop();
    return { before: peak(audio, 2.9, 3), after: peak(audio, 3.01, 60) };
  });

  expect(result.before).toBeGreaterThan(0.2);
  expect(result.after).toBe(0);
});

/**
 * How loud each song is on its own, as a tone, around the given moments of a mix that starts at 2 s
 * and lasts 8 s. 1 is the tone's full level.
 */
async function levels(page: Page, style: Style, hz: number, times: number[]): Promise<{ a: number[]; b: number[] }> {
  return page.evaluate(
    async ({ style, hz, times }) => {
      const { tone, peak, planMix, prepareIncoming, renderMix } = window.h;
      const a = tone(hz, 40, 48000);
      const b = tone(hz, 60, 48000);
      const song = { grid: { bpm: 120, firstBar: 0 }, duration: 40 };
      const plan = planMix(song, { ...song, duration: 60 }, { leaveBar: 5, startBar: 3, bars: 4 });
      const prepared = await prepareIncoming(b, plan);
      const timing = { when: 0, leadIn: 2 };
      const measure = async (gainA: number, gainB: number) => {
        const { audio } = await renderMix(
          { buffer: a, gain: gainA }, { buffer: b, gain: gainB }, plan, prepared, timing, 14, style,
        );
        return times.map((time) => peak(audio, time - 0.05, time + 0.05) / 0.5);
      };
      return { a: await measure(1, 0), b: await measure(0, 1) };
    },
    { style, hz, times },
  );
}

test('bass swap plays one bass at a time and swaps halfway', async ({ page }) => {
  const bass = await levels(page, 'bass', 50, [1.5, 5.8, 6.7, 11]);
  expect(bass.a[0]).toBeCloseTo(1, 1);
  expect(bass.a[1]).toBeGreaterThan(0.9);
  expect(bass.b[1]).toBeLessThan(0.1);
  expect(bass.a[2]).toBeLessThan(0.1);
  expect(bass.b[2]).toBeGreaterThan(0.9);
  expect(bass.a[3]).toBe(0);

  const high = await levels(page, 'bass', 3000, [5.8, 6.2]);
  for (const level of [...high.a, ...high.b]) expect(level).toBeGreaterThan(0.85);
});

test('filter sweep thins song A out and opens song B up', async ({ page }) => {
  const low = await levels(page, 'sweep', 50, [1.5, 6, 11]);
  const high = await levels(page, 'sweep', 6000, [3.5, 6, 11]);
  expect(low.a[0]).toBeCloseTo(1, 1);
  expect(low.a[1]).toBeLessThan(0.1);
  expect(high.a[1]).toBeGreaterThan(0.8);
  expect(low.b[1]).toBeGreaterThan(0.8);
  expect(high.b[0]).toBeLessThan(0.1);
  expect(high.b[2]).toBeCloseTo(1, 1);
});

test('quick cut switches straight over', async ({ page }) => {
  const { a, b } = await levels(page, 'cut', 440, [1.9, 2.1, 11]);
  expect(a[0]).toBeCloseTo(1, 1);
  expect(b[0]).toBe(0);
  expect(a[1]).toBe(0);
  expect(b[1]).toBeGreaterThan(0.9);
  expect(b[2]).toBeCloseTo(1, 1);
});

test('echo out repeats song A’s last beat, quieter each time', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { clicks, clickTimes, peak, planMix, prepareIncoming, renderMix } = window.h;
    const a = clicks(120, 40, 0, 48000, 2);
    // Too far apart in tempo to match, which doesn't matter to this style.
    const b = clicks(100, 60, 0, 48000, 2);
    const plan = planMix(
      { grid: { bpm: 120, firstBar: 0 }, duration: a.duration },
      { grid: { bpm: 100, firstBar: 0 }, duration: b.duration },
      { leaveBar: 5, startBar: 3, bars: 2 },
      { mustMatch: false },
    );
    const prepared = await prepareIncoming(b, plan);
    const { audio } = await renderMix(
      { buffer: a, gain: 1 }, { buffer: b, gain: 0 }, plan, prepared, { when: 0, leadIn: 2 }, 10, 'echo',
    );
    // The mix starts at 2 s, so the last beat heard is the one at 1.5 s.
    const beats = [2, 2.5, 3, 3.5];
    return {
      rate: plan.curve.rate,
      late: clickTimes(audio, beats).map((time, i) => Math.abs(time - beats[i])),
      peaks: [1.5, ...beats].map((time) => peak(audio, time - 0.02, time + 0.05)),
      after: peak(audio, 6.05, 10),
    };
  });
  expect(result.rate).toBe(1);
  for (const late of result.late) expect(late).toBeLessThan(0.02);
  for (let i = 1; i < result.peaks.length; i++) {
    expect(result.peaks[i]).toBeLessThan(result.peaks[i - 1]);
    expect(result.peaks[i]).toBeGreaterThan(0.01);
  }
  expect(result.after).toBeLessThan(1e-4);
});

test('stop also silences the echoes', async ({ page }) => {
  const after = await page.evaluate(async () => {
    const { clicks, tone, peak, planMix, prepareIncoming, scheduleMix } = window.h;
    const song = { grid: { bpm: 120, firstBar: 0 }, duration: 40 };
    const a = clicks(120, 40, 0, 48000, 2);
    const b = tone(330, 40, 48000);
    const plan = planMix(song, song, { leaveBar: 5, startBar: 3, bars: 4 });
    const prepared = await prepareIncoming(b, plan);
    const context = new OfflineAudioContext(2, 12 * 48000, 48000);
    const mix = scheduleMix(
      context, context.destination, { buffer: a, gain: 1 }, { buffer: b, gain: 1 }, plan, prepared,
      { when: 0, leadIn: 2 }, 'echo',
    );
    context.suspend(3).then(() => {
      mix.stop();
      context.resume();
    });
    return peak(await context.startRendering(), 3.01, 12);
  });
  expect(after).toBe(0);
});
