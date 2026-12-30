/** Works out a change-over: where the first song is left, where the second comes in, and how. */
import { pickLeave, pickStart, reasonAt, SURE, type Reason } from '../analysis/points';
import { firstStrongBar } from '../analysis/shape';
import { GLIDE_SECONDS, planMix, type MixPlan } from '../audio/plan';
import type { Style } from '../audio/play';
import { barLength, barTime, matchTempo, nearestBar, type Grid } from '../audio/tempo';
import { LONG, analysisOf, spots, stretchAt, type Look, type Spot, type Stretch } from '../media/look';
import type { Choice, Length, Song } from '../night/night';
import { firstBarInside } from '../song';

/** Bars that both songs play for. A crossfade has no bars, so its lengths are in seconds. */
const BARS: Record<Exclude<Style, 'fade' | 'cut'>, Record<Length, number>> = {
  blend: { short: 4, medium: 8, long: 16 },
  bass: { short: 4, medium: 8, long: 16 },
  sweep: { short: 4, medium: 8, long: 16 },
  echo: { short: 1, medium: 2, long: 4 },
};
const FADE: Record<Length, number> = { short: 4, medium: 8, long: 16 };
/** A picked start or end may be moved this many bars to reach one that is sure. */
const NEARBY = 4;
/** A bar this little outside the picked part still counts as its start, in seconds. */
const SLACK = 0.15;
/** The two songs are together for at most this share of the second. */
const SHARE = 0.4;
/** A speed change smaller than this drifts too little to matter, so the file is played as it is. */
const SAME_SPEED = 0.0004;
const SHORTEST_GLIDE = 6;

/** Why a point was chosen. `yours`: the host lined the beats up there by hand. */
export type Why = Reason | 'yours';

export interface Join {
  style: Style;
  length: Length;
  /** The app picked the style. */
  auto: boolean;
  /** Times are in the files, in seconds. */
  leave: number;
  start: number;
  why: [leave: Why, start: Why];
  /** How the second song's speed is matched to the first's. In a crossfade it isn't. */
  plan: MixPlan;
  /** Whether the second song has to be prepared at another speed. */
  stretched: boolean;
  /** Whether the speeds could be matched, whatever the style. Undefined if not known. */
  fits?: boolean;
  /** Both songs keep to their bars, so they can only meet where a bar starts. */
  onBars: boolean;
  /** The bar lines each song goes by, if any were found. */
  grids: [Grid?, Grid?];
}

export interface Side {
  song: Song;
  /** Undefined while the app hasn't listened to the file yet. */
  look?: Look;
}

export interface Now {
  /** The first song can't be left before this moment, in its file. */
  earliest?: number;
  /** Leave as soon as possible, rather than at the best place. */
  soon?: boolean;
  /** The first song is still getting back to its own speed, so nothing can be matched to it. */
  unsteady?: boolean;
}

const isPicked = ({ song, look }: Side) => !song.whole || (look !== undefined && look.duration > LONG);

function shifted(stretch: Stretch | undefined, later = 0): Stretch | undefined {
  return stretch && { ...stretch, grid: { ...stretch.grid, firstBar: stretch.grid.firstBar - later } };
}

interface Point {
  time: number;
  why: Why;
}

/** What is known about a moment that was picked by hand, once it is moved to the nearest bar. */
function known(stretch: Stretch, time: number, byHand: boolean): Point {
  // Where no bars could be made out, moving it would only take it off the spot.
  if (stretch.sure.length === 0 && !byHand) return { time, why: 'unsure' };
  const bar = Math.max(nearestBar(stretch.grid, time), firstBarInside(stretch.grid));
  return { time: barTime(stretch.grid, bar), why: byHand ? 'yours' : reasonAt(analysisOf(stretch), bar) };
}

/** A song can't come in or leave closer to its end than this, in seconds. */
const LAST = 3;
/** Two places this close, in seconds, are the same one. */
const SAME = 1;

