import { expect, test, type Page } from '@playwright/test';

const RATE = 22050;

// Playwright takes files as Node's Buffer. Only what is used here is declared, to do without all of
// Node's types.
interface Buffer extends Uint8Array {
  write(text: string, at: number): number;
  writeUInt32LE(value: number, at: number): number;
  writeUInt16LE(value: number, at: number): number;
  writeInt16LE(value: number, at: number): number;
}
declare const Buffer: { alloc(size: number): Buffer; from(text: string): Buffer };

interface Started {
  /** When on the audio clock it was told to start. */
  when: number;
  /** The audio clock at the time it was told. */
  now: number;
  offset: number;
  /** Length of its audio, in seconds. */
  length: number;
  /** True once stopped early. */
  cancelled: boolean;
}

declare global {
  interface Window {
    /** Every buffer the page has scheduled. */
    started: Started[];
    holdRenders: boolean;
    held: (() => void)[];
    /** Makes preparations fail. */
    failRenders: boolean;
    /** Every preparation: when it began, and when it ended if it has, in milliseconds. */
    renders: { began: number; ended?: number }[];
    /** The context the page plays through. */
    live: AudioContext;
    /** Holds up the audio thread for this many milliseconds, so that audio is lost once. Set up by `addBlocker`. */
    block(ms: number): Promise<void>;
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.started = [];
    window.holdRenders = false;
    window.held = [];
    window.failRenders = false;
    window.renders = [];
    window.AudioContext = new Proxy(AudioContext, {
      construct: (target, args) => (window.live = Reflect.construct(target, args)),
    });
    const began = new WeakMap<BaseAudioContext, number>();
    window.OfflineAudioContext = new Proxy(OfflineAudioContext, {
      construct(target, args) {
        const context: OfflineAudioContext = Reflect.construct(target, args);
        began.set(context, performance.now());
        return context;
      },
    });
    const entries = new WeakMap<AudioBufferSourceNode, Started>();
    const { start, stop } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0) {
      const entry = { when, now: this.context.currentTime, offset, length: this.buffer!.duration, cancelled: false };
      entries.set(this, entry);
      window.started.push(entry);
      start.call(this, when, offset);
    };
    AudioBufferSourceNode.prototype.stop = function (when) {
      const entry = entries.get(this);
      if (entry && when === undefined) entry.cancelled = true;
      stop.call(this, when);
    };
    // Lets a test keep a preparation from finishing until it says so.
    const render = OfflineAudioContext.prototype.startRendering;
    OfflineAudioContext.prototype.startRendering = function () {
      const entry: Window['renders'][number] = { began: began.get(this)! };
      window.renders.push(entry);
      if (window.failRenders) return Promise.reject(new Error('Made to fail by the test'));
      const rendered = render.call(this);
      void rendered.then(() => (entry.ended = performance.now()));
      if (!window.holdRenders) return rendered;
      return new Promise((resolve) => window.held.push(() => void rendered.then(resolve)));
    };
  });
  await page.goto('/');
});

