/** Finds songs by what the host types: a name, more or less spelt right, or plain words such as "more mellow". */
import { SIZES, type Size } from './night';
import { compare, type Direction, type Traits } from './suggest';

export interface Found extends Traits {
  title: string;
  artist?: string;
}

/** One thing that was asked for. A song has to answer to each. */
type Wish = { word: string; size?: Size; kind?: string } | { than: Direction; word: string } | { not: { size?: Size; kind?: string }; word: string };

const SIZE_WORDS: Record<Size, string[]> = {
  mellow: ['mellow', 'chill', 'chilled', 'calm', 'soft', 'relaxed', 'relaxing', 'quiet', 'gentle', 'easy', 'slow', 'lowkey'],
  groove: ['groove', 'groovy', 'grooves', 'medium', 'bouncy', 'funky'],
  hype: ['hype', 'hyped', 'energetic', 'energy', 'banger', 'bangers', 'loud', 'party', 'wild', 'crazy', 'intense', 'big'],
};
const CALMER = ['calmer', 'mellower', 'softer', 'chiller', 'quieter', 'slower', 'smaller', 'gentler'];
const BIGGER = ['bigger', 'louder', 'hyper', 'wilder', 'harder', 'faster'];
/** Other names for the kinds that come with the app. */
const ALIASES: Record<string, string> = {
  hiphop: 'Hip hop', rap: 'Hip hop', bolly: 'Bollywood', hindi: 'Bollywood', desi: 'Bollywood', filmi: 'Bollywood', house: 'Dance', edm: 'Dance', techno: 'Dance', club: 'Dance',
  drumandbass: 'DnB', drumnbass: 'DnB', dandb: 'DnB', jungle: 'DnB', weird: 'Experimental',
};
/** Words that only link the others. */
const FILLER = new Set(['a', 'an', 'the', 'some', 'something', 'song', 'songs', 'music', 'track', 'tracks', 'stuff', 'please', 'play', 'and', 'or', 'bit', 'little', 'much', 'very', 'with', 'like', 'that', 'is', 'kind', 'of', 'vibe', 'vibes', 'more', 'less']);

export const plain = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();

/** How many letters are wrong, missing, extra or swapped, as long as it isn't more than `most`. */
export function slips(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let [before, last] = [[] as number[], Array.from({ length: b.length + 1 }, (_, i) => i)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    [before, last] = [last, row];
  }
  return last[b.length];
}

/** Longer words may be spelt more wrongly. */
const allowed = (word: string) => (word.length < 4 ? 0 : word.length < 7 ? 1 : 2);

/** How well a typed word matches a word: 1 for the same, less for a start or a near miss, 0 for no match. */
export function likeness(typed: string, word: string): number {
  if (typed === word) return 1;
  if (word.startsWith(typed)) return 0.9;
  const most = allowed(typed);
  if (most === 0) return 0;
  const wrong = Math.min(slips(typed, word, most), typed.length >= 4 ? slips(typed, word.slice(0, typed.length), most) : Infinity);
  return wrong <= most ? 0.8 - 0.2 * wrong : 0;
}

/** The kind or size that is meant by a word, if any. Someone may still be typing it. */
function meaning(word: string, kinds: string[]): { size?: Size; kind?: string } {
  const near = (known: string) => known === word || (word.length >= 4 && (known.startsWith(word) || slips(word, known, allowed(word)) <= allowed(word)));
  const exact = SIZES.find((size) => SIZE_WORDS[size].includes(word));
  if (exact) return { size: exact };
  const squeezed = (text: string) => plain(text).replaceAll(' ', '');
  const alias = Object.keys(ALIASES).find((name) => name === word) ?? Object.keys(ALIASES).find((name) => name.length >= 5 && near(name));
  const kind = kinds.find((name) => squeezed(name) === word) ?? kinds.find((name) => near(squeezed(name))) ?? (alias && kinds.find((name) => name === ALIASES[alias]));
  if (kind) return { kind };
  // Only the sizes' own names are guessed at, or half of all words would come near one.
  return { size: SIZES.find((size) => near(size)) };
}

export function readQuery(text: string, kinds: string[]): Wish[] {
  let words = plain(text).split(' ').filter(Boolean);
  // Kinds of several words come as one, however they are divided.
  const joined = [...kinds.map(plain), 'hip hop', 'drum and bass', 'drum n bass', 'd and b'].filter((name) => name.includes(' '));
  for (const name of joined) {
    const parts = name.split(' ');
    for (let i = 0; i + parts.length <= words.length; i++) {
      if (parts.every((part, j) => words[i + j] === part || (part.length > 3 && slips(part, words[i + j], 1) <= 1))) words.splice(i, parts.length, parts.join(''));
    }
  }
  const wishes: Wish[] = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const next = words[i + 1];
    if ((word === 'more' || word === 'less') && next) {
      const { size } = meaning(next, []);
      if (size === 'mellow' || size === 'hype') {
        wishes.push({ than: (size === 'mellow') === (word === 'more') ? 'calmer' : 'bigger', word: `${word} ${next}` });
        i++;
        continue;
      }
    }
    if (['less', 'no', 'not', 'without'].includes(word) && next) {
      const not = meaning(next, kinds);
      if (not.size || not.kind) {
        wishes.push({ not, word: `${word} ${next}` });
        i++;
        continue;
      }
    }
    if (CALMER.includes(word) || BIGGER.includes(word)) wishes.push({ than: CALMER.includes(word) ? 'calmer' : 'bigger', word });
    else wishes.push({ word, ...meaning(word, kinds) });
  }
  const real = wishes.filter((wish) => 'than' in wish || 'not' in wish || !FILLER.has(wish.word));
  return real.length > 0 ? real : wishes;
}

/** Those that answer to everything asked for, the best first. `from` is what "more mellow" is compared with. */
export function search<T extends Found>(text: string, all: T[], kinds: string[], from?: Traits): T[] {
  const wishes = readQuery(text, kinds);
  if (wishes.length === 0) return all;
  return all
    .map((song) => {
      const words = plain(`${song.title} ${song.artist ?? ''}`).split(' ');
      let score = 0;
      for (const wish of wishes) {
        let best = 0;
        if ('than' in wish) {
          // With nothing to compare with, "more mellow" is just mellow.
          const fits = from ? compare(from, song) === wish.than : song.size === (wish.than === 'calmer' ? 'mellow' : 'hype');
          best = fits ? 1 : 0;
        } else if ('not' in wish) {
          best = (wish.not.size && song.size === wish.not.size) || (wish.not.kind && song.kind === wish.not.kind) ? 0 : 1;
        } else {
          best = Math.max(...words.map((word) => likeness(wish.word, word)));
          if ((wish.size && song.size === wish.size) || (wish.kind && song.kind === wish.kind)) best = Math.max(best, 0.95);
        }
        if (best === 0) return { song, score: 0 };
        score += best;
      }
      return { song, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ song }) => song);
}

/** What was understood besides names, for telling the host. */
export function understood(text: string, kinds: string[], sizeNames: Record<Size, string>, from?: string): string {
  return readQuery(text, kinds)
    .flatMap((wish) => {
      if ('than' in wish) return [from ? `${wish.than} than “${from}”` : sizeNames[wish.than === 'calmer' ? 'mellow' : 'hype']];
      if ('not' in wish) return [`not ${wish.not.size ? sizeNames[wish.not.size] : wish.not.kind}`];
      return wish.size ? [sizeNames[wish.size]] : wish.kind ? [wish.kind] : [];
    })
    .join(' · ');
}
