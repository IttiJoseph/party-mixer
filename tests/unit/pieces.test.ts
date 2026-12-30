import { describe, expect, it } from 'vitest';
import { changeMark, cut, draftOf, isCut, markAll, marksIn, moveStart, songsOf, uncut, type Draft } from '../../src/night/pieces';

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

  it('stays one song, with its tags, when the start is moved', () => {
    const tagged = changeMark(part, 0, { kind: 'Dance' });
    expect(songsOf(moveStart(tagged, 500), 'set', 'x')).toEqual([{ title: 'x', file: 'set', start: 500, end: 1380, kind: 'Dance' }]);
    const list = moveStart(cut(changeMark(part, 0, { title: 'One' }), { at: 800, title: 'Two' }), 500);
    expect(songs(list)).toEqual([['One', 500, 800], ['Two', 800, 1380]]);
    // A list for the whole set has other songs before it.
    const marks = [{ at: 0, title: 'A' }, { at: 600, title: 'B' }, { at: 900, title: 'C' }];
    expect(songs(moveStart({ ...part, marks }, 300))).toEqual([['A', 300, 600], ['B', 600, 900], ['C', 900, 1380]]);
    expect(songs(moveStart(moveStart({ ...part, marks }, 950), 700))).toEqual([['B', 700, 900], ['C', 900, 1380]]);
  });

  it('makes no song that is hardly there', () => {
    const marks = [{ at: 700, title: 'A' }, { at: 701, title: 'B' }, { at: 702.5, title: 'C' }];
    expect(songs({ ...part, marks }).map(([title]) => title)).toEqual(['The part, song 1', 'A', 'C']);
    expect(songs(uncut(markAll(part, marks), 1)).map(([title]) => title)).toEqual(['The part, song 1', 'C']);
  });
});
