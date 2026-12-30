import { expect, test } from 'vitest';
import { edit, undo, type History } from '../../src/night/history';
import {
  EMPTY, addKind, choiceFor, choose, dropKind, followsOn, insert, load, move, played, putBack, remove, replace, tagEntries, tagRows,
  type Entry, type Night,
} from '../../src/night/night';

const song = (title: string): Entry => ({ id: title, title, songs: [{ title, file: title, start: 0, end: 200, whole: true }] });
/** A part of a set, cut into pieces "1", "2" and so on, a minute each. */
const set = (count: number, title = 'Set'): Entry => ({
  id: title,
  title,
  songs: Array.from({ length: count }, (_, i) => ({ title: `${title === 'Set' ? '' : title}${i + 1}`, file: title, start: 600 + i * 60, end: 660 + i * 60 })),
});
const add = (night: Night, ...entries: Entry[]) => insert(night, entries, { at: night.queue.length });
const keys = (night: Night, titles: string) => night.queue.filter(({ title }) => titles.split(' ').includes(title)).map(({ key }) => key);
const at = (night: Night, title: string) => night.queue.findIndex((row) => row.title === title);
/** The queue in short: blocks in brackets. */
function look({ queue }: Night): string {
  let text = '';
  queue.forEach(({ title, block }, i) => {
    if (block && queue[i - 1]?.block !== block) text += '[';
    text += title;
    if (block && queue[i + 1]?.block !== block) text += ']';
    text += ' ';
  });
  return text.trim();
}
const outs = (night: Night) => Object.values(night.blocks).flatMap(({ out }) => out.map(({ title }) => title)).join(' ');

test('songs are added between others, and a cut one is a block', () => {
  let night = add(EMPTY, song('A'), song('B'), set(3));
  night = insert(night, [song('C'), song('D')], { at: 1 });
  expect(look(night)).toBe('A C D B [1 2 3]');
});

test('pieces that were neighbours in the file follow on, and others do not', () => {
  const { queue } = add(EMPTY, set(3), song('A'));
  expect(followsOn(queue[0], queue[1])).toBe(true);
  expect(followsOn(queue[0], queue[2])).toBe(false);
  expect(followsOn(queue[2], queue[3])).toBe(false);
});

test('taking a piece out keeps the block, and it can be put back', () => {
  let night = add(EMPTY, song('A'), set(4), song('B'));
  night = remove(night, keys(night, '2 3'));
  expect(look(night)).toBe('A [1 4] B');
  expect(outs(night)).toBe('2 3');
  const [block] = Object.keys(night.blocks);
  const one = putBack(night, block, [night.blocks[block].out[1].key]);
  expect(look(one)).toBe('A [1 3 4] B');
  expect(outs(one)).toBe('2');
  expect(look(putBack(one, block, [one.blocks[block].out[0].key]))).toBe('A [1 2 3 4] B');
});

test('the first piece goes back to the front', () => {
  let night = add(EMPTY, song('A'), set(3));
  night = remove(night, keys(night, '1'));
  const [block] = Object.keys(night.blocks);
  expect(look(putBack(night, block, night.blocks[block].out.map(({ key }) => key)))).toBe('A [1 2 3]');
});

test('taking out the whole block leaves nothing behind', () => {
  let night = add(EMPTY, song('A'), set(3));
  night = remove(remove(night, keys(night, '1 2')), keys(night, '3'));
  expect(look(night)).toBe('A');
  expect(night.blocks).toEqual({});
});

test('a block moves as one, forwards and backwards', () => {
  const night = add(EMPTY, song('X'), set(2), song('Y'));
  expect(look(move(night, keys(night, '1 2'), { at: 0 }))).toBe('[1 2] X Y');
  expect(look(move(night, keys(night, '1 2'), { at: 4 }))).toBe('X Y [1 2]');
  expect(outs(move(night, keys(night, '1 2'), { at: 4 }))).toBe('');
});

test('a song dropped inside a block joins it, and is not offered back when it leaves', () => {
  let night = add(EMPTY, set(2), song('X'));
  night = move(night, keys(night, 'X'), { at: 1 });
  expect(look(night)).toBe('[1 X 2]');
  expect(look(move(night, keys(night, '1 2 X'), { at: 0 }))).toBe('[1 X 2]');
  night = remove(night, keys(night, 'X'));
  expect(look(night)).toBe('[1 2]');
  expect(outs(night)).toBe('');
});

test('at the edge of a block, a song joins only if dropped inside', () => {
  const night = add(EMPTY, set(2), song('X'));
  const [block] = Object.keys(night.blocks);
  expect(look(insert(night, [song('A')], { at: 0 }))).toBe('A [1 2] X');
  expect(look(insert(night, [song('A')], { at: 0, inside: block }))).toBe('[A 1 2] X');
  expect(look(insert(night, [song('A')], { at: 2 }))).toBe('[1 2] A X');
  expect(look(insert(night, [song('A')], { at: 2, inside: block }))).toBe('[1 2 A] X');
  // A block that isn't next to the spot has no say.
  expect(look(insert(night, [song('A')], { at: 3, inside: block }))).toBe('[1 2] X A');
});

