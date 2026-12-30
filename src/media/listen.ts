/** Listens through a file once, noting how loud it is, where its bars start and how it feels. */
import { findGrid, onsets, STEP } from '../analysis/grid';
import { matchGain } from '../analysis/level';
import { READINGS } from '../analysis/shape';
import { readBars } from '../song';
import { FEEL_SECONDS, LONG, type Feel, type Look, type Stretch } from './look';
import type { Reader } from './reader';

/** A set is looked at in stretches of this many seconds, each starting halfway through the one before. */
const STRETCH = 120;
const HOP = STRETCH / 2;
const HIGH = 2000;

/** Finds the bars in part of a song that starts at `from` in its file. */
export function findStretch(mono: Float32Array, rate: number, from: number): Stretch {
  const seconds = mono.length / rate;
  const { confidence, ...rough } = findGrid(mono, rate, 0.25 * seconds, 0.75 * seconds);
  const { grid, sure, phrases } = readBars(mono, rate) ?? { grid: rough, sure: [], phrases: [] };
  return { from, to: from + seconds, grid: { ...grid, firstBar: grid.firstBar + from }, sure, phrases, confidence };
}

function feelOf(mono: Float32Array, rate: number): Feel {
  let all = 0;
  let high = 0;
  let below = 0;
  const step = 1 - Math.exp((-2 * Math.PI * HIGH) / rate);
  for (const sample of mono) {
    below += step * (sample - below);
    all += sample * sample;
    high += (sample - below) ** 2;
  }
  const level = Math.sqrt(all / mono.length);
  if (!(level > 1e-5)) return { level: 0, hits: 0, bright: 0 };
  const curves = onsets(mono, rate, 0, mono.length, Math.round(rate * STEP));
  const rises = curves.reduce((sum, curve) => sum + curve.reduce((a, b) => a + b, 0) / curve.length, 0);
  return { level, hits: rises / level, bright: Math.sqrt(high / all) };
}

function join(pieces: Float32Array[]): Float32Array {
  const whole = new Float32Array(pieces.reduce((sum, piece) => sum + piece.length, 0));
  let at = 0;
  for (const piece of pieces) {
    whole.set(piece, at);
    at += piece.length;
  }
  return whole;
}

/** `heard` is told now and then how far it is, with what is known up to there. */
export async function listen(
  reader: Reader,
  chapters: Look['chapters'],
  heard: (share: number, look: Look) => void = () => {},
): Promise<Look> {
  const { duration, title, artist } = reader.facts;
  const long = duration > LONG;
  const levels = new Float32Array(Math.floor(duration * READINGS));
  const feel: Feel[] = [];
  const stretches: Stretch[] = [];
  let squares = 0;
  let samples = 0;
  /** The latest pieces, as many as are still needed to find bars in. */
  let kept: Float32Array[] = [];
  let keptFrom = 0;
  let rate = 0;

  const look = (): Look => {
    const loudest = levels.reduce((a, b) => Math.max(a, b), 0) || 1;
    // The same as measuring all the samples at once, without having to hold them.
    const gain = matchGain(new Float32Array([Math.sqrt(squares / Math.max(1, samples))]));
    const small = Uint8Array.from(levels, (level) => Math.round((255 * level) / loudest));
    return { duration, title, artist, gain, feel: [...feel], stretches: [...stretches], chapters, levels: small };
  };

  let start = 0;
  let told = 0;
  for await (const piece of reader.scan(FEEL_SECONDS)) {
    const { mono } = piece;
    rate = piece.rate;
    const size = rate / READINGS;
    const first = Math.round(start * READINGS);
    for (let i = 0; Math.round((i + 1) * size) <= mono.length && first + i < levels.length; i++) {
      let sum = 0;
      const [from, to] = [Math.round(i * size), Math.round((i + 1) * size)];
      for (let j = from; j < to; j++) sum += mono[j] * mono[j];
      levels[first + i] = Math.sqrt(sum / (to - from));
      squares += sum;
      samples += to - from;
    }
    feel.push(feelOf(mono, rate));
    kept.push(mono);
    start += mono.length / rate;
    while (long && start - keptFrom >= STRETCH) {
      stretches.push(findStretch(join(kept), rate, keptFrom));
      kept = kept.slice(HOP / FEEL_SECONDS);
      keptFrom += HOP;
    }
    if (long && start - told >= 60) {
      told = start;
      heard(start / duration, look());
    }
  }
  // What is left over: all of a song, or the end of a set.
  if (kept.length > 0 && start - keptFrom > (stretches.length > 0 ? HOP : 0)) stretches.push(findStretch(join(kept), rate, keptFrom));
  return look();
}
