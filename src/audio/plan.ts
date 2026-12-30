import { timeAt, type Curve } from './curve';
import { barLength, barTime, matchTempo, type Grid } from './tempo';

export const GLIDE_SECONDS = 30;
/** Prepared audio runs this far past the glide, to leave room to rejoin the original. */
const TAIL_SECONDS = 1;

/** Everything needed to prepare and play one blend. Times are in seconds. */
export interface MixPlan {
  bars: number;
  /** How long both songs play together. */
  overlap: number;
  /** Where in song A the blend starts. */
  leaveA: number;
  /** Where in song B the blend starts. */
  startB: number;
  curve: Curve;
  /** How much of song B to prepare at the changing speed. */
  renderSeconds: number;
  /** False if song B ends inside the prepared audio. */
  joinsOriginal: boolean;
}

interface Song {
  grid: Grid;
  duration: number;
}

/** Where a bar starts, refusing one from before the song does. */
function pointInSong(grid: Grid, bar: number): number {
  const time = barTime(grid, bar);
  // Shifting a bar line back and forth can leave a rounding error just below 0.
  if (time < -1e-9) throw new Error('Choose a later bar');
  return Math.max(time, 0);
}

/**
 * Plans a blend from song `a` into song `b`, shortened if `a` is nearly over.
 * Throws, with a message fit to show on screen, if there is no blend to make.
 * Without `mustMatch`, tempos too far apart are allowed, and `b` keeps its own.
 * `glide` is how long `b` takes to get back to its own speed.
 */
export function planMix(
  a: Song,
  b: Song,
  choice: { leaveBar: number; startBar: number; bars: number },
  { mustMatch = true, glide = GLIDE_SECONDS } = {},
): MixPlan {
  const match = matchTempo(a.grid.bpm, b.grid.bpm);
  const rate = match.matched ? match.rate : 1;
  if (!match.matched && mustMatch) throw new Error('These songs are too far apart in tempo to match');

  const leaveA = pointInSong(a.grid, choice.leaveBar);
  // The tolerance keeps a bar ending exactly at the song's end from being lost to rounding error.
  const barsLeft = Math.floor((a.duration - leaveA) / barLength(a.grid) + 1e-9);
  const bars = Math.min(choice.bars, barsLeft);
  if (bars < 1) throw new Error('The first song is too close to its end');

  const overlap = bars * barLength(a.grid);
  const startB = pointInSong(b.grid, choice.startBar);
  const curve = { rate, hold: overlap, glide };
  const rendered = renderFor(curve, b.duration - startB);
  if (rendered.songEnd < overlap - 1e-9) throw new Error('The second song is too close to its end');
  const { renderSeconds, joinsOriginal } = rendered;
  return { bars, overlap, leaveA, startB, curve, renderSeconds, joinsOriginal };
}

/** How much of a song with `left` seconds to go has to be prepared for a change of speed. */
function renderFor(curve: Curve, left: number) {
  const fullRender = curve.hold + curve.glide + TAIL_SECONDS;
  const songEnd = timeAt(curve, left);
  return { songEnd, renderSeconds: Math.min(fullRender, songEnd), joinsOriginal: songEnd >= fullRender };
}