/** A mono 16-bit WAV file. */
function wav(samples: Float32Array): Buffer {
  const file = Buffer.alloc(44 + samples.length * 2);
  file.write('RIFF', 0);
  file.writeUInt32LE(file.length - 8, 4);
  file.write('WAVEfmt ', 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(RATE, 24);
  file.writeUInt32LE(RATE * 2, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write('data', 36);
  file.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => file.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return file;
}

/** A short tone on every beat, the first at 0.1 s. */
function clicks(bpm: number, seconds: number): Float32Array {
  const data = new Float32Array(Math.round(seconds * RATE));
  for (let beat = 0.1; beat < seconds; beat += 60 / bpm) {
    const start = Math.round(beat * RATE);
    for (let i = 0; i < 0.03 * RATE && start + i < data.length; i++) {
      data[start + i] = 0.6 * Math.exp(-i / RATE / 0.006) * Math.sin((2 * Math.PI * 1000 * i) / RATE);
    }
  }
  return data;
}

/** A patter of clicks at uneven moments, about 30 a second, so there is no clear beat. */
function patter(seconds: number): Float32Array {
  let seed = 1;
  const data = new Float32Array(Math.round(seconds * RATE));
  for (let at = 0.1; at < seconds - 0.1; ) {
    const start = Math.round(at * RATE);
    for (let i = 0; i < 0.01 * RATE; i++) {
      data[start + i] += 0.4 * Math.exp(-i / RATE / 0.003) * Math.sin((2 * Math.PI * 1000 * i) / RATE);
    }
    seed = (seed * 48271) % 2147483647;
    at += 0.03 * (0.75 + (0.5 * seed) / 2147483647);
  }
  return data;
}

const group = (page: Page, which: 'First' | 'Second') => page.getByRole('group', { name: `${which} song` });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const play = (page: Page) => button(page, 'Play the transition');
const repeat = (page: Page) => button(page, 'Repeat for 30 minutes');

async function choose(page: Page, which: 'First' | 'Second', name: string, buffer: Buffer): Promise<void> {
  await group(page, which).getByLabel('Choose file').setInputFiles({ name, mimeType: 'audio/wav', buffer });
}

async function load(page: Page, first: Float32Array, second: Float32Array): Promise<void> {
  await choose(page, 'First', 'one.wav', wav(first));
  await choose(page, 'Second', 'two.wav', wav(second));
}

const started = (page: Page) => page.evaluate(() => window.started);
const renders = (page: Page) => page.evaluate(() => window.renders);

/** Adds a processor to the page's own context that can hold up the audio thread. */
async function addBlocker(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const code = `registerProcessor('blocker', class extends AudioWorkletProcessor {
      constructor() {
        super();
        this.port.onmessage = ({ data }) => { this.until = Date.now() + data; };
      }
      process() {
        while (Date.now() < this.until);
        return true;
      }
    })`;
    await window.live.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    const node = new AudioWorkletNode(window.live, 'blocker');
    node.connect(window.live.destination);
    const stats = (window.live as unknown as { playbackStats: { totalDuration: number; underrunEvents: number } })
      .playbackStats;
    // Chrome brings its statistics up to date about once a second.
    const nextUpdate = async () => {
      const before = stats.totalDuration;
      while (stats.totalDuration === before) await new Promise((resolve) => setTimeout(resolve, 10));
    };
    window.block = async (ms) => {
      // Starting just after an update keeps one block from being split over two.
      await nextUpdate();
      const before = stats.underrunEvents;
      // The output holds up to 40 ms in reserve, which now and then hides a block of that length.
      while (stats.underrunEvents === before) {
        node.port.postMessage(ms);
        await nextUpdate();
      }
    };
  });
}

test('plays a transition', async ({ page }) => {
  await load(page, clicks(120, 40), clicks(125, 60));
  await group(page, 'First').getByLabel('Leave at bar').fill('3');
  await page.getByLabel('Length').selectOption('2');
  await expect(page.getByText(/Second song: slowed 4\.0%, prepared in \d+\.\d s/)).toBeVisible();
  await play(page).click();
  const now = page.getByTestId('now');
  await expect(now).toHaveText('Now: Playing first song');
  await expect(now).toHaveText('Now: Blending', { timeout: 8000 });
  await expect(now).toHaveText('Now: Returning to natural speed', { timeout: 8000 });
  await expect(page.getByText('Interruptions: 0')).toBeVisible();
  await expect(page.getByText(/Time: 00:(0[7-9]|1\d)/)).toBeVisible();

  await button(page, 'Stop').click();
  await expect(now).toHaveText('Now: Nothing playing');
  expect((await started(page)).every((s) => s.cancelled)).toBe(true);
});

