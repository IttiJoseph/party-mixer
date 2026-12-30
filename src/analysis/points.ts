/** Picks the bars where one song is left and the next one starts. */
import type { Phrase } from './phrases';
import { barLength, barTime, nearestBar, type Grid } from '../audio/tempo';

/**
 * How sure it must be that a bar starts at a spot. On songs it hadn't seen, the
 * bar finder was wrong at under 2 in 100 of the spots it was this sure about.
 */
export const SURE = 0.95;
/** How strong the signs of a new phrase must be: of a new part, and of a multiple of 4 bars. */
const NEW_PART = 0.5;
const ON_LINE = 0.85;
/** A song is best left about three quarters of the way through, and between these. */
const LEAVE = 0.75;
const LEAVE_FROM = 0.55;
const LEAVE_TO = 0.92;

/**
 * Why a bar was picked. `phrase`: the music seems to move on there, and a bar
 * starts there. `bar`: a bar starts there. `unsure`: neither is known, so it is
 * only a guess, and the songs shouldn't be laid over each other there.
 */
export type Reason = 'phrase' | 'bar' | 'unsure';
export interface Point {
  bar: number;
  reason: Reason;
}

export interface Analysis {
  grid: Grid;
  duration: number;
  /** For each bar from bar 1, how likely it is that a bar really starts there. */
  sure: number[];
  phrases: Phrase[];
}

const isSure = ({ sure }: Analysis, bar: number) => (sure[bar - 1] ?? 0) >= SURE;
const isPhrase = ({ phrases }: Analysis, bar: number) => {
  const phrase = phrases[bar - 1];
  return phrase !== undefined && phrase.part >= NEW_PART && phrase.line >= ON_LINE;
};

/** What is known about a bar. */
export function reasonAt(song: Analysis, bar: number): Reason {
  if (!isSure(song, bar)) return 'unsure';
  return isPhrase(song, bar) ? 'phrase' : 'bar';
}

/** Where to leave a song, with at least `room` bars after it. */
export function pickLeave(song: Analysis, room: number): Point {
  const { grid, duration, sure } = song;
  const last = Math.floor((duration - grid.firstBar) / barLength(grid) + 1e-9) - room + 1;
  const usual = Math.max(1, Math.min(nearestBar(grid, LEAVE * duration), last));
  const bars = sure
    .map((_, i) => i + 1)
    .filter((bar) => {
      const share = barTime(grid, bar) / duration;
      return bar <= last && share >= LEAVE_FROM && share <= LEAVE_TO && isSure(song, bar);
    })
    .sort((a, b) => Math.abs(a - usual) - Math.abs(b - usual));
  const phrase = bars.find((bar) => isPhrase(song, bar));
  if (phrase !== undefined) return { bar: phrase, reason: 'phrase' };
  return bars.length > 0 ? { bar: bars[0], reason: 'bar' } : { bar: usual, reason: 'unsure' };
}

/** Where to start a song, given the first bar at which it is as loud as usual. */
export function pickStart(song: Analysis, strong: number): Point {
  const { grid, duration, sure } = song;
  const bars = sure
    .map((_, i) => i + 1)
    .filter((bar) => bar >= strong && barTime(grid, bar) <= duration / 2 && isSure(song, bar));
  const phrase = bars.find((bar) => isPhrase(song, bar));
  if (phrase !== undefined) return { bar: phrase, reason: 'phrase' };
  return bars.length > 0 ? { bar: bars[0], reason: 'bar' } : { bar: strong, reason: 'unsure' };
}
