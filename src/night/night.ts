/**
 * What the host has planned: the songs up next, how they hand over, the saved
 * parts and the tags. Nothing here ever changes in place. Each edit gives a new
 * `Night`, so undoing is going back to an older one.
 */
import type { Style } from '../audio/play';

export type Size = 'mellow' | 'groove' | 'hype';
export const SIZES: Size[] = ['mellow', 'groove', 'hype'];

/** At most one of each. The size is left out while it is only the app's guess. */
export interface Tags {
  size?: Size;
  kind?: string;
}

/** A song: any stretch of a file. A whole track and 13 minutes of a set are the same kind of thing. */
export interface Song extends Tags {
  title: string;
  file: string;
  /** In seconds. */
  start: number;
  end: number;
  /** It is a whole file, so nobody has picked where it starts and ends. */
  whole?: boolean;
}

/** What the catalog offers: a song, or a part of a set cut into several that follow on from each other. */
export interface Entry {
  id: string;
  title: string;
  songs: Song[];
}

/** A song in the queue: a copy, so that changing it changes nothing else. */
export interface Row extends Song {
  key: string;
  /** The block it is stuck to, if any. */
  block?: string;
  /** Its place among the pieces the block was made of. Left out for a song dropped in later. */
  place?: number;
}

/** A song that was cut into pieces. Its rows are next to each other in the queue. */
export interface Block {
  title: string;
  /** Pieces that were taken out, and can be put back. */
  out: Row[];
}

export type Length = 'short' | 'medium' | 'long';

/** What the host chose for a change-over. Whatever is left out is up to the app. Times are in the files, in seconds. */
export interface Choice {
  style?: Style;
  length?: Length;
  leave?: number;
  start?: number;
  /** How much later each song's sound was slid against its beat lines, in seconds. */
  shift?: [first: number, second: number];
}

export interface Night {
  queue: Row[];
  blocks: Record<string, Block>;
  /** Chosen change-overs, by pair of songs. They are kept when the two are moved apart. */
  choices: Record<string, Choice>;
  /** Parts of sets saved to the catalog. */
  parts: Entry[];
  /** Tags the host gave to catalog entries, by entry. */
  tags: Record<string, Tags>;
  kinds: string[];
}

export const KINDS = ['Hip hop', 'Bollywood', 'Dance', 'DnB', 'Experimental'];
export const EMPTY: Night = { queue: [], blocks: {}, choices: {}, parts: [], tags: {}, kinds: KINDS };

export const newKey = (): string => crypto.randomUUID();
export const lengthOf = ({ start, end }: Song): number => end - start;

/** Whether `b` goes on exactly where `a` ends in the same file. Then nothing needs mixing. */
export function followsOn(a: Song, b: Song): boolean {
  return a.file === b.file && Math.abs(a.end - b.start) < 0.01;
}

const nameOf = ({ file, start, end }: Song) => `${file}@${start.toFixed(2)}-${end.toFixed(2)}`;
export const pairOf = (a: Song, b: Song): string => `${nameOf(a)}|${nameOf(b)}`;
export const choiceFor = (night: Night, a: Song, b: Song): Choice => night.choices[pairOf(a, b)] ?? {};

/** Remembers a choice for two songs. An empty one goes back to Auto. */
export function choose(night: Night, a: Song, b: Song, choice: Choice): Night {
  const { [pairOf(a, b)]: _, ...choices } = night.choices;
  const made = Object.fromEntries(Object.entries(choice).filter(([, value]) => value !== undefined));
  if (Object.keys(made).length > 0) choices[pairOf(a, b)] = made;
  return { ...night, choices };
}

/** Copies of catalog entries, ready to go in the queue. One cut into several becomes a block. */
function copies(entries: Entry[]): { rows: Row[]; blocks: Record<string, Block> } {
  const blocks: Record<string, Block> = {};
  const rows = entries.flatMap(({ title, songs }): Row[] => {
    if (songs.length === 1) return [{ ...songs[0], key: newKey() }];
    const block = newKey();
    blocks[block] = { title, out: [] };
    return songs.map((song, place) => ({ ...song, key: newKey(), block, place }));
  });
  return { rows, blocks };
}

/**
 * Where rows go: before the row now at `at`. `inside` names the block they are
 * dropped into, for the places right at its edges. Between two rows of one block it is clear without.
 */
export interface Spot {
  at: number;
  inside?: string;
}