test('starts with the last bar and 8 bars chosen', async ({ page }) => {
  await load(page, clicks(120, 80), clicks(120, 60));
  // Three quarters of 80 s is 60 s, and the nearest bar starts at 60.1 s.
  await expect(group(page, 'First').getByLabel('Leave at bar')).toHaveValue('31');
  await expect(group(page, 'Second').getByLabel('Start at bar')).toHaveValue('1');
  await expect(page.getByLabel('Length')).toHaveValue('8');
  await expect(page.getByLabel('Length').locator('option')).toHaveText(['1 bar', '2 bars', '4 bars', '8 bars', '16 bars']);
  await expect(group(page, 'First')).toContainText('120.00 BPM');
  await expect(play(page)).toBeEnabled();
});

test('names a file it can’t read', async ({ page }) => {
  await choose(page, 'First', 'one.wav', wav(clicks(120, 40)));
  await expect(group(page, 'First')).toContainText('120.00 BPM');
  await choose(page, 'Second', 'broken.mp3', Buffer.from('this is not music'));
  await expect(page.getByText('Can\'t play broken.mp3')).toBeVisible();
  await expect(group(page, 'First')).toContainText('one');
  await expect(group(page, 'First')).toContainText('120.00 BPM');
  await expect(play(page)).toBeDisabled();
});

test('shows a file name as text', async ({ page }) => {
  await choose(page, 'First', '<img src=x>.wav', wav(clicks(120, 40)));
  await expect(group(page, 'First')).toContainText('<img src=x>');
  await expect(page.locator('img')).toHaveCount(0);
});

test('explains tempos too far apart', async ({ page }) => {
  await load(page, clicks(100, 40), clicks(125, 60));
  await expect(page.getByText('These songs are too far apart in tempo to match')).toBeVisible();
  await expect(play(page)).toBeDisabled();
  await expect(repeat(page)).toBeDisabled();
});

test('pressing Play twice doesn’t double the sound', async ({ page }) => {
  await load(page, clicks(120, 40), clicks(125, 60));
  await expect(play(page)).toBeEnabled();
  await play(page).click();
  await expect.poll(async () => (await started(page)).length).toBe(3);
  await play(page).dblclick();
  await expect.poll(async () => (await started(page)).length).toBeGreaterThanOrEqual(6);
  const active = (await started(page)).filter((s) => !s.cancelled);
  expect(active).toHaveLength(3);
});

test('changing a setting stops playback', async ({ page }) => {
  await load(page, clicks(120, 40), clicks(125, 60));
  await play(page).click();
  await expect(page.getByTestId('now')).toHaveText('Now: Playing first song');
  await page.getByLabel('Length').selectOption('4');
  await expect(page.getByTestId('now')).toHaveText('Now: Nothing playing');
  expect((await started(page)).every((s) => s.cancelled)).toBe(true);
  await expect(play(page)).toBeEnabled();
});

test('moves the bar lines by half a beat', async ({ page }) => {
  await load(page, clicks(120, 40), clicks(120, 60));
  const first = group(page, 'First');
  await first.getByLabel('Leave at bar').fill('9');
  const startOfA = async () => {
    await play(page).click();
    await expect.poll(async () => (await started(page)).filter((s) => !s.cancelled).length).toBe(3);
    const { offset } = (await started(page)).find((s) => !s.cancelled)!;
    await button(page, 'Stop').click();
    return offset;
  };
  const before = await startOfA();
  await first.getByRole('button', { name: '½ beat ▶' }).click();
  expect((await startOfA()) - before).toBeCloseTo(0.25, 2);
  await first.getByRole('button', { name: '◀ ½ beat' }).click();
  await first.getByRole('button', { name: '◀ ½ beat' }).click();
  expect((await startOfA()) - before).toBeCloseTo(-0.25, 2);

  // The second song's first bar is now before its beginning.
  await group(page, 'Second').getByRole('button', { name: '◀ ½ beat' }).click();
  await expect(page.getByText('Choose a later bar')).toBeVisible();
  await expect(play(page)).toBeDisabled();
});

