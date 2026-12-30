/** Helpers for testing the main app with made-up songs, in a real folder that the browser keeps for the page. */
import { expect, type Page } from '@playwright/test';
import { BUSY, ROCK, makeSong } from '../unit/songs';
import { wav, type Buffer } from './sounds';

/** A song with drums and chords, in which a new part starts every 8 bars. `levels` says how loud each part is. */
export function song(bpm: number, bars: number, seed = 1, levels: number[] = []): Buffer {
  const parts = Array.from({ length: Math.ceil(bars / 8) }, (_, i) =>
    i % 2 ? { bars: 8, chords: [3, 8, 10, 3], drums: BUSY, level: levels[i] ?? 1 } : { bars: 8, chords: [0, 5, 7, 0], drums: ROCK, level: levels[i] ?? 0.7 },
  );
  return wav(makeSong(parts, { bpm, seed }).mono);
}

/** Makes "Choose a folder" pick a folder with these files in it. */
export async function fillFolder(page: Page, files: Record<string, Buffer>): Promise<void> {
  for (const [name, content] of Object.entries(files)) {
    await page.evaluate(
      async ({ name, content }) => {
        const root = await navigator.storage.getDirectory();
        const folder = await root.getDirectoryHandle('music', { create: true });
        const writer = await (await folder.getFileHandle(name, { create: true })).createWritable();
        await writer.write(Uint8Array.from(atob(content), (letter) => letter.charCodeAt(0)));
        await writer.close();
      },
      { name, content: content.toString('base64')  },
    );
  }
}

export async function start(page: Page, files: Record<string, Buffer>): Promise<void> {
  await page.addInitScript(() => {
    window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('music');
  });
  // The development server reloads the page once if the app was changed just before.
  await expect(async () => {
    await page.goto('/');
    await fillFolder(page, files);
  }).toPass();
  await page.getByRole('button', { name: 'Choose a music folder' }).click();
  await listened(page);
}

/** Waits until every file has been listened to. */
export async function listened(page: Page): Promise<void> {
  await expect(page.locator('[data-entry], .set').first()).toBeVisible();
  await expect(page.getByText(/Listening to \d+ file/)).toBeHidden({ timeout: 30_000 });
}

export const upNext = (page: Page) => page.getByRole('region', { name: 'Up next' });
export const catalog = (page: Page) => page.getByRole('region', { name: 'My catalog' });
export const queued = (page: Page, title: string) => upNext(page).locator('[data-row]').filter({ hasText: title });
export const offered = (page: Page, title: string) => catalog(page).locator('[data-entry]').filter({ hasText: title });

/** The titles up next, in order. */
export const titles = (page: Page) => upNext(page).locator('[data-row] .title').allTextContents();
