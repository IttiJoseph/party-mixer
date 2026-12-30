import { expect, test, type Page } from '@playwright/test';
import { catalog, listened, song, start, titles, upNext } from './night';
import { text } from './sounds';

const NOTES = `# Notes

## The Long Night, Lisbon

| # | Time | Song and artist | Layered with |
|---|---|---|---|
| L-01 | 0:00-1:30 | Eve - Five | 1:00 of noise |
| L-02 | 1:30-4:00 | Fay - Six | |

## Another evening

| # | Time | Song and artist | Layered with |
|---|---|---|---|
| A-01 | 0:20-1:30 | Wrong | |
`;

/** 12 minutes, with a new part every 16 s. */
const FILES = { 'Long night.wav': song(120, 360), 'Alpha.wav': song(120, 24), 'tracks.txt': text('Tracklist\n0:00 Ann - One\n1:40 Bob - Two\n2:50 ID\n6:00 Dee - Four\n'), 'notes.md': text(NOTES) };
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
const lane = (page: Page) => page.getByRole('group', { name: 'The whole set' });
const slider = (page: Page, name: string) => lane(page).getByRole('slider', { name });
const at = async (page: Page, name: string) => Number(await slider(page, name).getAttribute('aria-valuenow'));

/** Drags across the whole set, from one time to another. */
async function pick(page: Page, from: number, to: number): Promise<void> {
  const box = (await lane(page).boundingBox())!;
  const x = (time: number) => box.x + (time / 720) * box.width;
  await page.mouse.move(x(from), box.y + 60);
  await page.mouse.down();
  await page.mouse.move(x((from + to) / 2), box.y + 60, { steps: 3 });
  await page.mouse.move(x(to), box.y + 60);
  await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
  await start(page, FILES);
  await button(page, /^Long night/).click();
  await expect(page.getByRole('heading', { name: 'Long night' })).toBeVisible();
});

test('picks a part, snapping to good places, and saves and queues it', async ({ page }) => {
  const good = lane(page).locator('.good').first();
  await expect(good).toBeAttached();
  const place = await good.evaluate((mark) => 7.2 * parseFloat(mark.style.left));
  await pick(page, place - 200, place - 3);
  await expect(lane(page).locator('.handle.snapped.end')).toHaveCount(1);
  const to = await at(page, 'End of the part');
  expect(to).toBe(Math.round(place));
  await slider(page, 'End of the part').press('ArrowLeft');
  await expect.poll(() => at(page, 'End of the part')).toBe(to - 1);
  await slider(page, 'End of the part').press('Shift+ArrowRight');
  await expect.poll(() => at(page, 'End of the part')).toBe(to);
  await button(page, /Undo/).click();
  await expect.poll(() => at(page, 'End of the part')).toBe(to - 1);
  await page.getByLabel('Call it').fill('The good bit');
  await button(page, 'Save to catalog').click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await button(page, 'Add to queue').click();
  await button(page, 'Back').click();
  await expect(catalog(page).locator('.part')).toContainText('The good bit');
  await expect.poll(() => titles(page)).toEqual(['The good bit']);
});

test('a second part of the same set is a new one, and a saved one can be changed', async ({ page }) => {
  await pick(page, 100, 200);
  await page.getByLabel('Call it').fill('First');
  await button(page, 'Save to catalog').click();
  await pick(page, 300, 400);
  await page.getByLabel('Call it').fill('Second');
  await button(page, 'Save to catalog').click();
  await button(page, 'Back').click();
  await expect(catalog(page).locator('.part .title')).toHaveText(['First', 'Second']);
  await button(page, 'Open First').click();
  await page.getByLabel('Call it').fill('Changed');
  await button(page, 'Save the changes').click();
  await button(page, 'Back').click();
  await expect(catalog(page).locator('.part .title')).toHaveText(['Changed', 'Second']);
});

test('cuts with C while it plays', async ({ page }) => {
  await pick(page, 100, 300);
  const box = (await lane(page).boundingBox())!;
  await page.mouse.click(box.x + (190 / 720) * box.width, box.y + 60);
  await expect(page.locator('.lane .playhead').first()).toBeAttached();
  await page.waitForTimeout(600);
  await page.keyboard.press('c');
  const list = page.getByRole('list', { name: 'Songs in this part' }).locator('li');
  await expect(list).toHaveCount(2);
  // On a bar, so on an even second here, a little after 190 s.
  await expect(list.nth(1)).toContainText(/3:(08|10|12)/);
  await button(page, 'Hear the end').click();
  await expect(button(page, 'Stop')).toBeVisible();
  await button(page, 'Stop').click();
  await button(page, 'Join song 2 to the one before').click();
  await expect(list).toHaveCount(0);
});

test('finds the songs of this set in notes that lie next to the music', async ({ page }) => {
  await pick(page, 20, 300);
  await button(page, 'Use the 2 songs from your notes').click();
  const names = page.getByRole('list', { name: 'Songs in this part' }).locator('input');
  await expect(names).toHaveCount(2);
  await expect(names.nth(0)).toHaveValue('Eve - Five');
  await expect(names.nth(1)).toHaveValue('Fay - Six');
});

