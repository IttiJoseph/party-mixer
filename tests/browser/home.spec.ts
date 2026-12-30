import { chromium, expect, test, type Locator, type Page } from '@playwright/test';
import { catalog, fillFolder, listened, offered, queued, song, start, titles, upNext } from './night';
import { text } from './sounds';

const FILES = { 'Alpha.wav': song(120, 24, 1), '02 Bravo.wav': song(124, 24, 2), 'Charlie.wav': song(140, 24, 3), 'broken.mp3': text('nothing'), 'notes.pdf': text('nothing') };
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** Drops onto a place in an element, where 0 is its top and 1 its bottom. */
async function drag(page: Page, from: Locator, to: Locator, share = 0.5): Promise<void> {
  const box = (await to.boundingBox())!;
  await from.hover({ position: { x: 40, y: 10 } });
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + box.height * share, { steps: 5 });
  // A real mouse keeps telling where it is, also once the queue has made room for the song.
  for (const by of [61, 62, 61]) await page.mouse.move(box.x + by, box.y + box.height * share);
  await page.mouse.up();
}

/** Puts the three songs up next, in order. */
async function lineUp(page: Page): Promise<void> {
  for (const name of ['Alpha', 'Bravo', 'Charlie']) await offered(page, name).dblclick({ position: { x: 40, y: 10 } });
  await expect.poll(() => titles(page)).toEqual(['Alpha', 'Bravo', 'Charlie']);
}

test.beforeEach(({ page }) => start(page, FILES));

test('lists the songs in a folder, and says what can’t be played', async ({ page }) => {
  await expect(catalog(page).locator('[data-entry] .title')).toHaveText(['Alpha', 'Bravo', 'Charlie']);
  await expect(page.getByText('Can’t play broken.mp3.')).toBeVisible();
  await expect(offered(page, 'Alpha')).toContainText('0:48');
  await catalog(page).getByRole('searchbox').fill('brav');
  await expect(catalog(page).locator('[data-entry] .title')).toHaveText(['Bravo']);
});

test('drops between songs to add, and on a song to replace', async ({ page }) => {
  await drag(page, offered(page, 'Alpha'), upNext(page).getByText('Nothing lined up yet.'));
  await drag(page, offered(page, 'Bravo'), queued(page, 'Alpha'), 0.95);
  expect(await titles(page)).toEqual(['Alpha', 'Bravo']);
  await drag(page, offered(page, 'Charlie'), queued(page, 'Bravo'), 0.05);
  expect(await titles(page)).toEqual(['Alpha', 'Charlie', 'Bravo']);
  await drag(page, offered(page, 'Bravo'), queued(page, 'Alpha'), 0.5);
  expect(await titles(page)).toEqual(['Bravo', 'Charlie', 'Bravo']);
  await expect(upNext(page).locator('.pill')).toHaveCount(2);
  await button(page, '↶ Undo').click();
  await expect.poll(() => titles(page)).toEqual(['Alpha', 'Charlie', 'Bravo']);
});

test('reorders by dragging, and takes a song out by dragging it to the catalog', async ({ page }) => {
  await lineUp(page);
  await drag(page, queued(page, 'Charlie'), queued(page, 'Alpha'), 0.2);
  await expect.poll(() => titles(page)).toEqual(['Charlie', 'Alpha', 'Bravo']);
  await drag(page, queued(page, 'Alpha'), catalog(page).locator('.scroll'), 0.7);
  await expect.poll(() => titles(page)).toEqual(['Charlie', 'Bravo']);
  await expect(offered(page, 'Alpha')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => titles(page)).toEqual(['Charlie', 'Alpha', 'Bravo']);
});

test('selects several and moves, adds or deletes them together', async ({ page }) => {
  await offered(page, 'Alpha').click({ position: { x: 40, y: 10 } });
  await offered(page, 'Charlie').click({ position: { x: 40, y: 10 }, modifiers: ['Shift'] });
  await button(page, 'Add to end').click();
  await expect.poll(() => titles(page)).toEqual(['Alpha', 'Bravo', 'Charlie']);
  await offered(page, 'Charlie').click({ position: { x: 40, y: 10 } });
  await button(page, 'Play next').click();
  await expect.poll(() => titles(page)).toEqual(['Charlie', 'Alpha', 'Bravo', 'Charlie']);
  await queued(page, 'Alpha').click({ position: { x: 40, y: 10 } });
  await queued(page, 'Bravo').click({ position: { x: 40, y: 10 }, modifiers: ['ControlOrMeta'] });
  await drag(page, queued(page, 'Bravo'), queued(page, 'Charlie').first(), 0.1);
  await expect.poll(() => titles(page)).toEqual(['Alpha', 'Bravo', 'Charlie', 'Charlie']);
  await queued(page, 'Alpha').focus();
  await page.keyboard.press('Delete');
  await expect.poll(() => titles(page)).toEqual(['Charlie', 'Charlie']);
});

