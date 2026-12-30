import { expect, test, type Page } from '@playwright/test';
import { offered, song, start, titles } from './night';

const LONG = 'Very Long Song Name That Goes On And On And On Until It No Longer Fits Next To Anything Else At All';
/** Quiet for 16 seconds, loud until 0:48, and quiet again. */
const LEVELS = [0.15, 1, 1, 0.15];
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
const box = (page: Page) => page.getByRole('dialog', { name: 'Change-over' });
const time = async (page: Page, words: string) => {
  const [, minutes, seconds] = /at (\d+):(\d\d)/.exec((await box(page).getByText(words).textContent())!)!;
  return 60 * Number(minutes) + Number(seconds);
};

test.beforeEach(async ({ page }) => {
  await start(page, { [`First ${LONG}.wav`]: song(120, 32, 4, LEVELS), [`Second ${LONG}.wav`]: song(120, 32, 5, LEVELS) });
  for (const name of ['First', 'Second']) await offered(page, name).dblclick({ position: { x: 40, y: 10 } });
  await expect.poll(() => titles(page)).toEqual([`First ${LONG}`, `Second ${LONG}`]);
  await button(page, /^Change-over from First/).click();
  await box(page).getByRole('button', { name: 'Crossfade' }).click();
});

test('jumps to the places where the music changes, by dots and by earlier and later', async ({ page }) => {
  const second = box(page).getByRole('group', { name: /^Places to jump to in Second/ });
  const near = (list: number[], wanted: number) => list.some((at) => Math.abs(at - wanted) <= 1);
  const places = await second.getByRole('button').evaluateAll((all) =>
    all.map((dot) => { const [, m, s] = /at (\d+):(\d\d)/.exec(dot.getAttribute('aria-label')!)!; return 60 * Number(m) + Number(s); }));
  expect(near(places, 16)).toBe(true);
  expect(near(places, 48)).toBe(true);
  await second.getByRole('button').first().click();
  await expect.poll(() => time(page, 'comes in')).toBe(places[0]);
  // The button says where it goes, and goes there.
  for (const place of places.slice(1)) {
    const later = button(page, /^Move where it comes in later/);
    await expect(later).toContainText(`:${String(place % 60).padStart(2, '0')}`);
    await later.click();
    await expect.poll(() => time(page, 'comes in')).toBe(place);
  }
  await expect(button(page, /^Move where it comes in later/)).toBeDisabled();
  // The keys still work once the button can't be pressed any more.
  await page.keyboard.press('Escape');
  await expect(box(page)).toBeHidden();
});

test('fits any window', async ({ page }) => {
  for (const [width, height] of [[1440, 900], [1000, 592], [700, 700], [420, 800]]) {
    await page.setViewportSize({ width, height });
    const outside = () => box(page).evaluate((element) => {
      const { left, right } = element.getBoundingClientRect();
      const parts = [...element.querySelectorAll('h2, p, .line, .whole, .lane, .styles button, .actions button')];
      return parts.filter((part) => part.getBoundingClientRect().left < left || part.getBoundingClientRect().right > right).length + (left < 0 || right > innerWidth ? 1 : 0);
    });
    await expect.poll(outside).toBe(0);
    await expect(box(page).getByRole('button', { name: 'Done' })).toBeInViewport({ ratio: 1 });
    await expect(box(page).getByRole('button', { name: 'Close' })).toBeInViewport({ ratio: 1 });
  }
});
