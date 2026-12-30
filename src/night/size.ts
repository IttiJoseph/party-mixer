/** Guesses how big a song feels, from how it sounds. It is only a guess, and the host's tag always wins. */
import { FEEL_SECONDS, type Feel, type Look } from '../media/look';
import type { Size, Song } from './night';

/** What a middling song measures. Found by looking at the numbers of about 30 dance, hip-hop and Bollywood files. */
const USUAL = { level: 0.25, hits: 0.03, bright: 0.28 };
/** A very loud file isn't always a hype song. */
const MOST_FROM_LEVEL = 0.6;
const MELLOW = -0.3;
const HYPE = 0.45;

/** How big a stretch of a file feels, about -1 to 1. 0 is middling. Undefined for silence, or if nothing is known. */
export function feelOf(look: Look, { start, end, whole }: Song): number | undefined {
  const from = Math.floor(start / FEEL_SECONDS);
  const heard = look.feel.slice(from, Math.max(from + 1, Math.ceil(end / FEEL_SECONDS))).filter(({ level }) => level > 0);
  if (heard.length === 0) return undefined;
  const average = (list: Feel[], name: keyof Feel) => list.reduce((sum, feel) => sum + feel[name], 0) / list.length;
  // How loud a set was recorded says nothing, so its parts are compared with the rest of it.
  const usual = whole ? USUAL.level : average(look.feel, 'level');
  const level = Math.log2(average(heard, 'level') / usual);
  const hits = Math.log2(Math.max(1e-3, average(heard, 'hits')) / USUAL.hits);
  return Math.max(-MOST_FROM_LEVEL, Math.min(MOST_FROM_LEVEL, level)) + 0.7 * hits + 2 * (average(heard, 'bright') - USUAL.bright);
}

export function guessSize(look: Look | undefined, song: Song): Size | undefined {
  const feel = look && feelOf(look, song);
  if (feel === undefined) return undefined;
  return feel < MELLOW ? 'mellow' : feel > HYPE ? 'hype' : 'groove';
}

/** The band of `feelOf` that each size stands for. */
const BANDS: Record<Size, [from: number, usual: number, to: number]> = {
  mellow: [-Infinity, MELLOW - 0.3, MELLOW],
  groove: [MELLOW, (MELLOW + HYPE) / 2, HYPE],
  hype: [HYPE, HYPE + 0.3, Infinity],
};

/** How big a song feels, going by its tag first and by its sound within that. */
export function energyOf(look: Look | undefined, song: Song): number | undefined {
  const feel = look && feelOf(look, song);
  if (!song.size) return feel;
  const [from, usual, to] = BANDS[song.size];
  return feel !== undefined && feel >= from && feel <= to ? feel : usual;
}