test('cuts with a track list, and the pieces go in the queue as one block', async ({ page }) => {
  await pick(page, 60, 300);
  await button(page, 'Paste a track list').click();
  const box = page.getByRole('dialog', { name: 'Track list' });
  await box.getByLabel('The track list').fill('nothing here');
  await expect(box).toContainText('No times found');
  await box.getByRole('button', { name: 'tracks.txt' }).click();
  await expect(box).toContainText('4 songs found');
  await button(page, 'Cut the part with this').click();
  const names = page.getByRole('list', { name: 'Songs in this part' }).locator('input');
  await expect(names).toHaveCount(3);
  await expect(names.nth(0)).toHaveValue('Ann - One');
  await names.nth(2).fill('Cid - Three');
  await names.nth(2).press('Tab');
  await page.getByRole('list', { name: 'Songs in this part' }).locator('li').nth(1).getByRole('button', { name: /^Tags/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Bollywood' }).click();
  await page.getByLabel('Call it').fill('My part');
  await button(page, 'Add to queue').click();
  await button(page, 'Back').click();
  await expect.poll(() => titles(page)).toEqual(['Ann - One', 'Bob - Two', 'Cid - Three']);
  await expect(upNext(page).getByText('as recorded, nothing to do')).toHaveCount(2);
  await expect(upNext(page).locator('.block')).toContainText('My part');
  await expect(upNext(page).locator('[data-row]').nth(1)).toContainText('Bollywood');
  await button(page, 'Take out Bob - Two').click();
  await expect(upNext(page).getByText('1 song taken out')).toBeVisible();
  await expect(upNext(page).locator('.pill')).toHaveCount(1);
  await button(page, 'put it back').click();
  await expect.poll(() => titles(page)).toEqual(['Ann - One', 'Bob - Two', 'Cid - Three']);
});

test('a part being picked is still there after a reload', async ({ page }) => {
  await pick(page, 100, 200);
  const from = await at(page, 'Start of the part');
  await page.reload();
  await listened(page);
  await button(page, /^Long night/).click();
  await expect.poll(() => at(page, 'Start of the part')).toBe(from);
});

test('taking out the next piece while the set plays gives a change-over in its place', async ({ page }) => {
  await pick(page, 20, 600);
  await button(page, 'Paste a track list').click();
  await page.getByLabel('The track list').fill('0:00 One\n3:00 Two\n5:00 Three');
  await button(page, 'Cut the part with this').click();
  await button(page, 'Add to queue').click();
  await button(page, 'Back').click();
  await button(page, 'Start the music').click();
  await expect.poll(() => titles(page)).toEqual(['Two', 'Three']);
  await expect(page.getByText('the set goes on in')).toBeVisible();
  await expect(upNext(page).locator('.pill')).toHaveCount(0);
  await button(page, 'Take out Two').click();
  await expect.poll(() => titles(page), { timeout: 1000 }).toEqual(['Three']);
  await expect(upNext(page).locator('.pill')).toHaveCount(1);
  await expect(upNext(page).getByText('as recorded, nothing to do')).toHaveCount(0);
  await expect(page.getByText('next change-over in')).toBeVisible();
  await expect(upNext(page).locator('.pill')).toContainText('ready');
  await button(page, 'Undo taking out Two').or(button(page, /Undo/)).first().click();
  await expect(page.getByText('the set goes on in')).toBeVisible();
});

test('a block taken hold of by its name can be deleted with a key', async ({ page }) => {
  await pick(page, 20, 300);
  await button(page, 'Use the 2 songs from your notes').click();
  await button(page, 'Add to queue').click();
  await button(page, 'Back').click();
  await expect.poll(() => titles(page)).toHaveLength(2);
  await upNext(page).locator('.block .head .title').click();
  await page.keyboard.press('Delete');
  await expect.poll(() => titles(page)).toEqual([]);
});

test('an older version kept for the set doesn’t replace a newer one', async ({ page }) => {
  await pick(page, 200, 400);
  await page.getByLabel('Call it').fill('Good bit');
  await button(page, 'Save to catalog').click();
  await button(page, 'Undo').click();
  await expect(button(page, 'Save the changes')).toBeVisible();
  await button(page, 'Back').click();
  await button(page, 'Open Good bit').click();
  await page.getByLabel('Call it').fill('Better bit');
  // One song still, however far the start is moved.
  for (let i = 0; i < 4; i++) await slider(page, 'Start of the part').press('ArrowLeft');
  await expect(page.getByText('Uncut is fine too')).toBeVisible();
  await button(page, 'Save the changes').click();
  await button(page, 'Back').click();
  await button(page, /^Long night/).click();
  await expect(page.getByLabel('Call it')).toHaveValue('Better bit');
});

test('Escape closes only the box in front, wherever was clicked in it', async ({ page }) => {
  await pick(page, 60, 300);
  await button(page, 'Paste a track list').click();
  const box = page.getByRole('dialog', { name: 'Track list' });
  await box.getByRole('heading').click();
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  await expect(lane(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(catalog(page)).toBeVisible();
});
