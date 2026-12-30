import { describe, expect, it } from 'vitest';
import { changeMark, cut, draftOf, isCut, marksIn, songsOf, uncut, type Draft } from '../../src/night/pieces';

const part: Draft = { start: 600, end: 1380, marks: [] };
const songs = (draft: Draft) => songsOf(draft, 'set', 'The part').map(({ title, start, end }) => [title, start, end]);

describe('picking a part of a set', () => {
  it('is one song until it is cut', () => {
    expect(isCut(part)).toBe(false);
    expect(songs(part)).toEqual([['The part', 600, 1380]]);
    expect(songs(cut(part, { at: 800 }))).toEqual([['The part, song 1', 600, 800], ['The part, song 2', 800, 1380]]);
  });

  it('follows on without a gap', () => {
    const list = songsOf([700, 900, 1100].reduce((draft, at) => cut(draft, { at }), part), 'set', 'x');
    list.slice(1).forEach((song, i) => expect(song.start).toBe(list[i].end));
  });

  it('doesn’t cut where it would leave next to nothing', () => {
    expect(cut(part, { at: 601 })).toBe(part);
    expect(cut(part, { at: 1379.5 })).toBe(part);
    const once = cut(part, { at: 800 });
    expect(cut(once, { at: 801 })).toBe(once);
  });

  it('names songs from a list for the whole set, whichever part is picked', () => {
    const marks = [{ at: 0, title: 'A' }, { at: 500, title: 'B' }, { at: 700, title: 'C' }, { at: 1500, title: 'D' }];
    expect(songs({ ...part, marks })).toEqual([['B', 600, 700], ['C', 700, 1380]]);
    expect(songs({ ...part, start: 400, end: 1600, marks }).map(([title]) => title)).toEqual(['A', 'B', 'C', 'D']);
  });

  it('changes and joins songs', () => {
    let draft = cut(cut(part, { at: 800 }), { at: 1000 });
    draft = changeMark(draft, 0, { title: 'First' });
    draft = changeMark(draft, 1, { size: 'hype', kind: 'Dance' });
    expect(songsOf(draft, 'set', 'x')).toMatchObject([{ title: 'First' }, { size: 'hype', kind: 'Dance' }, {}]);
    expect(marksIn(changeMark(draft, 1, { at: 820 }))[1].at).toBe(820);
    expect(songs(uncut(draft, 1))).toEqual([['First', 600, 1000], ['The part, song 2', 1000, 1380]]);
    expect(uncut(draft, 0)).toBe(draft);
    expect(songsOf(changeMark(draft, 1, { size: undefined }), 'set', 'x')[1]).not.toHaveProperty('size');
  });

  it('opens a saved part again just as it was', () => {
    let draft = cut({ ...part, name: 'The part' }, { at: 800, title: 'Two', kind: 'DnB' });
    draft = changeMark(draft, 0, { title: 'One' });
    const entry = { id: 'p', title: 'The part', songs: songsOf(draft, 'set', 'The part') };
    expect(songsOf(draftOf(entry), 'set', 'The part')).toEqual(entry.songs);
    const whole = { id: 'q', title: 'Uncut', songs: songsOf(part, 'set', 'Uncut') };
    expect(songsOf(draftOf(whole), 'set', 'Uncut')).toEqual(whole.songs);
  });
});
