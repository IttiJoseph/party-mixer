import { expect, test } from '@playwright/test';
import { BUSY, ROCK, makeSong } from '../unit/songs';
import { clicks, wav } from './sounds';

test('asks about songs it is sure of, and lists the rest', async ({ page }) => {
  await page.goto('/bar-check.html');
  const chords = [0, 5, -4, 3];
  const song = makeSong([{ bars: 16, chords, drums: ROCK }, { bars: 24, chords, drums: BUSY }], { bpm: 118 });
  await page.locator('#files').setInputFiles([
    { name: 'sure.wav', mimeType: 'audio/wav', buffer: wav(song.mono) },
    { name: 'unsure.wav', mimeType: 'audio/wav', buffer: wav(clicks(120, 60)) },
  ]);
  await expect(page.locator('#title')).toHaveText('Song 1 of 1: sure.wav');
  await page.getByRole('button', { name: '▶ Version A' }).click();
  await page.getByRole('button', { name: 'A', exact: true }).click();
  await expect(page.locator('#report')).toContainText('unsure.wav: the app wasn\'t sure');
  await expect(page.locator('#report')).toContainText(/sure\.wav: app (right|WRONG) \(118 BPM/);
});
