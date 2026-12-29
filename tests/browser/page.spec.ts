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
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.started = [];
    window.holdRenders = false;
    window.held = [];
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
      const rendered = render.call(this);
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
  await expect(play(page)).toBeEnabled();
  await page.evaluate(() => window.held.shift()!());
  await page.waitForTimeout(500);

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