test('a piece moved out stands alone, and can be put back from there', () => {
  let night = add(EMPTY, set(3), song('X'));
  night = move(night, keys(night, '2'), { at: 4 });
  expect(look(night)).toBe('[1 3] X 2');
  const [block] = Object.keys(night.blocks);
  expect(outs(night)).toBe('2');
  expect(look(putBack(night, block, keys(night, '2')))).toBe('[1 2 3] X');
});

test('pieces can change places within their block', () => {
  const night = add(EMPTY, set(3), song('X'));
  const [block] = Object.keys(night.blocks);
  const moved = move(night, keys(night, '3'), { at: 0, inside: block });
  expect(look(moved)).toBe('[3 1 2] X');
  expect(outs(moved)).toBe('');
  expect(look(move(night, keys(night, '3'), { at: 1 }))).toBe('[1 3 2] X');
});

test('songs from different places move together, in order', () => {
  const night = add(EMPTY, song('A'), song('B'), song('C'), song('D'));
  expect(look(move(night, keys(night, 'A D'), { at: 2 }))).toBe('B A D C');
  expect(look(move(night, keys(night, 'B'), { at: 1 }))).toBe('A B C D');
  expect(look(move(night, keys(night, 'B'), { at: 2 }))).toBe('A B C D');
});

test('a block moved into another becomes part of it', () => {
  const night = add(EMPTY, set(2), set(2, 'z'));
  const moved = move(night, keys(night, 'z1 z2'), { at: 1 });
  expect(look(moved)).toBe('[1 z1 z2 2]');
  expect(Object.keys(moved.blocks)).toHaveLength(1);
  // Its rows are strangers there, so they don't get in the way of the block's own pieces.
  const without = remove(moved, keys(moved, '1'));
  expect(outs(without)).toBe('1');
});

test('replacing a song, a piece and a whole block', () => {
  const night = add(EMPTY, song('A'), set(3), song('B'));
  expect(look(replace(night, keys(night, 'A'), [song('X')]))).toBe('X [1 2 3] B');
  expect(look(replace(night, keys(night, '2'), [song('X')]))).toBe('A [1 X 3] B');
  expect(look(replace(night, keys(night, '3'), [song('X')]))).toBe('A [1 2 X] B');
  expect(look(replace(night, keys(night, '1 2 3'), [song('X'), song('Y')]))).toBe('A X Y B');
  expect(look(replace(night, keys(night, 'B'), [set(2, 'z')]))).toBe('A [1 2 3] [z1 z2]');
});

test('a chosen change-over belongs to its pair, and comes back with it', () => {
  let night = add(EMPTY, song('A'), song('B'), song('C'));
  const pair = (n: Night, i: number) => choiceFor(n, n.queue[i], n.queue[i + 1]);
  night = choose(night, night.queue[0], night.queue[1], { style: 'echo', length: undefined });
  expect(pair(night, 0)).toEqual({ style: 'echo' });
  const apart = move(night, keys(night, 'B'), { at: 3 });
  expect([pair(apart, 0), pair(apart, 1)]).toEqual([{}, {}]);
  const together = move(apart, keys(apart, 'B'), { at: 1 });
  expect(pair(together, 0)).toEqual({ style: 'echo' });
  expect(pair(choose(together, together.queue[0], together.queue[1], {}), 0)).toEqual({});
});

test('the queue holds copies: tags there and in the catalog are separate', () => {
  const part = set(2);
  let night: Night = { ...EMPTY, parts: [part] };
  night = add(night, part, song('A'));
  const tagged = tagRows(night, keys(night, '1 A'), { size: 'hype', kind: 'Dance' });
  expect(tagged.queue.map(({ kind }) => kind)).toEqual(['Dance', undefined, 'Dance']);
  expect(tagged.parts).toBe(night.parts);
  expect(tagged.tags).toEqual({});
  const catalog = tagEntries(night, ['Set', 'A'], { kind: 'DnB' });
  expect(catalog.parts[0].songs.map(({ kind }) => kind)).toEqual(['DnB', 'DnB']);
  expect(catalog.tags).toEqual({ A: { kind: 'DnB' } });
  expect(catalog.queue).toBe(night.queue);
  expect(tagEntries(catalog, ['A'], { kind: undefined }).tags).toEqual({ A: {} });
});

