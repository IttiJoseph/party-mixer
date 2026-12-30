/** What goes well after a song: about as big, the same kind, and at a speed that can be matched. */
import { matchTempo } from '../audio/tempo';
import { SIZES, type Size } from './night';

/** What there is to go by for one song. Anything may be unknown. */
export interface Traits {
  size?: Size;
  /** How big it feels, about -1 to 1. */
  energy?: number;
  kind?: string;
  /** Beats a minute at its start and at its end. */
  speedIn?: number;
  speedOut?: number;
}

export type Direction = 'calmer' | 'same' | 'bigger';

/** Two songs this close feel the same. */
const CLOSE = 0.22;

const step = (size: Size | undefined) => (size ? SIZES.indexOf(size) : undefined);

/** How a song compares with another, or undefined if that isn't known. */
export function compare(from: Traits, to: Traits): Direction | undefined {
  const [a, b] = [step(from.size), step(to.size)];
  if (a !== undefined && b !== undefined && a !== b) return b < a ? 'calmer' : 'bigger';
  if (from.energy === undefined || to.energy === undefined) return a !== undefined && a === b ? 'same' : undefined;
  const by = to.energy - from.energy;
  return Math.abs(by) <= CLOSE ? 'same' : by < 0 ? 'calmer' : 'bigger';
}

/** Whether `to` can be brought to the speed of `from`. Undefined if either isn't known. */
export function speedsFit(from: Traits, to: Traits): boolean | undefined {
  return from.speedOut && to.speedIn ? matchTempo(from.speedOut, to.speedIn).matched : undefined;
}

/** How well a song goes after another, and why, in a few plain words. */
export function goesAfter(from: Traits, to: Traits): { score: number; why: string[] } {
  let score = 0;
  const why: string[] = [];
  const how = compare(from, to);
  const [a, b] = [step(from.size), step(to.size)];
  const steps = a !== undefined && b !== undefined ? Math.abs(a - b) : 0;
  if (steps === 2) score -= 3;
  else if (how === 'same') {
    score += 2;
    why.push('same energy');
  } else if (how) {
    score += 1;
    why.push(how === 'calmer' ? 'a bit calmer' : 'a bit bigger');
  }
  if (from.kind && to.kind === from.kind) {
    score += 2;
    why.push('same kind');
  }
  const fits = speedsFit(from, to);
  if (fits) {
    score += 2;
    why.push('speed fits');
  } else if (fits === false) score -= 1;
  if (from.energy !== undefined && to.energy !== undefined) score -= Math.min(1, Math.abs(to.energy - from.energy));
  return { score, why };
}

/** How well a song fits between two others. The one before counts most. */
export function fitsBetween(before: Traits | undefined, after: Traits | undefined, song: Traits): { score: number; why: string[] } {
  const first = before ? goesAfter(before, song) : { score: 0, why: [] };
  const next = after ? goesAfter(song, after) : undefined;
  const why: string[] = first.why.filter((reason) => reason === 'speed fits' || reason === 'same kind');
  if (next && next.why.includes('speed fits')) why.push('leads well into the next one');
  return { score: first.score + (next?.score ?? 0) / 2, why };
}
