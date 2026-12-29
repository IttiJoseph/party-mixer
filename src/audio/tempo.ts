/** Where a song's bars fall. Bars are 4 beats. */
export interface Grid {
  bpm: number;
  /** Start of bar 1, in seconds. */
  firstBar: number;
}

const BEATS_PER_BAR = 4;
const MAX_GAP = 0.08;

/**
 * Speed to play the incoming song (tempo `to`) so it keeps time with the
 * current one (tempo `from`). Half and double tempos count as equal.
 */
export function matchTempo(from: number, to: number): { rate: number; gap: number; matched: boolean } {
  const [rate] = [0.5, 1, 2]
    .map((multiple) => from / (to * multiple))
    .sort((a, b) => Math.abs(a - 1) - Math.abs(b - 1));
  const gap = Math.abs(rate - 1);
  // The tolerance keeps an exact 8% from failing through rounding error.
  return { rate, gap, matched: gap <= MAX_GAP + 1e-9 };
}

/** Length of one bar, in seconds. */
export function barLength(grid: Grid): number {
  return (BEATS_PER_BAR * 60) / grid.bpm;
}

/** Start time of a bar, in seconds. Bar 1 is at `firstBar`. */
export function barTime(grid: Grid, bar: number): number {
  return grid.firstBar + (bar - 1) * barLength(grid);
}

/** Number of the bar whose start is closest to `seconds`. */
export function nearestBar(grid: Grid, seconds: number): number {
  return Math.round((seconds - grid.firstBar) / barLength(grid)) + 1;
}
