/** Draws the two songs against each other, on one timeline that starts at the mix. */
import { READINGS } from './analysis/shape';
import { positionAt, timeAt, type Curve } from './audio/curve';
import { barLength, barTime, type Grid } from './audio/tempo';

/** Bars of the first song shown, and how many of them come before the mix. */
const SHOWN = 26;
const BEFORE = 6;
/** While listening, the view moves along once this much of it has been played. */
const FOLLOW = 0.7;
const COLUMN = 3;
const NUMBERED = 8;
const DIM = 0.22;

/** Where the songs lie on the timeline. Times are in seconds, and the mix starts at 0. */
export interface Layout {
  /** Tempo grid of the first song, which sets the scale. */
  scale: Grid;
  /** How long both songs play. */
  overlap: number;
  /** What is being heard, if anything is. */
  playhead: number | undefined;
}

/** One song on the timeline. */
export interface Lane {
  levels: Float32Array;
  duration: number;
  grid: Grid;
  /** Moment of the song that falls at the start of the mix. */
  at: number;
  /** How the song's speed changes after that. Unchanged if left out. */
  curve?: Curve;
  colour: string;
  /** Which side of the mix the song is heard on. */
  side: 'before' | 'after';
}

/** The moment of the song heard `t` seconds into the mix. Before the mix it runs at its first speed. */
export function songTime({ at, curve }: Pick<Lane, 'at' | 'curve'>, t: number): number {
  if (!curve) return at + t;
  return at + (t < 0 ? t * curve.rate : positionAt(curve, t));
}

/** The inverse of `songTime`. */
export function mixTime({ at, curve }: Pick<Lane, 'at' | 'curve'>, moment: number): number {
  const since = moment - at;
  if (!curve) return since;
  return since < 0 ? since / curve.rate : timeAt(curve, since);
}

/** Seconds covered by one pixel of a view `width` pixels wide. */
export function secondsPerPixel(scale: Grid, width: number): number {
  return (SHOWN * barLength(scale)) / width;
}

export function drawLane(canvas: HTMLCanvasElement, lane: Lane, { scale, overlap, playhead }: Layout): void {
  const { clientWidth: width, clientHeight: height } = canvas;
  if (width === 0) return;
  const ratio = window.devicePixelRatio;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const g = canvas.getContext('2d')!;
  g.scale(ratio, ratio);

  const step = secondsPerPixel(scale, width);
  const start = -BEFORE * barLength(scale);
  const left = Math.max(start, (playhead ?? start) - FOLLOW * width * step);
  const x = (t: number) => (t - left) / step;

  g.fillStyle = 'rgb(255 200 87 / 16%)';
  g.fillRect(x(0), 0, overlap / step, height);

  g.font = '13px "Bahnschrift", "DIN Alternate", "Segoe UI", sans-serif';
  const bar = barLength(lane.grid);
  const from = Math.max(1, Math.floor((songTime(lane, left) - lane.grid.firstBar) / bar) + 1);
  for (let n = from; barTime(lane.grid, n) < lane.duration; n++) {
    const at = x(mixTime(lane, barTime(lane.grid, n)));
    if (at > width) break;
    const numbered = (n - 1) % NUMBERED === 0;
    g.fillStyle = numbered ? '#5d756d' : '#30413c';
    g.fillRect(at, 0, 1, height);
    if (numbered) {
      g.fillStyle = '#b3c0b9';
      g.fillText(String(n), at + 5, 14);
    }
  }

  g.fillStyle = lane.colour;
  for (let column = 0; column < width; column += COLUMN) {
    const t = left + column * step;
    const first = Math.floor(songTime(lane, t) * READINGS);
    const last = Math.max(first + 1, Math.floor(songTime(lane, t + COLUMN * step) * READINGS));
    let level = 0;
    for (let i = Math.max(first, 0); i < Math.min(last, lane.levels.length); i++) level = Math.max(level, lane.levels[i]);
    if (level === 0) continue;
    const heard = lane.side === 'before' ? t < overlap : t >= 0;
    g.globalAlpha = heard ? 1 : DIM;
    const tall = Math.max(level * (height - 30), 1);
    g.fillRect(column, (height + 14 - tall) / 2, COLUMN - 1, tall);
  }
  g.globalAlpha = 1;

  g.fillStyle = '#ffc857';
  g.fillRect(x(lane.side === 'before' ? overlap : 0) - 1, 0, 2, height);
  if (playhead !== undefined) {
    g.fillStyle = '#f1efe6';
    g.fillRect(x(playhead) - 1, 0, 2, height);
  }
}
