/**
 * Teaches the bar and phrase finders from the marked songs, and writes what they learned to
 * `src/analysis/weights.json`. Songs in the `final` group are never touched here: `score.ts` uses them.
 * Every number printed comes from songs that the finder being judged hadn't seen.
 */
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import {
  SHIFTS, bestGuess, compareGuesses, guesses, nearbyClues, slipAt, verdictClues, type Side,
} from '../../src/analysis/bars';
import { chance, last, run, shares, type Net } from '../../src/analysis/net';
import { phraseClues } from '../../src/analysis/phrases';
import { FRAMES } from '../../src/analysis/picture';
import { learn, type Choice } from './learn';
import { CLOSE, miss, readPicture, readSongs, type Song } from './marks';

const HIDDEN = 8;
const GROUPS = [0, 1, 2, 3, 4];
/** Stretches of a song that stand in for short songs, in seconds. */
const STRETCH = 44;

/** Choices as plain lists, to hand between threads. */
interface Stored { song: string; group: number; count: number; right: boolean[]; weight: number }
interface Batch { inputs: number; list: Stored[]; values: Float32Array }
type Kind = 'whole' | 'nearby' | 'part' | 'line';

class Pile {
  list: Stored[] = [];
  private rows: Float32Array[] = [];
  add({ id, group }: Song, options: Float32Array[], right: boolean[], weight = 1): void {
    this.list.push({ song: id, group: group as number, count: options.length, right, weight });
    this.rows.push(...options);
  }
  pack(): Batch {
    const inputs = this.rows[0]?.length ?? 0;
    const values = new Float32Array(this.rows.length * inputs);
    this.rows.forEach((row, i) => values.set(row, i * inputs));
    return { inputs, list: this.list, values };
  }
}

function join(batches: Batch[]): Batch {
  const full = batches.filter(({ list }) => list.length > 0);
  const shared = new Float32Array(new SharedArrayBuffer(4 * full.reduce((sum, { values }) => sum + values.length, 0)));
  let at = 0;
  for (const { values } of full) {
    shared.set(values, at);
    at += values.length;
  }
  return { inputs: full[0].inputs, list: full.flatMap(({ list }) => list), values: shared };
}

function unpack({ inputs, list, values }: Batch): (Choice & Stored)[] {
  let row = 0;
  return list.map((stored) => ({
    ...stored,
    options: Array.from({ length: stored.count }, () => values.subarray(row * inputs, ++row * inputs)),
  }));
}

/** Whether bars like these start where marked ones do, over most of a stretch. */
function agrees(song: Song, length: number, first: number, from: number, to: number, most: number): boolean {
  let hits = 0;
  let all = 0;
  for (let t = first + Math.ceil((from - first) / length - 1e-6) * length; t < to - 1e-6; t += length) {
    if (t < song.bars[0] - CLOSE || t > song.bars[song.bars.length - 1] + CLOSE) continue;
    all++;
    if (miss(song.bars, t) < CLOSE) hits++;
  }
  return all > 0 && hits / all >= most;
}

/** Looks at whole songs and stretches of them, and at every marked bar line. */
function lookAtSongs(folder: string, songs: Song[]) {
  const whole = new Pile();
  const part = new Pile();
  const line = new Pile();
  for (const song of songs) {
    const picture = readPicture(folder, song.id);
    const end = picture.length / FRAMES;
    const spans = [[0.25 * end, 0.75 * end, 0, end]];
    for (let t = 0; t + STRETCH <= end; t += STRETCH / 2) spans.push([t, t + STRETCH, t, t + STRETCH]);
    for (const [fitFrom, fitTo, from, to] of spans) {
      const inside = song.bars.filter((t) => t > from - 3 && t < to + 3);
      if (inside.length < 6) continue;
      const gaps = inside.slice(1).map((t, i) => t - inside[i]).sort((a, b) => a - b);
      const usual = gaps[gaps.length >> 1];
      const list = compareGuesses(picture, guesses(picture, fitFrom, fitTo), from, to);
      if (list.length === 0) continue;
      whole.add(
        song,
        list.map(({ clues }) => clues),
        list.map(({ guess: { length, first } }) =>
          Math.abs(length / usual - 1) < 0.015 && agrees(song, length, first, from, to, 0.9)),
        Math.min(1, 8 / spans.length),
      );
    }
    if (song.parts.length < 3) continue;
    const times = song.bars.filter((t) => t < end - 1);
    phraseClues(picture, times).forEach((clues, bar) => {
      const start = song.parts.filter((b) => b <= bar).at(-1);
      if (bar < 2 || start === undefined) return;
      part.add(song, [clues], [start === bar], 80 / times.length);
      line.add(song, [clues], [(bar - start) % 4 === 0], 80 / times.length);
    });
  }
  return { whole: whole.pack(), part: part.pack(), line: line.pack() };
}

