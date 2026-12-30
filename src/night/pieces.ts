/** Picking a part of a set and cutting it into songs. */
import type { Entry, Song, Tags } from './night';

/** Where a song starts in a set. Marks outside the picked part are kept, in case it is made longer again. */
export interface Mark extends Tags {
  at: number;
  title?: string;
}

/** A part being picked. Times are in the file, in seconds. */
export interface Draft {
  /** The saved part it changes, if it isn't new. */
  id?: string;
  name?: string;
  start: number;
  end: number;
  marks: Mark[];
}

/** Marks closer together than this, or this near the part's ends, don't make a song of their own. */
export const SHORTEST = 2;

/** The marks that count for the part, the first of which is where it starts. */
export function marksIn({ start, end, marks }: Draft): Mark[] {
  const sorted = [...marks].sort((a, b) => a.at - b.at);
  const first = sorted.findLast(({ at }) => at < start + SHORTEST);
  const list: Mark[] = [{ ...first, at: start }];
  for (const mark of sorted) if (mark.at >= list.at(-1)!.at + SHORTEST && mark.at <= end - SHORTEST) list.push(mark);
  return list;
}

/** Moves the start of the part. Made earlier, its first song gets longer, unless there is a mark for another one before it. */
export function moveStart(draft: Draft, start: number): Draft {
  const first = draft.marks.reduce<Mark | undefined>((one, mark) => (!one || mark.at < one.at ? mark : one), undefined);
  const isOwn = first && first.at < draft.start + SHORTEST && start < first.at;
  return { ...draft, start, marks: isOwn ? draft.marks.map((mark) => (mark === first ? { ...mark, at: start } : mark)) : draft.marks };
}

/** Whether it is cut at all. */
export const isCut = (draft: Draft): boolean => marksIn(draft).length > 1;

/** The songs of a part. `name` is what the whole of it is called. */
export function songsOf(draft: Draft, file: string, name: string): Song[] {
  const marks = marksIn(draft);
  return marks.map(({ at, title, ...tags }, i) => ({
    ...tags,
    title: marks.length === 1 ? name : title?.trim() || `${name}, song ${i + 1}`,
    file,
    start: at,
    end: marks[i + 1]?.at ?? draft.end,
  }));
}

export function cut(draft: Draft, mark: Mark): Draft {
  if (mark.at < draft.start + SHORTEST || mark.at > draft.end - SHORTEST) return draft;
  if (draft.marks.some(({ at }) => Math.abs(at - mark.at) < SHORTEST)) return draft;
  return { ...draft, marks: [...draft.marks, mark] };
}

/** Changes the mark that a song starts at. The first song may not have one yet. */
export function changeMark(draft: Draft, index: number, change: Partial<Mark>): Draft {
  const mark = marksIn(draft)[index];
  // The first song goes by the last mark before it, wherever that is.
  const own = index === 0 ? [...draft.marks].sort((a, b) => a.at - b.at).findLast(({ at }) => at < draft.start + SHORTEST) : draft.marks.find(({ at }) => at === mark.at);
  const next = { ...(own ?? mark), ...change };
  for (const name of ['title', 'size', 'kind'] as const) if (next[name] === undefined) delete next[name];
  return { ...draft, marks: own ? draft.marks.map((other) => (other === own ? next : other)) : [...draft.marks, next] };
}

/** Joins a song to the one before it. */
export function uncut(draft: Draft, index: number): Draft {
  const { at } = marksIn(draft)[index];
  return index === 0 ? draft : { ...draft, marks: draft.marks.filter((mark) => mark.at !== at) };
}

/** Puts the marks of a track list in place of all others. */
export function markAll(draft: Draft, marks: Mark[]): Draft {
  const list: Mark[] = [];
  for (const mark of [...marks].sort((a, b) => a.at - b.at)) if (list.length === 0 || mark.at >= list.at(-1)!.at + SHORTEST) list.push(mark);
  return { ...draft, marks: list };
}

/** A saved part, ready to be changed. */
export function draftOf({ id, title, songs }: Entry): Draft {
  const marks = songs.length === 1 ? [{ at: songs[0].start, size: songs[0].size, kind: songs[0].kind }] : songs.map(({ start, title: name, size, kind }) => ({ at: start, title: name, size, kind }));
  const clean = marks.map((mark) => Object.fromEntries(Object.entries(mark).filter(([, value]) => value !== undefined)) as unknown as Mark);
  return { id, name: title, start: songs[0].start, end: songs.at(-1)!.end, marks: clean };
}