/** Puts rows into a queue they are not in. Between two rows of a block, they join it. */
function place(queue: Row[], rows: Row[], { at, inside }: Spot): Row[] {
  const [before, after] = [queue[at - 1]?.block, queue[at]?.block];
  const block = before !== undefined && before === after ? before : inside !== undefined && (inside === before || inside === after) ? inside : undefined;
  const joined = block === undefined ? rows : rows.map((row) => join(row, block));
  return [...queue.slice(0, at), ...joined, ...queue.slice(at)];
}

/** A row as part of a block. Only a piece of that same block keeps its place. */
function join(row: Row, block: string): Row {
  if (row.block === block) return row;
  const { place: _, ...rest } = row;
  return { ...rest, block };
}

function loosen(row: Row): Row {
  const { block: _, place: __, ...rest } = row;
  return rest;
}

/** Drops blocks that have no rows left, and pieces listed as taken out that are back. */
function tidy(night: Night): Night {
  const blocks: Record<string, Block> = {};
  for (const [id, block] of Object.entries(night.blocks)) {
    const rows = night.queue.filter((row) => row.block === id);
    if (rows.length > 0) blocks[id] = { ...block, out: block.out.filter(({ place }) => !rows.some((row) => row.place === place)) };
  }
  return { ...night, blocks };
}

/** Lists pieces as taken out of their blocks. */
function takeOut(night: Night, rows: Row[]): Night {
  const blocks = { ...night.blocks };
  for (const row of rows) {
    if (row.block === undefined || row.place === undefined || !blocks[row.block]) continue;
    const { title, out } = blocks[row.block];
    blocks[row.block] = { title, out: [...out, row].sort((a, b) => a.place! - b.place!) };
  }
  return { ...night, blocks };
}

export function insert(night: Night, entries: Entry[], spot: Spot): Night {
  const { rows, blocks } = copies(entries);
  return tidy({ ...night, queue: place(night.queue, rows, spot), blocks: { ...night.blocks, ...blocks } });
}

export function remove(night: Night, keys: string[]): Night {
  const gone = night.queue.filter(({ key }) => keys.includes(key));
  return tidy(takeOut({ ...night, queue: night.queue.filter((row) => !gone.includes(row)) }, gone));
}

/** Puts entries where some rows are. They all go in at the first one's place. */
export function replace(night: Night, keys: string[], entries: Entry[]): Night {
  const at = night.queue.findIndex(({ key }) => keys.includes(key));
  if (at < 0) return night;
  const { block } = night.queue[at];
  const { rows, blocks } = copies(entries);
  const without = night.queue.filter(({ key }) => !keys.includes(key));
  // The block goes on if some of it is still there on either side.
  const queue = place(without, rows, { at, inside: block });
  const gone = night.queue.filter(({ key }) => keys.includes(key));
  return tidy(takeOut({ ...night, queue, blocks: { ...night.blocks, ...blocks } }, gone));
}

/** Moves rows together to a spot. Whole blocks stay whole, and a piece moved out on its own leaves its block. */
export function move(night: Night, keys: string[], { at, inside }: Spot): Night {
  const moving = night.queue.filter(({ key }) => keys.includes(key));
  const rest = night.queue.filter((row) => !moving.includes(row));
  const spot = { at: at - night.queue.slice(0, at).filter((row) => moving.includes(row)).length, inside };
  const parted = moving.filter(({ block }) => block !== undefined && rest.some((row) => row.block === block));
  const queue = place(rest, moving, spot);
  const placed = queue.map((row) => (parted.includes(row) && !joinsOwn(rest, row, spot) ? loosen(row) : row));
  const left = parted.filter((row) => placed.some(({ key, block }) => key === row.key && block !== row.block));
  const next = tidy(takeOut({ ...night, queue: placed.map((row) => reunite(night, row)) }, left));
  const isSame = next.queue.every((row, i) => row.key === night.queue[i].key && row.block === night.queue[i].block);
  return isSame ? night : next;
}

/** A piece that comes back to the block it was taken out of is a piece of it again. */
function reunite(night: Night, row: Row): Row {
  if (row.block === undefined || row.place !== undefined) return row;
  const was = night.blocks[row.block]?.out.find(({ key }) => key === row.key);
  return was ? { ...row, place: was.place } : row;
}

/** Whether a piece that was moved came down inside the block it is from. */
function joinsOwn(rest: Row[], { block }: Row, { at, inside }: Spot): boolean {
  const [before, after] = [rest[at - 1]?.block, rest[at]?.block];
  return block !== undefined && ((before === block && after === block) || (inside === block && (before === block || after === block)));
}

