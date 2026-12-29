import { findGrid } from './analysis/grid';
import { matchGain } from './analysis/level';
import type { Track } from './audio/play';
import { barLength, nearestBar, type Grid } from './audio/tempo';

/** Below this confidence, the beat found may well be wrong. */
export const UNSURE = 0.6;

export interface Song extends Track {
  file: string;
  duration: number;
  grid: Grid;
  confidence: number;
}

/** Decodes a song and finds its beat. Fails if the browser can't play it. */
export async function readSong(context: BaseAudioContext, data: Blob, file: string): Promise<Song> {
  const buffer = await context.decodeAudioData(await data.arrayBuffer());
  const { duration, sampleRate } = buffer;
  const mono = mixDown(buffer);
  const { confidence, ...grid } = findGrid(mono, sampleRate, 0.25 * duration, 0.75 * duration);
  return { file, buffer, duration, grid, confidence, gain: matchGain(mono) };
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