test('halves and doubles the tempo without moving the chosen moment', async ({ page }) => {
  await load(page, clicks(120, 40), clicks(120, 60));
  const first = group(page, 'First');
  const second = group(page, 'Second');
  const leave = first.getByLabel('Leave at bar');
  const start = second.getByLabel('Start at bar');
  const press = (song: typeof first, name: '½' | '×2') => song.getByRole('button', { name, exact: true }).click();

  // Bar 9 starts 16.1 s in. At half the tempo that is bar 5, and at double it is bar 17.
  await leave.fill('9');
  await press(first, '½');
  await expect(first).toContainText('60.00 BPM');
  await expect(leave).toHaveValue('5');
  await press(first, '×2');
  await expect(leave).toHaveValue('9');
  await press(first, '×2');
  await expect(first).toContainText('240.00 BPM');
  await expect(leave).toHaveValue('17');
  await expect(start).toHaveValue('1');

  // Bar 4 starts 6.1 s in, nearest to bar 3 (8.1 s) of the slower grid.
  await start.fill('4');
  await press(second, '½');
  await expect(start).toHaveValue('3');

  // Never below bar 1.
  await start.fill('-3');
  await press(second, '×2');
  await expect(start).toHaveValue('1');
});

test('says when it can’t find a beat', async ({ page }) => {
  await load(page, clicks(120, 40), new Float32Array(30 * RATE));
  await expect(page.getByText('Couldn\'t find a beat in two.wav')).toBeVisible();
  await expect(play(page)).toBeDisabled();
  await expect(repeat(page)).toBeDisabled();
});

test('warns about steady noise, but not about clear drums', async ({ page }) => {
  let seed = 7;
  const hiss = new Float32Array(40 * RATE).map(() => {
    seed = (seed * 48271) % 2147483647;
    return 0.3 * ((seed / 2147483647) * 2 - 1);
  });
  await load(page, hiss, clicks(120, 40));
  await expect(group(page, 'Second')).toContainText('120.00 BPM');
  await expect(page.getByText('Not sure about the beat in one.wav. Listen closely.')).toBeVisible();
  await expect(page.getByText('Not sure about the beat in two.wav. Listen closely.')).toHaveCount(0);
});

test('warns when unsure about the beat, and still plays', async ({ page }) => {
  await choose(page, 'First', 'one.wav', wav(patter(40)));
  await expect(page.getByText('Not sure about the beat in one.wav. Listen closely.')).toBeVisible();
  // Give the second song whatever tempo was made of the patter, so that the two can be matched.
  const bpm = parseFloat((await group(page, 'First').textContent())!.match(/([\d.]+) BPM/)![1]);
  await choose(page, 'Second', 'two.wav', wav(clicks(bpm > 140 ? bpm / 2 : bpm, 60)));
  await expect(play(page)).toBeEnabled();
});

test('ignores a preparation that is out of date', async ({ page }) => {
  await load(page, clicks(120, 40), clicks(120, 60));
  await group(page, 'First').getByLabel('Leave at bar').fill('9');
  await expect(play(page)).toBeEnabled();

  await page.evaluate(() => (window.holdRenders = true));
  await page.getByLabel('Length').selectOption('4');
  await page.waitForFunction(() => window.held.length === 1);
  await expect(play(page)).toBeDisabled();
  await page.evaluate(() => (window.holdRenders = false));
  await page.getByLabel('Length').selectOption('1');
  await page.waitForTimeout(500);
  // The new one waits for the old one, whose result must not be taken for its own.
  await expect(play(page)).toBeDisabled();
  await page.evaluate(() => window.held.shift()!());
  await expect(play(page)).toBeEnabled();

  await play(page).click();
  await expect.poll(async () => (await started(page)).length).toBe(3);
  // 1 bar of blend, 30 s of glide and 1 s more, not the 4 bars prepared late.
  expect((await started(page))[1].length).toBeCloseTo(33, 2);

  // Nor does a late one bring Play back when the settings no longer work.
  await page.evaluate(() => (window.holdRenders = true));
  await page.getByLabel('Length').selectOption('2');
  await page.waitForFunction(() => window.held.length === 1);
  await group(page, 'Second').getByLabel('Start at bar').fill('0');
  await page.evaluate(() => window.held.shift()!());
  await page.waitForTimeout(500);
  await expect(play(page)).toBeDisabled();
  await expect(page.getByText('Choose a later bar')).toBeVisible();
});