/** Puts pieces back where they were in their block. Wherever else they are in the queue, they leave. */
export function putBack(night: Night, block: string, keys: string[], gone: ReadonlySet<string> = new Set()): Night {
  let queue = night.queue;
  for (const row of night.blocks[block]?.out.filter(({ key }) => keys.includes(key)) ?? []) {
    queue = queue.filter(({ key }) => key !== row.key);
    const earlier = queue.findLastIndex((other) => other.block === block && other.place !== undefined && other.place < row.place!);
    const at = earlier >= 0 ? earlier + 1 : queue.findIndex((other) => other.block === block);
    if (at < 0) continue;
    // A piece that has been played is a new song in the queue when it comes back.
    const back = gone.has(row.key) ? { ...row, key: newKey() } : row;
    queue = [...queue.slice(0, at), back, ...queue.slice(at)];
  }
  return tidy({ ...night, queue });
}

/** Takes rows off the queue because they are being played, which is not an edit. */
export function played(night: Night, gone: ReadonlySet<string>): Night {
  if (!night.queue.some(({ key }) => gone.has(key))) return night;
  return tidy({ ...night, queue: night.queue.filter(({ key }) => !gone.has(key)) });
}

function retag<T extends Tags>(thing: T, tags: Tags): T {
  const made = { ...thing, ...tags };
  for (const name of ['size', 'kind'] as const) if (made[name] === undefined) delete made[name];
  return made;
}

/** Tags songs in the queue. Only the queue's copies change. A tag given as undefined is taken off. */
export function tagRows(night: Night, keys: string[], tags: Tags): Night {
  return { ...night, queue: night.queue.map((row) => (keys.includes(row.key) ? retag(row, tags) : row)) };
}

/** Tags catalog entries: every song in a saved part, or a whole file. */
export function tagEntries(night: Night, ids: string[], tags: Tags): Night {
  const all = { ...night.tags };
  for (const id of ids) if (!night.parts.some((part) => part.id === id)) all[id] = retag({ ...all[id] }, tags);
  const parts = night.parts.map((part) =>
    ids.includes(part.id) ? { ...part, songs: part.songs.map((song) => retag(song, tags)) } : part,
  );
  return { ...night, tags: all, parts };
}

export function savePart(night: Night, part: Entry): Night {
  const known = night.parts.some(({ id }) => id === part.id);
  return { ...night, parts: known ? night.parts.map((old) => (old.id === part.id ? part : old)) : [...night.parts, part] };
}

export function deleteParts(night: Night, ids: string[]): Night {
  return { ...night, parts: night.parts.filter(({ id }) => !ids.includes(id)) };
}

/** Adds a kind to the list to choose from, unless it is there already. */
export function addKind(night: Night, name: string): Night {
  const kind = name.trim();
  if (!kind || night.kinds.some((known) => known.toLowerCase() === kind.toLowerCase())) return night;
  return { ...night, kinds: [...night.kinds, kind] };
}

/** Takes a kind off the list, and off everything that had it. */
export function dropKind(night: Night, kind: string): Night {
  const clean = <T extends Tags>(thing: T): T => (thing.kind === kind ? retag(thing, { kind: undefined }) : thing);
  return {
    ...night,
    kinds: night.kinds.filter((name) => name !== kind),
    queue: night.queue.map(clean),
    parts: night.parts.map((part) => ({ ...part, songs: part.songs.map(clean) })),
    tags: Object.fromEntries(Object.entries(night.tags).map(([id, tags]) => [id, clean(tags)])),
  };
}

/** Puts another queue in place of this one, with its blocks. Used for saved line-ups. */
export function load(night: Night, { queue, blocks, choices }: Pick<Night, 'queue' | 'blocks' | 'choices'>): Night {
  // New keys, because the same line-up may have been played already tonight.
  const names = new Map<string, string>();
  const renew = (name: string) => names.get(name) ?? (names.set(name, newKey()), names.get(name)!);
  const copy = (row: Row): Row => ({ ...row, key: renew(row.key), ...(row.block !== undefined && { block: renew(row.block) }) });
  return tidy({
    ...night,
    queue: queue.map(copy),
    blocks: Object.fromEntries(Object.entries(blocks).map(([id, { title, out }]) => [renew(id), { title, out: out.map(copy) }])),
    choices: { ...night.choices, ...choices },
  });
}
