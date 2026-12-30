/** Reads track lists: lines with a time and a title, the way people write them, and a few file formats. */
import { likeness, plain } from './search';

export interface Track {
  at: number;
  title: string;
}

const TIME = /(?<![\d:.])(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)(?:[.,]\d+)?(?![\d:])/;

function secondsIn(text: string): number | undefined {
  const found = TIME.exec(text);
  return found ? Number(found[1] ?? 0) * 3600 + Number(found[2]) * 60 + Number(found[3]) : undefined;
}

/** What is left of a line without its number, brackets and dividing marks. */
function titleIn(text: string): string {
  return text
    .replace(/[[(<]\s*[\])>]/g, ' ')
    .replace(/^\s*(?:#?\d{1,3}\s*[.)\]:]\s+|#\d{1,3}\s+)/, ' ')
    .replace(/^[\s\-–—|•*,;:>.]+|[\s\-–—|,;:<]+$/g, '')
    .replace(/^(?:\d{1,3}[.)]\s+)/, '')
    .replace(/^"(.*)"$/, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Each track comes after the one before. What doesn't fit in the longest such row is something else, such as a length or a slip. */
function inOrder(tracks: Track[]): Track[] {
  // How many can follow each one, itself included.
  const row = tracks.map(() => 1);
  for (let i = tracks.length - 1; i >= 0; i--) {
    for (let j = i + 1; j < tracks.length; j++) if (tracks[j].at > tracks[i].at) row[i] = Math.max(row[i], row[j] + 1);
  }
  const list: Track[] = [];
  let left = tracks.reduce((most, _, i) => Math.max(most, row[i]), 0);
  tracks.forEach((track, i) => {
    if (row[i] !== left || (list.length > 0 && track.at <= list.at(-1)!.at)) return;
    list.push(track);
    left--;
  });
  return list;
}

/** Cue sheets give each track's title and start on lines of their own. The start counts 75 frames a second. */
function fromCue(text: string): Track[] {
  return text
    .split(/^\s*TRACK\s+\d+/im)
    .slice(1)
    .flatMap((part) => {
      const value = (name: string) => new RegExp(`^\\s*${name}\\s+"?(.*?)"?\\s*$`, 'im').exec(part)?.[1];
      const start = /INDEX\s+01\s+(\d+):(\d\d):(\d\d)/i.exec(part);
      if (!start) return [];
      const title = [value('PERFORMER'), value('TITLE')].filter(Boolean).join(' - ');
      return [{ at: Number(start[1]) * 60 + Number(start[2]) + Number(start[3]) / 75, title }];
    });
}

/** Lists saved by programs: the first list of things that have a time. */
function fromJson(data: unknown): Track[] {
  if (Array.isArray(data)) {
    const tracks = data.flatMap((item): Track[] => {
      if (typeof item === 'string') return fromLines(item);
      if (typeof item !== 'object' || item === null) return [];
      const fields = Object.entries(item as Record<string, unknown>);
      const pick = (names: RegExp) => fields.find(([name, value]) => names.test(name) && value !== null && value !== '')?.[1];
      const time = pick(/^(at|start|start_?(time|seconds)?|time|timestamp|cue|offset|seconds)$/i);
      const at = typeof time === 'number' ? time : typeof time === 'string' ? (secondsIn(time) ?? (/^\d+(\.\d+)?$/.test(time) ? Number(time) : undefined)) : undefined;
      if (at === undefined) return [];
      const [artist, title] = [pick(/^artists?$/i), pick(/^(title|track|name|song)$/i)];
      return [{ at, title: [artist, title].flat().filter((text) => typeof text === 'string').join(' - ') }];
    });
    if (tracks.length > 0) return tracks;
  }
  if (typeof data !== 'object' || data === null) return [];
  for (const inside of Object.values(data)) {
    const tracks = fromJson(inside);
    if (tracks.length > 0) return tracks;
  }
  return [];
}

function fromLines(text: string): Track[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const at = secondsIn(line);
    if (at === undefined) return [];
    // A second time says where the song ends.
    const rest = line.replace(TIME, ' ').replace(/^ *[\-–—>]* *(?:to +)?/, '').replace(new RegExp(`^${TIME.source}`), ' ');
    // In a table, each column is something of its own.
    const divider = line.includes('\t') ? '\t' : new RegExp(`^\\s*"?${TIME.source}"?\\s*,`).test(line) ? ',' : undefined;
    return [{ at, title: divider ? rest.split(divider).map(titleIn).filter(Boolean).join(' - ') : titleIn(rest) }];
  });
}

const cells = (row: string) =>
  row
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) =>
      cell
        .replace(/\\\|/g, '|')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\*\*|__|`/g, '')
        .trim(),
    );

/** A list of songs, and the headings it stands under. */
interface TrackList {
  about: string;
  tracks: Track[];
}

/** Notes about several sets, each with a table that has a column for the time and one for the song. */
function fromTables(text: string): TrackList[] {
  const lists: TrackList[] = [];
  const headings: string[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const heading = /^(#{1,6})\s+(.*)/.exec(lines[i]);
    if (heading) headings.splice(heading[1].length - 1, Infinity, ...Array<string>(Math.max(0, heading[1].length - 1 - headings.length)).fill(''), heading[2]);
    if (!lines[i].includes('|') || !/^\s*\|?[\s:|-]*-[\s:|-]*$/.test(lines[i + 1] ?? '') || !lines[i + 1].includes('|')) continue;
    const names = cells(lines[i]);
    const time = names.findIndex((name) => /^(time|starts?|start time|at|from|timestamp)$/i.test(name));
    const title = names.findIndex((name) => /^(song|title|track|name)/i.test(name));
    const artist = names.findIndex((name) => /^artists?$/i.test(name));
    if (time < 0 || title < 0) continue;
    const tracks: Track[] = [];
    for (i += 2; i < lines.length && lines[i].includes('|'); i++) {
      const row = cells(lines[i]);
      const at = secondsIn(row[time] ?? '');
      if (at !== undefined) tracks.push({ at, title: [row[artist], row[title]].filter(Boolean).join(' - ') });
    }
    i--;
    // The top heading is about the whole file.
    if (tracks.length > 0) lists.push({ about: headings.slice(1).join(' ') || headings.join(' '), tracks: inOrder(tracks) });
  }
  return lists;
}

/** Words that say nothing about which set it is. */
const COMMON = new Set(['set', 'sets', 'mix', 'mixes', 'dj', 'the', 'a', 'and', 'at', 'in', 'of', 'live', 'full', 'timeline', 'track', 'tracklist', 'list', 'x']);
const wordsOf = (text: string) => [...new Set(plain(text).split(' '))].filter((word) => word && !COMMON.has(word));

/** The list that is about a certain set, going by the words that it doesn't share with the other lists. */
function listAbout(lists: TrackList[], set: string): TrackList | undefined {
  const all = lists.map(({ about }) => wordsOf(about));
  const scores = lists.map(() => 0);
  for (const word of wordsOf(set)) {
    const fits = all.map((words) => Math.max(0, ...words.map((other) => likeness(word, other))));
    const best = Math.max(...fits);
    const shared = fits.filter((fit) => fit === best).length;
    if (best > 0) fits.forEach((fit, i) => fit === best && (scores[i] += fit / shared));
  }
  const best = Math.max(...scores);
  return best >= 0.6 && scores.filter((score) => score === best).length === 1 ? lists[scores.indexOf(best)] : undefined;
}

/** The songs of a set from notes that say which set they are about. Undefined if this set isn't among them. */
export const tracksAbout = (text: string, set: string): Track[] | undefined => listAbout(fromTables(text), set)?.tracks;

/** The tracks in a text, in order. Empty if it has no times. If it is about several sets, `set` says which one is meant. */
export function readTracks(text: string, set = ''): Track[] {
  const lists = fromTables(text);
  // With several, taking the wrong one would be worse than none.
  if (lists.length > 0) return (lists.length === 1 ? lists[0] : listAbout(lists, set))?.tracks ?? [];
  if (/^\s*INDEX\s+01\s/im.test(text)) return inOrder(fromCue(text));
  if (/^\s*[[{]\s*["{[\]}]/.test(text)) {
    try {
      return inOrder(fromJson(JSON.parse(text)));
    } catch {
      // It only looked like JSON.
    }
  }
  return inOrder(fromLines(text));
}
