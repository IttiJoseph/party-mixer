/** Reads the Harmonix Set: pictures of 912 songs, with their beats, bars and sections marked by people. */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { BANDS, develop, type Picture } from '../../src/analysis/picture';

/** These pictures show hits this much later than the marks do, in seconds. Measured. */
const LAG = 0.037;

export interface Song {
  id: string;
  title: string;
  genre: string;
  /** Start of every bar, in seconds. */
  bars: number[];
  /** The bars, counting from 0, where a new section starts. */
  parts: number[];
  /** Which fifth of the songs for building with it is in, or `final` if it is kept for the last test. */
  group: number | 'final';
}

function cells(line: string): string[] {
  return [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map(([, cell]) => cell.replace(/^"|"$/g, ''));
}

const byte = (text: string) => createHash('sha1').update(text).digest()[0];

export function readSongs(folder: string): Song[] {
  const [head, ...rows] = readFileSync(`${folder}/dataset/metadata.csv`, 'utf8').trim().split(/\r?\n/).map(cells);
  const about = new Map(rows.map((row) => [row[0], row]));
  return readdirSync(`${folder}/dataset/beats_and_downbeats`).map((file) => {
    const id = file.replace('.txt', '');
    const title = about.get(id)?.[head.indexOf('Title')] ?? '';
    const genre = about.get(id)?.[head.indexOf('Genre')] ?? '';
    const read = (kind: string) =>
      readFileSync(`${folder}/dataset/${kind}/${file}`, 'utf8').trim().split('\n').map((line) => line.trim().split(/\s+/));
    const beats = read('beats_and_downbeats').map(([time, place]) => ({ time: Number(time), place: Number(place) }));
    const bars = beats.filter(({ place }) => place === 1).map(({ time }) => time);
    const parts = new Set<number>();
    for (const [time, label] of read('segments')) {
      if (label === 'end' || label === 'silence') continue;
      const gaps = beats.map((beat) => Math.abs(beat.time - Number(time)));
      let i = gaps.indexOf(Math.min(...gaps));
      if (gaps[i] > 0.1) continue;
      // Marks often sit on the sung lead-in. The part itself starts at the next bar line.
      const step = beats[i].place === 2 ? -1 : 1;
      while (beats[i] && beats[i].place !== 1) i += step;
      if (beats[i]) parts.add(bars.indexOf(beats[i].time));
    }
    // Versions of one song go in the same group, so that none is tested on a song it learned from.
    const name = (title || id).toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]/g, '');
    const group = byte(`split1${name}`) >= 154 ? 'final' : byte(`f${name}`) % 5;
    return { id, title, genre, bars, parts: [...parts].sort((a, b) => a - b), group };
  });
}

/** Reads one picture, in NumPy's format, turning its powers into dB. */
export function readPicture(folder: string, id: string): Picture {
  const file = readFileSync(`${folder}/melspecs/${id}-mel.npy`);
  const start = 10 + file.readUInt16LE(8);
  const head = file.toString('latin1', 10, start);
  const count = Number(/\(80, (\d+)\)/.exec(head)![1]);
  if (!head.includes("'<f4'") || head.includes('True')) throw new Error(`Unexpected format: ${id}`);
  const powers = new Float32Array(file.buffer.slice(file.byteOffset + start, file.byteOffset + file.length));
  const frames = Array.from({ length: count }, (_, i) =>
    Float32Array.from({ length: BANDS }, (_, band) => 10 * Math.log10(powers[band * count + i] + 1e-10)),
  );
  return develop(frames, LAG);
}

/** How far a time is from the nearest in a sorted list. */
export function miss(list: number[], time: number): number {
  let from = 0;
  let to = list.length;
  while (from < to) {
    const middle = (from + to) >> 1;
    if (list[middle] < time) from = middle + 1;
    else to = middle;
  }
  return Math.min(Math.abs((list[from] ?? Infinity) - time), Math.abs((list[from - 1] ?? -Infinity) - time));
}

/** A bar start this close to a marked one counts as right, in seconds. */
export const CLOSE = 0.07;
