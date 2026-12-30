import { expect, test, type Page } from '@playwright/test';
import { listened, offered, queued, song, start, titles } from './night';

const FILES = { 'Alpha.wav': song(120, 24, 1), 'Bravo.wav': song(124, 24, 2), 'Charlie.wav': song(120, 24, 3) };
const now = (page: Page) => page.getByRole('region', { name: 'Now playing' });
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });

test.beforeEach(async ({ page }) => {
  page.on('dialog', (dialog) => dialog.accept());
  await start(page, FILES);
  for (const name of ['Alpha', 'Bravo', 'Charlie']) await offered(page, name).dblclick({ position: { x: 40, y: 10 } });
  await expect.poll(() => titles(page)).toEqual(['Alpha', 'Bravo', 'Charlie']);
  await button(page, 'Start the music').click();
  await expect(now(page).locator('.now-title')).toHaveText('Alpha');
});

test('plays, pauses, and skips to the next song', async ({ page }) => {
  await expect.poll(() => titles(page)).toEqual(['Bravo', 'Charlie']);
  await expect(now(page)).toContainText(/0:0[2-9] played/);
  await button(page, 'Pause').click();
  await expect(now(page)).toContainText('PAUSED');
  const stopped = await now(page).locator('.times').textContent();
  await page.waitForTimeout(1200);
  expect(await now(page).locator('.times').textContent()).toBe(stopped);
  await button(page, 'Carry on').click();
  await button(page, 'Skip to next').click();
  await expect(now(page).locator('.now-title')).toHaveText('Bravo', { timeout: 15_000 });
  await expect.poll(() => titles(page)).toEqual(['Charlie']);
  await expect(page.getByText('music runs out about')).toBeVisible();
});

test('editing the queue doesn’t touch what is on, and undoing doesn’t bring it back', async ({ page }) => {
  await queued(page, 'Bravo').getByRole('button', { name: /^Take out/ }).click();
  await expect(page.getByRole('button', { name: /^Change-over from Alpha to Charlie/ })).toContainText('ready', { timeout: 10_000 });
  await expect(now(page).locator('.now-title')).toHaveText('Alpha');
  for (let i = 0; i < 4; i++) await button(page, 'Undo').click();
  await expect(button(page, 'Undo')).toBeDisabled();
  expect(await titles(page)).toEqual([]);
  await expect(now(page).locator('.now-title')).toHaveText('Alpha');
});

test('carries on where it was after a reload', async ({ page }) => {
  await expect(now(page)).toContainText(/0:0[5-9] played/, { timeout: 12_000 });
  await page.reload();
  await listened(page);
  await expect(now(page).locator('.now-title')).toHaveText('Alpha');
  await expect(now(page)).toContainText(/0:0[2-9] played/);
  await button(page, 'Carry on').click();
  await expect(now(page)).toContainText('NOW PLAYING');
  await expect(now(page)).toContainText(/0:(0[5-9]|1\d) played/);
  expect(await titles(page)).toEqual(['Bravo', 'Charlie']);
});