interface Spot { song: string; group: number; right: boolean; whole: number; slips: [number, number]; sides: [number, number] }

/** Checks spots along each song, with bars found by a finder that hasn't seen it. */
function lookNearby(folder: string, songs: Song[], nets: Net[]) {
  const nearby = new Pile();
  const spots: Spot[] = [];
  for (const song of songs) {
    const picture = readPicture(folder, song.id);
    const best = bestGuess(picture, nets[song.group as number]);
    if (!best) continue;
    const { length, first } = best.guess;
    for (let time = first; time + length <= picture.length / FRAMES; time += 2 * length) {
      if (time < song.bars[0] - CLOSE || time > song.bars[song.bars.length - 1] + CLOSE) continue;
      const sides = ([-1, 1] as const).map((side) => {
        const clues = nearbyClues(picture, length, time, side);
        if (!clues) return -1;
        const from = side < 0 ? time - 8 * length : time;
        const right = clues.map((_, shift) => agrees(song, length, time + (shift / SHIFTS) * length, from, from + 8 * length, 0.85));
        nearby.add(song, clues, right);
        return nearby.list.length - 1;
      }) as [number, number];
      const slips = ([-1, 1] as const).map((side) => slipAt(picture, length, time, side)) as [number, number];
      spots.push({ song: song.id, group: song.group as number, right: miss(song.bars, time) < CLOSE, whole: best.share, slips, sides });
    }
  }
  return { nearby: nearby.pack(), spots };
}

/** Finds the weights that best turn a spot's checks into one chance. */
function weigh(rows: { clues: number[]; right: boolean; weight: number }[]): number[] {
  const n = rows[0].clues.length;
  const weights = new Array<number>(n).fill(0);
  const drift = new Array<number>(n).fill(0);
  const spread = new Array<number>(n).fill(0);
  const total = rows.reduce((sum, { weight }) => sum + weight, 0);
  for (let step = 1; step <= 400; step++) {
    const slope = new Array<number>(n).fill(0);
    for (const { clues, right, weight } of rows) {
      const error = (chance(clues.reduce((sum, v, k) => sum + v * weights[k], 0)) - Number(right)) * weight;
      for (let k = 0; k < n; k++) slope[k] += (error * clues[k]) / total;
    }
    for (let k = 0; k < n; k++) {
      const now = slope[k] + 1e-4 * weights[k];
      drift[k] = 0.9 * drift[k] + 0.1 * now;
      spread[k] = 0.99 * spread[k] + 0.01 * now * now;
      weights[k] -= (0.05 * drift[k]) / (1 - 0.9 ** step) / (Math.sqrt(spread[k] / (1 - 0.99 ** step)) + 1e-9);
    }
  }
  return weights;
}

type Task =
  | { name: 'songs'; folder: string; songs: Song[] }
  | { name: 'nearby'; folder: string; songs: Song[]; nets: Net[] }
  | { name: 'learn'; batch: Batch; without: number | undefined; kind: Kind };

function work(task: Task): unknown {
  if (task.name === 'songs') return lookAtSongs(task.folder, task.songs);
  if (task.name === 'nearby') return lookNearby(task.folder, task.songs, task.nets);
  const choices = unpack(task.batch).filter(({ group }) => group !== task.without);
  // Neighbouring spots are nearly the same, so a third of them is plenty.
  const used = task.kind === 'nearby' ? choices.filter((_, i) => i % 3 === 0) : choices;
  const rounds = { whole: 10, nearby: 4, part: 8, line: 8 }[task.kind];
  return learn(used, HIDDEN, rounds, task.kind === 'whole' ? 2e-3 : 1e-3);
}

function hand<T>(task: Task): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: task });
    worker.on('message', resolve);
    worker.on('error', reject);
  });
}

const percent = (part: number, all: number) => `${((100 * part) / Math.max(1, all)).toFixed(1)}%`;