test('tags belong to the copy they are put on', async ({ page }) => {
  await lineUp(page);
  await queued(page, 'Alpha').getByRole('button', { name: /^Tags/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Hype' }).click();
  await queued(page, 'Alpha').getByRole('button', { name: /^Tags/ }).click();
  await page.getByRole('dialog').getByPlaceholder('A kind of your own').fill('Garage');
  await page.keyboard.press('Enter');
  await expect(queued(page, 'Alpha').locator('.tag')).toHaveText(['Hype', 'Garage']);
  await expect(offered(page, 'Alpha')).not.toContainText('Garage');
  await offered(page, 'Bravo').getByRole('button', { name: /^Tags/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Garage' }).click();
  await expect(offered(page, 'Bravo')).toContainText('Garage');
  await expect(queued(page, 'Bravo')).not.toContainText('Garage');
});

test('everything is still there after a reload', async ({ page }) => {
  await lineUp(page);
  await queued(page, 'Bravo').getByRole('button', { name: /^Take out/ }).click();
  await button(page, 'Line-ups').click();
  await page.getByLabel('Name of this line-up').fill('Saturday');
  await button(page, 'Save line-up').click();
  await expect(page.getByText('Saved “Saturday”')).toBeVisible();
  await queued(page, 'Charlie').getByRole('button', { name: /^Take out/ }).click();
  await offered(page, 'Charlie').getByRole('button', { name: /^Tags/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Dance' }).click();
  await page.reload();
  await listened(page);
  await expect.poll(() => titles(page)).toEqual(['Alpha']);
  await expect(offered(page, 'Charlie')).toContainText('Dance');
  await button(page, 'Line-ups').click();
  await page.getByRole('dialog').getByRole('button', { name: /^Saturday/ }).click();
  await expect.poll(() => titles(page)).toEqual(['Alpha', 'Charlie']);
});

test('a file that can’t be opened doesn’t keep the others out', async ({ page }) => {
  await page.evaluate(() => {
    const { getFile } = FileSystemFileHandle.prototype;
    FileSystemFileHandle.prototype.getFile = function () {
      return this.name === '02 Bravo.wav' ? Promise.reject(new DOMException('Gone', 'NotFoundError')) : getFile.call(this);
    };
  });
  await fillFolder(page, { 'Echo.wav': song(120, 8, 9) });
  await catalog(page).getByRole('button', { name: '+ Folder' }).click();
  await expect(offered(page, 'Echo')).toBeVisible();
});

test('says so when what was saved can’t be opened', async ({ page }) => {
  await page.addInitScript(() => {
    indexedDB.open = () => {
      throw new DOMException('Broken', 'UnknownError');
    };
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

/** Saves what is known about more files, as if many had been added. */
const addLooks = (page: Page, count: number) =>
  page.evaluate(async (count) => {
    const done = <T>(request: IDBRequest<T>) => new Promise<T>((resolve) => (request.onsuccess = () => resolve(request.result)));
    const transaction = (await done(indexedDB.open('party-mixer'))).transaction('looks', 'readwrite');
    const store = transaction.objectStore('looks');
    const [look] = await done(store.getAll());
    for (let i = 0; i < count; i++) store.put({ ...look, levels: new Uint8Array(40_000).fill(i) }, `v1:other${i}`);
    await new Promise((resolve) => (transaction.oncomplete = resolve));
  }, count);

/** The tests above keep what is saved in memory. A real browser keeps it on disk, which is slower to give it back. */
test('opens again from disk, after the browser was closed', async ({ baseURL }, info) => {
  const open = () => chromium.launchPersistentContext(info.outputPath('profile'), { channel: 'chrome', baseURL });
  let context = await open();
  await start(context.pages()[0], FILES);
  await lineUp(context.pages()[0]);
  await addLooks(context.pages()[0], 40);
  for (let i = 0; i < 4; i++) {
    await context.close();
    context = await open();
    const page = context.pages()[0];
    const errors: string[] = [];
    page.on('pageerror', ({ message }) => errors.push(message));
    await page.goto('/');
    await expect.poll(() => titles(page)).toEqual(['Alpha', 'Bravo', 'Charlie']);
    expect(errors).toEqual([]);
  }
  await context.close();
});
