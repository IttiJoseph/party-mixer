import { expect, test, type Page } from '@playwright/test';
import { catalog, offered, queued, song, start, titles, upNext } from './night';

const FILES = { 'Alpha.wav': song(120, 24, 1), 'Bravo.wav': song(124, 24, 2), 'Charlie.wav': song(121, 24, 3), 'Delta.wav': song(150, 24, 4) };
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
const shown = (page: Page) => catalog(page).locator('[data-entry] .title').evaluateAll((all) => all.map((title) => title.firstChild!.textContent));

async function tag(page: Page, name: string, ...tags: string[]): Promise<void> {
  for (const one of tags) {
    await offered(page, name).getByRole('button', { name: /^Tags/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: one, exact: true }).click();
  }
}

test.beforeEach(async ({ page }) => {
  page.on('dialog', (dialog) => dialog.accept());
  await start(page, FILES);
  await tag(page, 'Alpha', 'Groove', 'Bollywood');
  await tag(page, 'Bravo', 'Mellow', 'Dance');
  await tag(page, 'Charlie', 'Groove', 'Bollywood');
  await tag(page, 'Delta', 'Hype', 'DnB');
});

test('finds songs by plain words, however they are spelt', async ({ page }) => {
  const box = catalog(page).getByRole('searchbox');
  for (const [text, found] of [['bolywood', ['Alpha', 'Charlie']], ['chill', ['Bravo']], ['charly', ['Charlie']], ['drum and bass', ['Delta']]] as const) {
    await box.fill(text);
    await expect.poll(() => shown(page), text).toEqual(found);
  }
  await expect(catalog(page)).toContainText('Showing DnB');
  await box.fill('nothing like this');
  await expect(catalog(page)).toContainText('No song fits that.');
});

test('suggests what goes well after the song that is clicked, and says why', async ({ page }) => {
  await offered(page, 'Alpha').dblclick({ position: { x: 40, y: 10 } });
  await queued(page, 'Alpha').click({ position: { x: 40, y: 10 } });
  await expect(catalog(page).getByRole('heading', { name: 'Best next' })).toBeVisible();
  await expect.poll(async () => (await shown(page))[0]).toBe('Charlie');
  await expect(offered(page, 'Charlie').locator('.why')).toHaveText(/same energy · same kind · speed fits/);
  await catalog(page).getByRole('searchbox').fill('more mellow');
  await expect.poll(() => shown(page)).toEqual(['Bravo']);
  await expect(catalog(page)).toContainText('calmer than “Alpha”');
  await catalog(page).getByRole('searchbox').fill('');
  await button(page, /^✦ Goes well after/).click();
  await expect(catalog(page).getByRole('heading', { name: 'Best next' })).toBeHidden();
  await expect.poll(() => shown(page)).toEqual(['Alpha', 'Bravo', 'Charlie', 'Delta']);
});

test('swaps a song for something calmer or bigger, while the music plays', async ({ page }) => {
  for (const name of ['Bravo', 'Alpha', 'Bravo']) await offered(page, name).dblclick({ position: { x: 40, y: 10 } });
  await button(page, 'Start the music').click();
  await expect.poll(() => titles(page)).toEqual(['Alpha', 'Bravo']);
  await button(page, 'Swap Alpha').click();
  const panel = page.getByRole('region', { name: 'Swap' });
  await expect(panel).toContainText('Replace “Alpha” with…');
  await expect(catalog(page)).toBeHidden();
  await expect(panel.locator('.offer .title')).toHaveText([/^Charlie/]);
  await panel.getByRole('button', { name: /Calmer/ }).click();
  await expect(panel.locator('.offer .title')).toHaveText([/^Bravo/]);
  await panel.getByRole('button', { name: /Bigger/ }).click();
  await panel.getByRole('button', { name: 'Use this' }).click();
  await expect.poll(() => titles(page)).toEqual(['Delta', 'Bravo']);
  await expect(catalog(page)).toBeVisible();
  await expect(upNext(page).locator('.pill')).toHaveCount(2);
  await expect(page.getByRole('region', { name: 'Now playing' })).toContainText('NOW PLAYING');
  await button(page, /Undo/).click();
  await expect.poll(() => titles(page)).toEqual(['Alpha', 'Bravo']);
  await button(page, 'Swap Alpha').click();
  await button(page, 'Keep it').click();
  await expect(catalog(page)).toBeVisible();
});

test('the swap panel stays closed once its song is gone', async ({ page }) => {
  await offered(page, 'Bravo').dblclick({ position: { x: 40, y: 10 } });
  await button(page, 'Swap Bravo').click();
  await button(page, 'Take out Bravo').click();
  await expect(catalog(page)).toBeVisible();
  await button(page, /Undo/).click();
  await expect.poll(() => titles(page)).toEqual(['Bravo']);
  await expect(catalog(page)).toBeVisible();
});

test('the list of kinds can be changed', async ({ page }) => {
  await catalog(page).locator('.filters').getByRole('button', { name: 'Bollywood' }).click();
  await offered(page, 'Alpha').getByRole('button', { name: /^Tags/ }).click();
  await button(page, 'edit the list').click();
  await button(page, 'Remove the kind Bollywood').click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect.poll(() => shown(page)).toHaveLength(4);
  await expect(offered(page, 'Alpha')).not.toContainText('Bollywood');
  await expect(catalog(page).locator('.filters')).not.toContainText('Bollywood');
  await button(page, /Undo/).click();
  await expect(offered(page, 'Alpha')).toContainText('Bollywood');
});
