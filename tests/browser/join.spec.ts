import { expect, test, type Page } from '@playwright/test';
import { listened, offered, queued, song, start, titles, upNext } from './night';

/** Two at speeds that fit, and one that is too fast for them. */
const FILES = { 'Alpha.wav': song(120, 40, 1), 'Bravo.wav': song(124, 40, 2), 'Charlie.wav': song(150, 40, 3) };
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
const box = (page: Page) => page.getByRole('dialog', { name: 'Change-over' });
const style = (page: Page, name: string) => box(page).getByRole('group', { name: 'How they change over' }).getByRole('button', { name });
/** The time in the file at which a song is left or comes in, as the pop-up says it. */
const time = async (page: Page, words: string) => {
  const [, minutes, seconds] = /at (\d+):(\d\d)/.exec((await box(page).getByText(words).textContent())!)!;
  return 60 * Number(minutes) + Number(seconds);
};

test.beforeEach(async ({ page }) => {
  page.on('dialog', (dialog) => dialog.accept());
  await start(page, FILES);
  for (const name of ['Alpha', 'Bravo', 'Charlie']) await offered(page, name).dblclick({ position: { x: 40, y: 10 } });
  await expect.poll(() => titles(page)).toEqual(['Alpha', 'Bravo', 'Charlie']);
  await button(page, /^Change-over from Alpha to Bravo/).click();
  await expect(box(page)).toBeVisible();
});

test('picks a style and a length, which show on the pill and survive a reload', async ({ page }) => {
  await expect(style(page, 'Auto')).toHaveAttribute('aria-pressed', 'true');
  await style(page, 'Echo out').click();
  await expect(style(page, 'Echo out')).toHaveAttribute('aria-pressed', 'true');
  const together = box(page).getByText(/about \d+ seconds? together/);
  await expect(together).toContainText('about 4 seconds');
  await box(page).getByRole('button', { name: 'Long' }).click();
  await expect(together).toContainText('about 8 seconds');
  await box(page).getByRole('button', { name: 'Done' }).click();
  await expect(upNext(page).locator('.pill').first()).toHaveText(/Echo out/);
  await page.reload();
  await listened(page);
  await expect(upNext(page).locator('.pill').first()).toHaveText(/Echo out/);
  await expect(upNext(page).locator('.pill').first()).not.toHaveText(/Auto/);
  await button(page, 'Take out Alpha').click();
  await expect(upNext(page).locator('.pill')).toHaveCount(1);
  await button(page, /Undo/).click();
  await expect(upNext(page).locator('.pill').first()).toHaveText(/Echo out/);
});

test('moves where they meet, by buttons and by dragging, and goes back to automatic', async ({ page }) => {
  await style(page, 'Smooth blend').click();
  const leaves = await time(page, 'starts to leave');
  await button(page, 'Move where it leaves earlier').click();
  // One bar at this speed.
  await expect.poll(() => time(page, 'starts to leave')).toBe(leaves - 2);
  const lane = box(page).getByRole('group', { name: 'Bravo' });
  const comesIn = await time(page, 'comes in');
  const { x, y, width } = (await lane.boundingBox())!;
  await page.mouse.move(x + width * 0.8, y + 50);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.5, y + 50, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => time(page, 'comes in')).toBeGreaterThan(comesIn + 8);
  await expect(box(page)).toContainText('Their speeds fit.');
  await button(page, 'Back to automatic').click();
  await expect.poll(() => time(page, 'starts to leave')).toBe(leaves);
  await expect.poll(() => time(page, 'comes in')).toBe(comesIn);
  // That button is gone now, but the keys still work.
  await page.keyboard.press('Escape');
  await expect(box(page)).toBeHidden();
});

test('lines up the beats by hand', async ({ page }) => {
  await style(page, 'Smooth blend').click();
  await button(page, 'Line up the beats').click();
  await expect(box(page).locator('.beat.first')).toHaveCount(2);
  await button(page, 'Slide Bravo a touch later').click();
  await expect(box(page)).toContainText('You lined this one up.');
  await button(page, 'Beats are lined up').click();
  await expect(box(page).locator('.beat')).toHaveCount(0);
});

test('plays the change-over, but not while the party is on', async ({ page }) => {
  await style(page, 'Smooth blend').click();
  await button(page, 'Listen').click();
  await expect(box(page).locator('.playhead')).toHaveCount(1, { timeout: 8000 });
  // Both are heard once they meet.
  await expect(box(page).locator('.playhead')).toHaveCount(2, { timeout: 12_000 });
  await button(page, 'Stop').click();
  await expect(box(page).locator('.playhead')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(box(page)).toBeHidden();
  await button(page, 'Start the music').click();
  await expect.poll(() => titles(page)).toEqual(['Bravo', 'Charlie']);
  await button(page, /^Change-over from Alpha to Bravo/).click();
  await expect(button(page, 'Listen')).toBeDisabled();
  await expect(box(page)).toContainText('while the party music is paused');
  await style(page, 'Quick cut').click();
  await page.keyboard.press('Escape');
  await expect(button(page, /^Change-over from Alpha to Bravo: Quick cut/)).toContainText('ready', { timeout: 8000 });
});

test('says when speeds are too far apart, and closes when the two are parted', async ({ page }) => {
  await page.keyboard.press('Escape');
  await button(page, /^Change-over from Bravo to Charlie/).click();
  await expect(box(page)).toContainText('too far apart');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(box(page)).toBeHidden();
  await expect(queued(page, 'Charlie')).toHaveCount(0);
});
