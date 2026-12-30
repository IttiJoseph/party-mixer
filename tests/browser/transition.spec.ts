import { expect, test, type Page } from '@playwright/test';
import { BUSY, ROCK, makeSong } from '../unit/songs';
import { clicks, text, wav, type Buffer } from './sounds';

declare global {
  interface Window {
    /** Every buffer the page has played: how long it is, where it began and whether it was stopped. */
    played: { length: number; offset: number; stopped: boolean }[];
  }
}

test.beforeEach(async ({ page }) => {
  // Any songs in the project folder are left out of it.
  await page.route(/\.(mp3|m4a)$/, (route) => route.abort());
  await page.addInitScript(() => {
    window.played = [];
    const entries = new WeakMap<AudioBufferSourceNode, Window['played'][number]>();
    const { start, stop } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0) {
      const entry = { length: this.buffer!.duration, offset, stopped: false };
      entries.set(this, entry);
      window.played.push(entry);
      start.call(this, when, offset);
    };
    AudioBufferSourceNode.prototype.stop = function (when) {
      if (when === undefined) entries.get(this)!.stopped = true;
      stop.call(this, when);
    };
  });
  await page.goto('/transition.html');
});

const slot = (page: Page, which: 'First' | 'Second') => page.getByRole('region', { name: `${which} song` });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const state = (page: Page) => page.locator('#state');
const played = (page: Page) => page.evaluate(() => window.played);

async function choose(page: Page, which: 'First' | 'Second', name: string, buffer: Buffer): Promise<void> {
  await slot(page, which).locator('input').setInputFiles({ name, mimeType: 'audio/wav', buffer });
}

async function load(page: Page, first: Float32Array, second: Float32Array): Promise<void> {
  await choose(page, 'First', 'one.wav', wav(first));
  await choose(page, 'Second', 'two.wav', wav(second));
  await expect(button(page, '▶ Listen')).toBeEnabled();
}

test('starts empty and asks for two songs', async ({ page }) => {
  await expect(page.getByText('Choose two songs')).toBeVisible();
  await expect(button(page, '▶ Listen')).toBeHidden();
  await expect(button(page, 'Swap the two songs')).toBeDisabled();
});

test('plays a transition from start to finish', async ({ page }) => {
  test.setTimeout(60_000);
  await load(page, clicks(120, 40), clicks(120, 60));
  await expect(slot(page, 'First')).toContainText('120 BPM, 0:40');
  await expect(state(page)).toHaveText('Both songs already run at the same speed.');
  await page.locator('[data-bars="1"]').click();
  await button(page, '▶ Listen').click();
  await expect(state(page)).toHaveText('First song');
  await expect(state(page)).toHaveText('Both songs', { timeout: 15_000 });
  await expect(state(page)).toHaveText('Second song', { timeout: 5_000 });
  await expect(button(page, '▶ Listen')).toBeVisible({ timeout: 15_000 });
  expect((await played(page))[0].length).toBe(40);
});

/** A made-up song with clear bars. */
function song(bpm: number): Float32Array {
  const chords = [0, 5, -4, 3];
  return makeSong([{ bars: 16, chords, drums: ROCK, level: 0.6 }, { bars: 32, chords, drums: BUSY }], { bpm }).mono;
}

test('blends where bars surely start, and says so', async ({ page }) => {
  await load(page, song(118), song(121));
  await expect(slot(page, 'First')).toContainText('118 BPM');
  await expect(page.locator('#leave-why')).toContainText('A bar starts here');
  await expect(page.locator('#start-why')).toContainText('A bar starts here');
  await expect(button(page, 'Smooth blend')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-bars="8"]')).toHaveAttribute('aria-pressed', 'true');

  // Bar lines moved by hand are the host's own, so nothing is claimed about them.
  await button(page, 'Line up the beats').click();
  await nudges(page, 'first').getByRole('button', { name: 'Later ▶' }).click();
  await button(page, 'Done').click();
  await expect(page.locator('#leave-why')).toContainText('Not sure');
});

test('blends for half as long when it can’t tell where bars start', async ({ page }) => {
  await load(page, clicks(120, 40), clicks(125, 60));
  await expect(page.locator('#leave-why')).toContainText('Not sure');
  await expect(page.locator('#start-why')).toContainText('Not sure');
  await expect(button(page, 'Smooth blend')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-bars="4"]')).toHaveAttribute('aria-pressed', 'true');
});

test('says how the second song’s speed changes', async ({ page }) => {
  await load(page, clicks(120, 40), clicks(125, 60));
  await expect(state(page)).toHaveText('The second song is slowed down 4% to match, then returns to normal.');
  await button(page, 'Swap the two songs').click();
  await expect(slot(page, 'First').getByRole('heading')).toHaveText('two');
  await expect(state(page)).toHaveText('The second song is sped up 4% to match, then returns to normal.');
});

test('songs too far apart in tempo get a style that doesn’t need a match', async ({ page }) => {
  await load(page, song(118), song(95));
  await expect(button(page, 'Echo out')).toHaveAttribute('aria-pressed', 'true');
  await expect(state(page)).toContainText('too far apart to match, so each song keeps its own');
  await button(page, 'Smooth blend').click();
  await expect(state(page)).toHaveText('These songs are too far apart in tempo to match. Try Echo out or Quick cut.');
  await expect(button(page, '▶ Listen')).toBeDisabled();
  await button(page, 'Quick cut').click();
  await expect(page.getByText('Length in bars')).toBeHidden();
  await expect(button(page, '▶ Listen')).toBeEnabled();
});