test('Repeat lines up the second excerpt before the first one ends', async ({ page }) => {
  // The second song is so short that the first excerpt ends with it, 22 s in.
  await load(page, clicks(120, 40), clicks(120, 12));
  await page.getByLabel('Length').selectOption('1');
  await repeat(page).click();
  await expect(page.getByTestId('now')).toHaveText('Now: Playing first song');
  await expect.poll(async () => (await started(page)).length).toBeGreaterThanOrEqual(4);
  const all = await started(page);
  const begins = all[0].when;
  // The first excerpt is 10 s of the first song, then the whole of the short one.
  const second = all.filter((s) => s.when > begins + 20);
  expect(second.length).toBeGreaterThanOrEqual(2);
  expect(second[0].when).toBeCloseTo(begins + 21.9, 1);
  expect(second[0].now).toBeLessThan(second[0].when - 20);

  await button(page, 'Stop').click();
  expect((await started(page)).every((s) => s.cancelled)).toBe(true);
});

test('Repeat carries on one way when the other can’t be planned', async ({ page }) => {
  await load(page, clicks(120, 40), clicks(120, 60));
  await group(page, 'First').getByLabel('Leave at bar').fill('99');
  await expect(page.getByText('The first song is too close to its end')).toBeVisible();
  await expect(play(page)).toBeDisabled();
  await repeat(page).click();
  // Only second into first is left, so the excerpt begins in the second song.
  await expect(page.getByTestId('now')).toHaveText('Now: Playing second song');
});

test('Repeat uses the chosen length from second into first too', async ({ page }) => {
  await load(page, clicks(120, 60), clicks(120, 80));
  await page.getByLabel('Length').selectOption('4');
  // Leaves only second into first, so that it plays at once.
  await group(page, 'First').getByLabel('Leave at bar').fill('99');
  await repeat(page).click();
  await expect.poll(async () => (await started(page)).length).toBeGreaterThanOrEqual(2);
  // 4 bars of blend, 30 s of glide and 1 s more, not the 8 bars of the default.
  expect((await started(page))[1].length).toBeCloseTo(39, 2);
});

test('Repeat still goes both ways after the first song’s bar lines move back', async ({ page }) => {
  // The second song is so short that the second excerpt is lined up at once.
  await load(page, clicks(120, 40), clicks(120, 12));
  await page.getByLabel('Length').selectOption('1');
  // The first song's bar 1 is now before its beginning.
  await group(page, 'First').getByRole('button', { name: '◀ ½ beat' }).click();
  await repeat(page).click();
  await expect.poll(async () => (await started(page)).length).toBeGreaterThanOrEqual(4);
  const all = await started(page);
  const second = all.find((s) => s.when > all[0].when + 20)!;
  // The second excerpt leaves the second song, not the first again.
  expect(second.length).toBeCloseTo(12, 2);
});


test('counts short dropouts, and how much was lost', async ({ page }) => {
  await load(page, clicks(120, 40), clicks(125, 60));
  await expect(play(page)).toBeEnabled();
  await page.evaluate(() => window.live.resume());
  await addBlocker(page);
  // Lost before playback starts, so not part of it.
  await page.evaluate(() => window.block(40));
  await page.waitForTimeout(1500);

  await play(page).click();
  const count = page.locator('#interruptions');
  await page.waitForTimeout(1500);
  await expect(count).toHaveText('Interruptions: 0');
  await page.evaluate(() => window.block(40));
  await expect(count).toHaveText(/^Interruptions: 1 \([1-9]\d* ms lost\)$/);
  await page.evaluate(() => window.block(40));
  await expect(count).toHaveText(/^Interruptions: 2 \([1-9]\d* ms lost\)$/);
});

