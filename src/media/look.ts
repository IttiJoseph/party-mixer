/** What the app knows about a file after listening through it once. */
import { SURE, reasonAt, type Analysis } from '../analysis/points';
import type { Phrase } from '../analysis/phrases';
import { READINGS, loudnessChanges } from '../analysis/shape';
import { barTime, nearestBar, type Grid } from '../audio/tempo';

/** A file longer than this is a set. Its speed changes along the way, so it is looked at in stretches. */
export const LONG = 9 * 60;

/** The bars in one stretch of a file. Times are in the file, in seconds. */
export interface Stretch {
  from: number;
  to: number;
  grid: Grid;
  /** For each bar from bar 1, how likely it is that a bar really starts there. Empty if none could be made out. */
  sure: number[];
  phrases: Phrase[];
  /** How clear the beat is, from 0 to 1. At 0 there is none. */
  confidence: number;
}

/** How a stretch of `FEEL_SECONDS` sounds. All are averages. */
export interface Feel {
  /** Loudness, where 1 is as loud as can be. */
  level: number;
  /** How much gets suddenly louder, next to the loudness: much with drums, little with held notes. */
  hits: number;
  /** The share of the sound that is high, such as cymbals. */
  bright: number;
}
export const FEEL_SECONDS = 10;

export interface Look {
  duration: number;
  title?: string;
  artist?: string;
  /** Loudness, `READINGS` times a second, from 0 to 255 where 255 is the loudest moment. */
  levels: Uint8Array<ArrayBuffer>;
  /** Volume change that makes the file about as loud as the others. */
  gain: number;
  feel: Feel[];
  stretches: Stretch[];
  /** Songs marked inside the file, if it has such marks. */
  chapters: { at: number; title: string }[];
}

export const analysisOf = ({ grid, sure, phrases, to }: Stretch): Analysis => ({ grid, sure, phrases, duration: to });

/** The stretch that says most about a moment: where a bar most surely starts near it, else the one most centred on it. */
export function stretchAt({ stretches }: Pick<Look, 'stretches'>, time: number): Stretch | undefined {
  const near = stretches.filter(({ from, to }) => time >= from - 1 && time <= to + 1);
  const worth = (stretch: Stretch) => {
    const bar = nearestBar(stretch.grid, time);
    const sure = Math.max(0, ...[-1, 0, 1].map((by) => stretch.sure[bar + by - 1] ?? 0));
    return (sure >= SURE ? 1000 : 0) - Math.abs((stretch.from + stretch.to) / 2 - time);
  };
  return near.sort((a, b) => worth(b) - worth(a))[0];
}

/** Good places to jump in or out: where a bar surely starts, and the music seems to move on. In seconds. */
export function jumpPoints(look: Pick<Look, 'stretches'>): number[] {
  const found = look.stretches.flatMap((stretch) =>
    stretch.sure.flatMap((_, i) => {
      const time = barTime(stretch.grid, i + 1);
      // Each moment is judged by one stretch only, or slightly different ones would mark it twice.
      return reasonAt(analysisOf(stretch), i + 1) === 'phrase' && stretchAt(look, time) === stretch ? [time] : [];
    }),
  );
  return found.sort((a, b) => a - b).filter((time, i, all) => i === 0 || time - all[i - 1] > 1);
}

/** A place worth jumping to. `sure`: a new part starts there, on a bar. Otherwise it only seems so. */
export interface Spot {
  time: number;
  sure: boolean;
}

/** How likely a new part, and a bar, must be for a place to be worth trying. */
const MAYBE = 0.5;
/** Places closer together than this, in seconds, are taken as one, and the surer one is kept. */
const SPOTS_APART = 4;

/**
 * Every place worth jumping to. In many songs the app is sure of few places or none, so this also has
 * the likely ones: where a new part seems to start, and where the music clearly gets louder or quieter.
 */
export function spots(look: Pick<Look, 'stretches' | 'levels'>): Spot[] {
  const sure = jumpPoints(look);
  const parts = look.stretches.flatMap((stretch) =>
    stretch.phrases.flatMap(({ part }, i) => {
      const time = barTime(stretch.grid, i + 1);
      return part >= MAYBE && stretch.sure[i] >= MAYBE && stretchAt(look, time) === stretch ? [{ time, part }] : [];
    }),
  );
  const maybe = [...parts.sort((a, b) => b.part - a.part), ...loudnessChanges(look.levels).sort((a, b) => b.size - a.size)];
  const kept: Spot[] = sure.map((time) => ({ time, sure: true }));
  for (const { time } of maybe) {
    if (kept.every((other) => Math.abs(other.time - time) >= SPOTS_APART)) kept.push({ time, sure: false });
  }
  return kept.sort((a, b) => a.time - b.time);
}

/** The levels of one song in a file. */
export const levelsBetween = ({ levels }: Look, from: number, to: number) =>
  levels.subarray(Math.round(from * READINGS), Math.round(to * READINGS));