test('kinds can be added and dropped', () => {
  let night = addKind(EMPTY, ' Garage ');
  expect(night.kinds.at(-1)).toBe('Garage');
  expect(addKind(night, 'garage')).toBe(night);
  night = tagRows(add(night, song('A')), keys(add(night, song('A')), 'A'), {});
  night = tagRows(night, keys(night, 'A'), { kind: 'Garage' });
  night = dropKind(night, 'Garage');
  expect(night.kinds).not.toContain('Garage');
  expect('kind' in night.queue[0]).toBe(false);
});

test('a loaded line-up keeps its blocks and choices, under new keys', () => {
  let night = add(EMPTY, song('A'), set(3), song('B'));
  night = remove(night, keys(night, '2'));
  night = choose(night, night.queue[0], night.queue[1], { style: 'cut' });
  const loaded = load(add(EMPTY, song('Z')), night);
  expect(look(loaded)).toBe('A [1 3] B');
  expect(outs(loaded)).toBe('2');
  expect(choiceFor(loaded, loaded.queue[0], loaded.queue[1])).toEqual({ style: 'cut' });
  expect(loaded.queue.some(({ key }) => night.queue.some((row) => row.key === key))).toBe(false);
  const [block] = Object.keys(loaded.blocks);
  expect(look(putBack(loaded, block, loaded.blocks[block].out.map(({ key }) => key)))).toBe('A [1 2 3] B');
});

test('everything can be undone, but played songs stay played', () => {
  let history: History = { night: EMPTY, past: [] };
  const act = (change: (night: Night) => Night) => (history = edit(history, 'change', change(history.night)));
  act((night) => add(night, song('A'), set(3), song('B')));
  act((night) => remove(night, keys(night, 'B 2')));
  act((night) => night);
  expect(history.past).toHaveLength(2);
  const gone = new Set(keys(history.night, 'A 1'));
  history = { ...history, night: played(history.night, gone) };
  expect(look(history.night)).toBe('[3]');
  history = undo(history, gone);
  expect(look(history.night)).toBe('[2 3] B');
  history = undo(history, gone);
  expect(look(history.night)).toBe('');
  expect(undo(history, gone)).toBe(history);
});

test('a piece that was played before it is put back counts as a new song', () => {
  let night = add(EMPTY, set(3));
  night = remove(night, keys(night, '2'));
  const [block] = Object.keys(night.blocks);
  const [out] = night.blocks[block].out;
  const back = putBack(night, block, [out.key], new Set([out.key]));
  expect(look(back)).toBe('[1 2 3]');
  expect(back.queue[1].key).not.toBe(out.key);
});

/** Hundreds of random edits, checking what must always hold. */
test('a block is never split, and no row is ever doubled', () => {
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  let night = add(EMPTY, set(4), song('A'), set(3, 'z'), song('B'));
  for (let step = 0; step < 3000; step++) {
    const some = night.queue.filter(() => random(4) === 0).map(({ key }) => key);
    const inside = random(2) ? night.queue[random(night.queue.length || 1)]?.block : undefined;
    const spot = { at: random(night.queue.length + 1), inside };
    const [block] = Object.keys(night.blocks).slice(random(2));
    night = [
      () => insert(night, [random(2) ? song('N') : set(3, 'q')], spot),
      () => move(night, some, spot),
      () => move(night, some, spot),
      () => (night.queue.length > 8 ? remove(night, some) : night),
      () => replace(night, some.slice(0, 1), [song('R')]),
      () => (block ? putBack(night, block, night.blocks[block].out.map(({ key }) => key)) : night),
    ][random(6)]();
    const { queue, blocks } = night;
    expect(new Set(queue.map(({ key }) => key)).size).toBe(queue.length);
    const starts = queue.filter((row, i) => row.block !== undefined && queue[i - 1]?.block !== row.block).map(({ block }) => block);
    expect(new Set(starts).size).toBe(starts.length);
    expect(Object.keys(blocks).sort()).toEqual([...new Set(starts)].sort() as string[]);
  }
});

test('a piece that comes back to its block by hand is no longer taken out', () => {
  let night = add(EMPTY, song('A'), set(3));
  const block = night.queue[1].block!;
  const [two] = keys(night, '2');
  night = move(night, [two], { at: 0 });
  expect(night.blocks[block].out).toHaveLength(1);
  night = move(night, [two], { at: at(night, '3'), inside: block });
  expect(night.blocks[block].out).toHaveLength(0);
  expect(look(night)).toBe(look(add(EMPTY, song('A'), set(3))));
});

test('dropping a song where it is isn’t an edit', () => {
  const night = add(EMPTY, song('A'), set(3), song('B'));
  const { block } = night.queue[1];
  for (const [titles, spot] of [['A', 0], ['A', 1], ['B', 4], ['B', 5], ['1 2 3', 1], ['1 2 3', 3]] as const) expect(move(night, keys(night, titles), { at: spot })).toBe(night);
  expect(move(night, keys(night, '2'), { at: 2, inside: block })).toBe(night);
});