test('every style plays, and any change stops the music', async ({ page }) => {
  await load(page, clicks(120, 40), clicks(125, 60));
  for (const style of ['Bass swap', 'Echo out', 'Filter sweep', 'Quick cut', 'Smooth blend']) {
    await button(page, style).click();
    await expect(button(page, '▶ Listen')).toBeVisible();
    const all = await played(page);
    expect(all.every((entry) => entry.stopped)).toBe(true);
    await button(page, '▶ Listen').click();
    await expect(state(page)).toHaveText('First song');
    expect((await played(page)).length).toBe(all.length + 3);
  }
  await button(page, '■ Stop').click();
  expect((await played(page)).every((entry) => entry.stopped)).toBe(true);
});

test('dragging a song or pressing its arrows moves its point by whole bars', async ({ page }) => {
  await load(page, clicks(120, 80), clicks(120, 60));
  const leave = page.locator('#leave');
  // Three quarters of 80 s is 60 s, and a bar is 2 s.
  await expect(leave).toHaveText('1:00 (bar 31)');
  await button(page, 'First song: one bar earlier').click();
  await expect(leave).toHaveText('0:58 (bar 30)');

  const box = (await page.locator('#wave-first').boundingBox())!;
  const bar = box.width / 26;
  await page.mouse.move(box.x + 300, box.y + 50);
  await page.mouse.down();
  await page.mouse.move(box.x + 300 + 3 * bar, box.y + 50, { steps: 5 });
  await page.mouse.up();
  await expect(leave).toHaveText('0:52 (bar 27)');

  await button(page, 'Second song: one bar earlier').click();
  await expect(page.locator('#start')).toHaveText('0:00 (bar 1)');
});

/** Where in the song each kind of playback starts reading: song A's own audio, then song B's prepared audio. */
const startOfFirst = async (page: Page) => (await played(page)).at(-3)!.offset;
const nudges = (page: Page, which: 'first' | 'second') => page.getByRole('group', { name: `Shift the ${which} song` });

test('either song can be shifted, by buttons or by dragging', async ({ page }) => {
  await load(page, clicks(120, 40), clicks(120, 60));
  const first = nudges(page, 'first');
  const second = nudges(page, 'second');
  await button(page, 'Line up the beats').click();
  await expect(first).toContainText('Not shifted');
  await first.getByRole('button', { name: '◀ ¼ beat' }).click();
  await expect(first).toContainText('Shifted 0.13 s earlier');
  await first.getByRole('button', { name: 'Later ▶' }).click();
  await expect(first).toContainText(/Shifted 0\.1[12] s earlier/);
  await expect(second).toContainText('Not shifted');

  // The close-up is 2 bars wide, which is 4 s.
  const box = (await page.locator('#close-second').boundingBox())!;
  await page.mouse.move(box.x + 300, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 300 + box.width / 20, box.y + 40, { steps: 5 });
  await page.mouse.up();
  await expect(second).toContainText('Shifted 0.20 s later');

  await button(page, 'Undo shifts').click();
  for (const group of [first, second]) await expect(group).toContainText('Not shifted');
  await first.getByRole('button', { name: 'Later ▶' }).click();
  await button(page, 'Done').click();
  await expect(first).toBeHidden();

  await page.getByText('Speed looks wrong?').click();
  await page.locator('[data-song="1"][data-factor="0.5"]').click();
  await expect(slot(page, 'Second')).toContainText('60 BPM');
  await button(page, 'Reset').click();
  await expect(slot(page, 'Second')).toContainText('120 BPM');
  await button(page, 'Line up the beats').click();
  await expect(first).toContainText('Not shifted');
});

test('a shift while listening is heard straight away, from just before the mix', async ({ page }) => {
  await load(page, clicks(120, 40), clicks(120, 60));
  await button(page, '▶ Listen').click();
  await expect(state(page)).toHaveText('First song');
  const before = await startOfFirst(page);
  await button(page, 'Line up the beats').click();
  await nudges(page, 'first').getByRole('button', { name: '◀ ¼ beat' }).click();
  await expect.poll(async () => (await played(page)).length).toBe(6);
  await expect(page.locator('#beats .listen-button')).toHaveText('■ Stop');
  // 3 s of lead-in instead of 10, and an eighth of a second further into the song.
  expect((await startOfFirst(page)) - before).toBeCloseTo(7.125, 3);
  expect((await played(page)).slice(0, 3).every((entry) => entry.stopped)).toBe(true);
});

test('a file that can’t be played leaves the song that was there', async ({ page }) => {
  await load(page, clicks(120, 40), clicks(120, 60));
  await choose(page, 'Second', 'broken.mp3', text('not music'));
  await expect(slot(page, 'Second')).toContainText("Can't play broken.mp3");
  await expect(slot(page, 'Second').getByRole('heading')).toHaveText('two');
  await expect(button(page, '▶ Listen')).toBeEnabled();
  await choose(page, 'Second', 'three.wav', wav(clicks(120, 50)));
  await expect(slot(page, 'Second').getByRole('heading')).toHaveText('three');
  await expect(slot(page, 'Second')).not.toContainText("Can't play");
});

test('warns when a song has no beat', async ({ page }) => {
  await choose(page, 'First', '06. quiet.wav', wav(new Float32Array(22050 * 30)));
  await choose(page, 'Second', 'two.wav', wav(clicks(120, 60)));
  await expect(slot(page, 'First')).toContainText("Couldn't find a beat");
  await expect(slot(page, 'First').getByRole('heading')).toHaveText('quiet');
  await expect(slot(page, 'First')).toContainText('No tempo');
  await expect(button(page, 'Echo out')).toHaveAttribute('aria-pressed', 'true');
});