async function main(folder: string): Promise<void> {
  const songs = readSongs(folder).filter(({ group }) => group !== 'final');
  const threads = Math.max(1, availableParallelism() - 2);
  const piles = Array.from({ length: threads }, (_, t) => songs.filter((_, i) => i % threads === t));
  console.log(`${songs.length} songs to learn from`);

  /** One net for each group of songs, taught without it, and one taught on all. */
  const teach = (kind: Kind, batch: Batch) =>
    Promise.all([...GROUPS, undefined].map((without) => hand<Net>({ name: 'learn', batch, without, kind })));

  const seen = await Promise.all(piles.map((list) => hand<ReturnType<typeof lookAtSongs>>({ name: 'songs', folder, songs: list })));
  const [part, line] = (['part', 'line'] as const).map((kind) => join(seen.map((one) => one[kind])));
  const [wholeNets, partNets, lineNets] = await Promise.all([
    teach('whole', join(seen.map((one) => one.whole))),
    teach('part', part),
    teach('line', line),
  ]);

  const checked = await Promise.all(
    piles.map((list) => hand<ReturnType<typeof lookNearby>>({ name: 'nearby', folder, songs: list, nets: wholeNets })),
  );
  const nearby = join(checked.map((one) => one.nearby));
  const nearbyNets = await teach('nearby', nearby);
  const choices = unpack(nearby);
  let before = 0;
  const rows = checked.flatMap(({ nearby: { list }, spots }) => {
    const start = before;
    before += list.length;
    return spots.map((spot) => {
      const sides = spot.sides.map((index, k): Side | undefined => {
        if (index < 0) return undefined;
        const net = nearbyNets[spot.group];
        const parts = shares([...choices[start + index].options.map((option) => run(net, option)), last(net)]);
        return { own: parts[0], rival: Math.max(...parts.slice(1, SHIFTS)), slip: spot.slips[k] };
      });
      return { ...spot, clues: verdictClues(spot.whole, sides[0], sides[1]) };
    });
  });
  const perSong = new Map<string, number>();
  for (const { song } of rows) perSong.set(song, (perSong.get(song) ?? 0) + 1);
  const weighted = rows.map((row) => ({ ...row, weight: 1 / perSong.get(row.song)! }));
  const judged = GROUPS.flatMap((group) => {
    const weights = weigh(weighted.filter((row) => row.group !== group));
    return weighted
      .filter((row) => row.group === group)
      .map((row) => ({ ...row, sure: chance(row.clues.reduce((sum, v, k) => sum + v * weights[k], 0)) }));
  });
  console.log('\nBar starts: how sure, spots answered, wrong, songs with an answer');
  for (const limit of [0, 0.8, 0.9, 0.95, 0.97, 0.98]) {
    const kept = judged.filter(({ sure }) => sure >= limit);
    const wrong = kept.filter(({ right }) => !right).length;
    console.log(`  ${limit.toFixed(2)}  ${percent(kept.length, judged.length)}  ${percent(wrong, kept.length)}  ${percent(new Set(kept.map(({ song }) => song)).size, songs.length)}`);
  }

  const lines = unpack(line);
  const phrases = unpack(part).map((choice, i) => {
    const judge = (net: Net) => chance(run(net, choice.options[0]) - last(net));
    return { song: choice.song, isPart: choice.right[0], isLine: lines[i].right[0], part: judge(partNets[choice.group]), line: judge(lineNets[choice.group]) };
  });
  console.log('\nPhrase starts, with every bar known: limits, spots per song, not on a line, not a new part, songs with an answer');
  for (const [a, b] of [[0.5, 0.7], [0.5, 0.85], [0.6, 0.9]]) {
    const kept = phrases.filter((one) => one.part >= a && one.line >= b);
    console.log(`  ${a}/${b}  ${(kept.length / songs.length).toFixed(1)}  ${percent(kept.filter((one) => !one.isLine).length, kept.length)}  ${percent(kept.filter((one) => !one.isPart).length, kept.length)}  ${percent(new Set(kept.map(({ song }) => song)).size, songs.length)}`);
  }

  const short = ({ hidden, weights }: Net) => ({ hidden, weights: Array.from(weights, (v) => Number(v.toFixed(4))) });
  const learned = {
    bars: {
      whole: short(wholeNets[5]),
      nearby: short(nearbyNets[5]),
      sure: weigh(weighted).map((v) => Number(v.toFixed(4))),
    },
    phrases: { part: short(partNets[5]), line: short(lineNets[5]) },
  };
  writeFileSync('src/analysis/weights.json', `${JSON.stringify(learned)}\n`);
  console.log('\nWrote src/analysis/weights.json');
}

if (isMainThread) await main(process.argv[2]);
else parentPort!.postMessage(work(workerData as Task));
