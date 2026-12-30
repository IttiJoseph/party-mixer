/**
 * The last test: runs the app's own choices on the marked songs that were kept apart, and compares
 * them with the marks and with how the app chose before.
 */
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { findBars, pictureCurve } from '../../src/analysis/bars';
import { fitGrid } from '../../src/analysis/grid';
import { findPhrases } from '../../src/analysis/phrases';
import { FRAMES } from '../../src/analysis/picture';
import { SURE, pickLeave, pickStart, type Reason } from '../../src/analysis/points';
import { READINGS, firstStrongBar } from '../../src/analysis/shape';
import { BAR_NETS, PHRASE_NETS } from '../../src/analysis/weights';
import { barTime, nearestBar, type Grid } from '../../src/audio/tempo';
import { CLOSE, miss, readPicture, readSongs, type Song } from './marks';

interface Result { reason: Reason | 'before'; onBar: boolean; onLine: boolean; onPart: boolean }
interface Report { id: string; genre: string; oldSure: boolean; old: Result[]; now: Result[]; spots: number; sure: number; wrong: number }

function judge(song: Song, time: number, reason: Result['reason']): Result {
  const bar = song.bars.findIndex((t) => Math.abs(t - time) < CLOSE);
  const start = song.parts.filter((b) => b <= bar).at(-1);
  return { reason, onBar: bar >= 0, onLine: bar >= 0 && start !== undefined && (bar - start) % 4 === 0, onPart: song.parts.includes(bar) };
}

function look(folder: string, song: Song): Report {
  const picture = readPicture(folder, song.id);
  const duration = picture.length / FRAMES;
  const powers = picture.frames.map((frame) => Math.sqrt(frame.reduce((sum, v) => sum + 10 ** (v / 10), 0)));
  const most = Math.max(...powers);
  const levels = Float32Array.from({ length: Math.floor(duration * READINGS) }, (_, i) => powers[Math.floor((i / READINGS) * FRAMES)] / most);

  const { curve, rate } = pictureCurve(picture);
  const from = Math.round(0.25 * curve.length);
  const fit = fitGrid(curve.slice(from, Math.round(0.75 * curve.length)), rate);
  const before: Grid = { bpm: fit.bpm, firstBar: (from / rate + fit.first) % (60 / fit.bpm) };
  const old = [nearestBar(before, 0.75 * duration), firstStrongBar(levels, before, 1)].map((bar) =>
    judge(song, barTime(before, bar), 'before'));

  const report = { id: song.id, genre: song.genre, oldSure: fit.confidence >= 0.6, old };
  const bars = findBars(picture, BAR_NETS);
  if (!bars) return { ...report, now: [], spots: 0, sure: 0, wrong: 0 };
  const { grid, sure } = bars;
  const phrases = findPhrases(picture, sure.map((_, i) => barTime(grid, i + 1)), PHRASE_NETS);
  const analysis = { grid, duration, sure, phrases };
  const now = [pickLeave(analysis, 8), pickStart(analysis, firstStrongBar(levels, grid, 1))].map(({ bar, reason }) =>
    judge(song, barTime(grid, bar), reason));
  const marked = sure.map((chance, i) => ({ chance, time: barTime(grid, i + 1) }))
    .filter(({ time }) => time > song.bars[0] - CLOSE && time < song.bars.at(-1)! + CLOSE);
  const kept = marked.filter(({ chance }) => chance >= SURE);
  return { ...report, now, spots: marked.length, sure: kept.length, wrong: kept.filter(({ time }) => miss(song.bars, time) >= CLOSE).length };
}

const share = (part: number, all: number) => `${part} of ${all} (${((100 * part) / Math.max(1, all)).toFixed(1)}%)`;

function show(name: string, reports: Report[]): void {
  console.log(`\n${name}: ${reports.length} songs`);
  const sum = (pick: (one: Report) => number) => reports.reduce((total, one) => total + pick(one), 0);
  console.log(`  bars it was sure about: ${share(sum((r) => r.sure), sum((r) => r.spots))}, wrong ${share(sum((r) => r.wrong), sum((r) => r.sure))}`);
  ['leave', 'start'].forEach((point, i) => {
    const old = reports.filter((r) => r.oldSure).map((r) => r.old[i]);
    const now = reports.flatMap((r) => r.now[i] ?? []);
    const wrong = (list: Result[]) => share(list.filter((r) => !r.onBar).length, list.length);
    console.log(`  ${point}, before, when sure: not on a bar ${wrong(old)}, not on a phrase line ${share(old.filter((r) => !r.onLine).length, old.length)}`);
    for (const reason of ['phrase', 'bar', 'unsure'] as const) {
      const list = now.filter((r) => r.reason === reason);
      console.log(`  ${point}, now, ${reason.padEnd(6)}: picked for ${share(list.length, reports.length)}, not on a bar ${wrong(list)}, not on a phrase line ${share(list.filter((r) => !r.onLine).length, list.length)}`);
    }
  });
}

async function main(folder: string): Promise<void> {
  const songs = readSongs(folder).filter(({ group }) => group === 'final');
  const threads = Math.max(1, availableParallelism() - 2);
  const parts = await Promise.all(
    Array.from({ length: threads }, (_, t) => new Promise<Report[]>((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: { folder, songs: songs.filter((_, i) => i % threads === t) } });
      worker.on('message', resolve);
      worker.on('error', reject);
    })),
  );
  const reports = parts.flat();
  show('All', reports);
  for (const genre of ['Hip-Hop', 'Pop', 'Dance/Electronic', 'R&B']) show(genre, reports.filter((r) => r.genre === genre));
  const missed = reports.filter((r) => r.now.some((one) => one.reason !== 'unsure' && !one.onBar));
  console.log(`\nSongs with a sure pick that misses the bar: ${missed.map(({ id }) => id).join(', ') || 'none'}`);
}

if (isMainThread) await main(process.argv[2]);
else parentPort!.postMessage(workerData.songs.map((song: Song) => look(workerData.folder, song)));