test('still counts long interruptions where Chrome has no playback statistics', async ({ page }) => {
  await page.addInitScript(() => delete (AudioContext.prototype as { playbackStats?: unknown }).playbackStats);
  await page.reload();
  await load(page, clicks(120, 40), clicks(125, 60));
  await play(page).click();
  await expect(page.getByTestId('now')).toHaveText('Now: Playing first song');
  await expect(page.locator('#interruptions')).toHaveText('Interruptions: 0');
  await page.evaluate(async () => {
    await window.live.suspend();
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await window.live.resume();
  });
  await expect(page.locator('#interruptions')).toHaveText(/^Interruptions: [1-9]\d*$/);
});

test('links to the licences', async ({ page }) => {
  const popup = page.waitForEvent('popup');
  await page.getByRole('link', { name: 'Licences' }).click();
  const text = (await (await popup).locator('body').textContent())!;
  expect(text).toContain('Copyright (c) Geraint Luff');
  expect(text).toContain('Permission is hereby granted, free of charge');
  expect(text).toContain('GPL-3.0-or-later');
  expect(text).toContain('Mixxx');
});

test('prepares once after a run of changes, and times only that', async ({ page }) => {
  await load(page, clicks(120, 40), clicks(125, 60));
  await expect(play(page)).toBeEnabled();
  await play(page).click();
  await expect(page.getByTestId('now')).toHaveText('Now: Playing first song');
  await page.evaluate(() => (window.renders = []));

  // All in one go in the page, so that a slow test machine can't spread them out.
  const now = await page.evaluate(() => {
    const bar = document.querySelector<HTMLInputElement>('#first .bar')!;
    for (const value of ['1', '10', '3', '5']) {
      bar.value = value;
      bar.dispatchEvent(new Event('input'));
    }
    return document.querySelector('#now')!.textContent;
  });
  expect(now).toBe('Now: Nothing playing');
  await expect(play(page)).toBeDisabled();
  await expect(play(page)).toBeEnabled();
  const all = await renders(page);
  expect(all).toHaveLength(1);
  // Within 0.2 s, which is less than the wait before it.
  const shown = parseFloat((await page.locator('#status').textContent())!.match(/prepared in ([\d.]+) s/)![1]);
  expect(shown - (all[0].ended! - all[0].began) / 1000).toBeLessThan(0.2);
});

test('the same file can be chosen again', async ({ page }) => {
  const input = group(page, 'Second').getByLabel('Choose file');
  await choose(page, 'Second', 'broken.mp3', Buffer.from('this is not music'));
  await expect(page.getByText('Can\'t play broken.mp3')).toBeVisible();
  // With nothing left in it, the browser reports any choice as a change.
  await expect(input).toHaveValue('');
  await choose(page, 'Second', 'two.wav', wav(clicks(120, 40)));
  await expect(group(page, 'Second')).toContainText('120.00 BPM');
  await expect(input).toHaveValue('');
});

const oneWay = (page: Page) => page.locator('#one-way');

test('Repeat says when only second into first can be planned', async ({ page }) => {
  await load(page, clicks(120, 40), clicks(120, 60));
  await group(page, 'First').getByLabel('Leave at bar').fill('99');
  await repeat(page).click();
  await expect(oneWay(page)).toHaveText('Only playing second song into first');
  await expect(page.getByText('The first song is too close to its end')).toBeVisible();
  await button(page, 'Stop').click();
  await expect(oneWay(page)).toHaveText('');
});

test('Repeat says when only first into second can be planned, and names the right song', async ({ page }) => {
  // 8 bars take 16 s, so the 12 s first song is too short to blend into.
  await load(page, clicks(120, 12), clicks(120, 60));
  await group(page, 'First').getByLabel('Leave at bar').fill('1');
  await page.getByLabel('Length').selectOption('8');
  await repeat(page).click();
  await expect(oneWay(page)).toHaveText('Only playing first song into second. The first song is too close to its end');
});

test('Repeat says when the first song can’t be prepared', async ({ page }) => {
  await load(page, clicks(120, 40), clicks(120, 60));
  await expect(repeat(page)).toBeEnabled();
  await page.evaluate(() => (window.failRenders = true));
  await repeat(page).click();
  await expect(oneWay(page)).toHaveText('Only playing first song into second. Couldn\'t get the first song ready');
  await expect(page.getByTestId('now')).toHaveText('Now: Playing first song');
});