/** The places in a song where it could meet the other one, its beginning among them, each at the moment it would really happen. */
export function meetingSpots({ song, look }: Side, onBars: boolean, shift = 0): Spot[] {
  if (!look) return [];
  const landed = [{ time: song.start, sure: false }, ...spots(look)].flatMap(({ time, sure }): Spot[] => {
    const stretch = shifted(stretchAt(look, time), shift);
    if (!stretch || stretch.confidence === 0) return [{ time, sure }];
    const { grid } = stretch;
    const bar = Math.max(nearestBar(grid, time - shift), firstBarInside(grid));
    return [{ time: onBars ? barTime(grid, bar) : known(stretch, time - shift, shift !== 0).time, sure }];
  });
  const kept: Spot[] = [];
  for (const spot of landed.sort((a, b) => Number(b.sure) - Number(a.sure))) {
    const isInside = spot.time >= song.start - SLACK && spot.time <= song.end - LAST;
    if (isInside && kept.every(({ time }) => Math.abs(time - spot.time) > SAME)) kept.push(spot);
  }
  return kept.sort((a, b) => a.time - b.time);
}

/** The sure bar nearest `time` between two limits. */
function sureBar({ grid, sure }: Stretch, time: number, from: number, to: number): number | undefined {
  return sure
    .map((_, i) => i + 1)
    .filter((bar) => sure[bar - 1] >= SURE && barTime(grid, bar) >= from && barTime(grid, bar) <= to)
    .sort((a, b) => Math.abs(barTime(grid, a) - time) - Math.abs(barTime(grid, b) - time))[0];
}

function startPoint(side: Side, stretch: Stretch | undefined, choice: Choice): Point {
  const { song, look } = side;
  const byHand = Boolean(choice.shift?.[1]);
  if (!stretch || stretch.confidence === 0) return { time: choice.start ?? song.start, why: 'unsure' };
  const { grid } = stretch;
  if (choice.start !== undefined) return known(stretch, choice.start, byHand);
  if (!isPicked(side)) {
    const analysis = analysisOf(stretch);
    const { bar } = pickStart(analysis, firstStrongBar(look!.levels, grid, firstBarInside(grid)));
    return known(stretch, barTime(grid, bar), byHand);
  }
  const reach = NEARBY * barLength(grid);
  const bar = sureBar(stretch, song.start, song.start - SLACK, song.start + reach);
  if (bar !== undefined) return known(stretch, barTime(grid, bar), byHand);
  return { time: song.start, why: 'unsure' };
}

/** Where to leave so that `overlap` more seconds fit before the song's end. */
function leavePoint(side: Side, stretch: Stretch | undefined, choice: Choice, overlap: number, now: Now): Point {
  const { song, look } = side;
  const byHand = Boolean(choice.shift?.[0]);
  const { earliest = -Infinity, soon = false } = now;
  const latest = song.end - overlap;
  if (!stretch || stretch.confidence === 0) {
    const usual = choice.leave ?? (isPicked(side) || !look ? latest : 0.75 * look.duration);
    return { time: soon ? earliest : Math.max(earliest, Math.min(usual, latest)), why: 'unsure' };
  }
  const { grid } = stretch;
  const bar = barLength(grid);
  let point: Point;
  if (soon) point = { time: -Infinity, why: 'unsure' };
  else if (choice.leave !== undefined) point = known(stretch, choice.leave, byHand);
  else if (isPicked(side)) {
    const sure = sureBar(stretch, latest, latest - NEARBY * bar, latest + SLACK);
    point = sure !== undefined ? known(stretch, barTime(grid, sure), byHand) : { time: latest, why: 'unsure' };
  } else {
    const picked = pickLeave(analysisOf(stretch), Math.round(overlap / bar));
    point = known(stretch, barTime(grid, picked.bar), byHand);
  }
  if (point.time >= earliest) return point;
  // Too late for that. The next sure bar will do, or else the next bar.
  const next = sureBar(stretch, earliest, earliest, Math.min(earliest + NEARBY * bar, latest + SLACK));
  if (next !== undefined) return known(stretch, barTime(grid, next), byHand);
  return known(stretch, barTime(grid, Math.ceil((earliest - grid.firstBar) / bar - 1e-6) + 1), byHand);
}

