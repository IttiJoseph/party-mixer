import { findBars } from './analysis/bars';
import { alignGrid, findGrid } from './analysis/grid';
import { matchGain } from './analysis/level';
import { findPhrases } from './analysis/phrases';
import { takePicture } from './analysis/picture';
import { SURE, type Analysis } from './analysis/points';
import { BAR_NETS, PHRASE_NETS } from './analysis/weights';
import type { Track } from './audio/play';
import { barLength, barTime, nearestBar, type Grid } from './audio/tempo';

/** Below this confidence, the beat found may well be wrong. */
export const UNSURE = 0.6;

export interface Song extends Track, Analysis {
  file: string;
  confidence: number;
}

/** Decodes a song and finds its beat. Fails if the browser can't play it. */
export async function readSong(context: BaseAudioContext, data: Blob, file: string): Promise<Song> {
  const buffer = await context.decodeAudioData(await data.arrayBuffer());
  const { duration, sampleRate } = buffer;
  const mono = mixDown(buffer);
  const { confidence, ...rough } = findGrid(mono, sampleRate, 0.25 * duration, 0.75 * duration);
  const bars = readBars(mono, sampleRate) ?? { grid: rough, sure: [], phrases: [] };
  return { file, buffer, duration, ...bars, confidence, gain: matchGain(mono) };
}

/** Finds a song's bars and phrases. Undefined if no bar is certain enough to rely on. */
export function readBars(mono: Float32Array, sampleRate: number): Omit<Analysis, 'duration'> | undefined {
  const duration = mono.length / sampleRate;
  const picture = takePicture(mono, sampleRate);
  const bars = findBars(picture, BAR_NETS);
  if (!bars?.sure.some((chance) => chance >= SURE)) return undefined;
  const grid = alignGrid(mono, sampleRate, bars.grid, 0.25 * duration, 0.75 * duration);
  if (!grid) return undefined;
  const phrases = findPhrases(picture, bars.sure.map((_, i) => barTime(grid, i + 1)), PHRASE_NETS);
  return { grid, sure: bars.sure, phrases };
}

export function mixDown(buffer: AudioBuffer): Float32Array {
  const mono = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    buffer.getChannelData(c).forEach((sample, i) => (mono[i] += sample / buffer.numberOfChannels));
  }
  return mono;
}

/** The bar nearest three quarters of the way through. */
export function defaultLeaveBar({ grid, duration }: Song): number {
  return Math.max(1, nearestBar(grid, 0.75 * duration));
}

/** The number of the first bar that doesn't start before the song does. */
export function firstBarInside(grid: Grid): number {
  // The tolerance matches planMix's, for a bar line that rounding has left just below 0.
  return Math.max(1, Math.ceil(1 - (grid.firstBar + 1e-9) / barLength(grid)));
}