test('Repeat still goes second into first when the second song can’t be prepared', async ({ page }) => {
  await page.evaluate(() => (window.failRenders = true));
  await load(page, clicks(120, 40), clicks(120, 60));
  await expect(page.getByText('Couldn\'t get the second song ready')).toBeVisible();
  await expect(play(page)).toBeDisabled();
  await page.evaluate(() => (window.failRenders = false));
  await repeat(page).click();
  await expect(oneWay(page)).toHaveText('Only playing second song into first');
  await expect(page.getByTestId('now')).toHaveText('Now: Playing second song');
});

test('Repeat both ways says nothing about one way', async ({ page }) => {
  await load(page, clicks(120, 40), clicks(120, 60));
  await repeat(page).click();
  await expect(page.getByTestId('now')).toHaveText('Now: Playing first song');
  await expect(oneWay(page)).toHaveText('');
});

/** Two songs whose first excerpt is about 14 s: 2 s of the first song, then all of the short second one. */
async function loadShort(page: Page): Promise<void> {
  await load(page, clicks(120, 40), clicks(120, 12));
  await page.getByLabel('Length').selectOption('1');
  await group(page, 'First').getByLabel('Leave at bar').fill('2');
  await expect(repeat(page)).toBeEnabled();
}

test('Repeat prepares audio once per excerpt while it plays, without touching what is scheduled', async ({ page }) => {
  await loadShort(page);
  await page.evaluate(() => (window.renders = []));
  await repeat(page).click();
  // Second into first before playback, then one in the background.
  await expect.poll(async () => (await renders(page)).filter((r) => r.ended).length).toBe(2);
  const scheduled = await started(page);
  await page.waitForTimeout(3000);
  expect(await renders(page)).toHaveLength(2);
  expect(await started(page)).toEqual(scheduled);

  await expect(page.getByTestId('now')).toHaveText('Now: Playing second song', { timeout: 15_000 });
  await expect.poll(async () => (await renders(page)).length, { timeout: 15_000 }).toBe(3);
  await button(page, 'Stop').click();
  await page.waitForTimeout(1000);
  expect(await renders(page)).toHaveLength(3);
});

test('Repeat plays on when preparing in the background fails', async ({ page }) => {
  await loadShort(page);
  await page.evaluate(() => {
    window.renders = [];
    window.holdRenders = true;
  });
  await repeat(page).click();
  await page.waitForFunction(() => window.held.length === 1);
  await page.evaluate(() => {
    window.holdRenders = false;
    window.failRenders = true;
    window.held.shift()!();
  });
  await expect.poll(async () => (await renders(page)).length).toBe(2);
  // The next excerpt still comes, and tries again.
  await expect.poll(async () => (await renders(page)).length, { timeout: 20_000 }).toBe(3);
  await expect(page.getByTestId('now')).toHaveText('Now: Playing second song');
  expect((await started(page)).every((s) => !s.cancelled)).toBe(true);
});

test('a background preparation left over from Repeat doesn’t count towards the next one’s time', async ({ page }) => {
  await loadShort(page);
  await page.evaluate(() => (window.renders = []));
  await repeat(page).click();
  await expect.poll(async () => (await renders(page)).filter((r) => r.ended).length).toBe(2);
  await button(page, 'Stop').click();
  await page.evaluate(() => (window.holdRenders = true));
  await repeat(page).click();
  // Second into first is ready by now, so this one is in the background.
  await page.waitForFunction(() => window.held.length === 1);
  await page.evaluate(() => (window.holdRenders = false));
  const before = (await renders(page)).length;
  await page.getByLabel('Length').selectOption('2');
  await page.waitForTimeout(1000);
  expect(await renders(page)).toHaveLength(before);
  await expect(page.getByTestId('now')).toHaveText('Now: Nothing playing');
  await page.evaluate(() => window.held.shift()!());
  await expect(play(page)).toBeEnabled();
  expect(await renders(page)).toHaveLength(before + 1);
});