/** Plans the change-over between two songs. The host's choices come first, and the rest is Auto. */
export function planJoin(a: Side, b: Side, choice: Choice, now: Now = {}): Join {
  const [shiftA, shiftB] = choice.shift ?? [];
  const leaveNear = now.soon ? now.earliest! : (choice.leave ?? (isPicked(a) ? a.song.end - 12 : 0.75 * a.song.end));
  const near = Math.max(leaveNear, now.earliest ?? 0);
  const stretchA = shifted(a.look && stretchAt(a.look, near), shiftA);
  const stretchB = shifted(b.look && stretchAt(b.look, choice.start ?? b.song.start), shiftB);
  const clear = Boolean(stretchA?.confidence && stretchB?.confidence);
  const match = clear ? matchTempo(stretchA!.grid.bpm, stretchB!.grid.bpm) : undefined;
  const fits = match && match.matched && !now.unsteady;
  const start = startPoint(b, stretchB, choice);
  const room = b.song.end - start.time;

  const length = now.soon ? 'short' : (choice.length ?? 'medium');
  const plan = (style: Style): Join => {
    const barred = style !== 'fade' && clear && !now.unsteady;
    const bar = stretchA && barred ? barLength(stretchA.grid) : 2;
    let bars = style === 'fade' ? FADE[length] / bar : style === 'cut' ? 1 : BARS[style][length];
    while (bars > 1 && bars * bar > SHARE * room) bars /= 2;
    // When the first song must be left at once and there is little left of it, there is less time.
    const left = a.song.end - Math.max(now.earliest ?? -Infinity, a.song.start);
    while (bars > 1 && bars * bar > left - bar) bars /= 2;
    const leave = leavePoint(a, stretchA, choice, bars * bar, now);
    const grids: Join['grids'] = [stretchA?.grid, stretchB?.grid];
    const rest = { style, length, auto: choice.style === undefined, fits: match?.matched, grids };
    const glide = Math.min(GLIDE_SECONDS, Math.max(SHORTEST_GLIDE, (b.song.whole ? 0.7 : 1) * room - bars * bar - 12));
    if (barred) {
      const points = { leaveBar: nearestBar(stretchA!.grid, leave.time), startBar: nearestBar(stretchB!.grid, start.time), bars };
      const until = { grid: stretchA!.grid, duration: a.song.end + SLACK };
      const onBar = start.why === 'unsure' ? known(stretchB!, start.time, false) : start;
      try {
        const mix = planMix(until, { grid: stretchB!.grid, duration: b.look!.duration }, points, { mustMatch: false, glide });
        const stretched = Math.abs(mix.curve.rate - 1) > SAME_SPEED;
        return { ...rest, plan: mix, stretched, onBars: true, leave: mix.leaveA, start: mix.startB, why: [leave.why, onBar.why] };
      } catch {
        // There is no whole bar to spare. A crossfade needs none.
        if (style !== 'cut') return plan('fade');
      }
    }
    const free = Math.min(Math.max(leave.time, now.earliest ?? 0, a.song.start), a.song.end);
    const overlap = Math.max(0.05, Math.min(bars * bar, a.song.end - free));
    const curve = { rate: 1, hold: overlap, glide: SHORTEST_GLIDE };
    const own: MixPlan = { bars: overlap / 2, overlap, leaveA: free, startB: start.time, curve, renderSeconds: overlap, joinsOriginal: true };
    return { ...rest, plan: own, stretched: false, onBars: false, leave: free, start: start.time, why: [leave.why, start.why] };
  };

  if (choice.style) return plan(choice.style);
  // Where it isn't known where bars start, laying beats over each other could go badly wrong.
  if (!clear || now.unsteady) return plan('fade');
  const best = plan(fits ? 'blend' : 'echo');
  return best.why.includes('unsure') ? plan('fade') : best;
}
