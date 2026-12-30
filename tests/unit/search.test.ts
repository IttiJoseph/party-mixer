import { describe, expect, it } from 'vitest';
import { KINDS } from '../../src/night/night';
import { likeness, search, slips } from '../../src/night/search';
import { compare, fitsBetween, goesAfter, type Traits } from '../../src/night/suggest';

const ALL = [
  { title: 'Moonlit Kalandar (Late Remix)', artist: 'Asha Test', size: 'groove', energy: 0, kind: 'Bollywood' },
  { title: 'Quiet River', size: 'mellow', energy: -0.6, kind: 'Bollywood' },
  { title: 'Chill Pill', size: 'hype', energy: 0.7, kind: 'Hip hop' },
  { title: 'Night Bus', size: 'hype', energy: 0.9, kind: 'DnB' },
  { title: 'Paper Boats', size: 'mellow', energy: -0.4 },
  { title: 'Hip Swing', size: 'groove', energy: 0.2, kind: 'Dance' },
] as const;
const find = (text: string, from?: Traits) => search(text, [...ALL], KINDS, from).map(({ title }) => title.split(' ')[0]);

describe('search', () => {
  it.each([
    ['moonlit', ['Moonlit']],
    ['moonlight kalander', ['Moonlit']],
    ['qalandar', ['Moonlit']],
    ['asha', ['Moonlit']],
    ['nigth bus', ['Night']],
    ['pap', ['Paper']],
    ['mellow', ['Quiet', 'Paper']],
    ['chill', ['Chill', 'Quiet', 'Paper']],
    ['calm', ['Quiet', 'Paper']],
    ['bolywood', ['Moonlit', 'Quiet']],
    ['Bollywod mellow', ['Quiet']],
    ['some chill bollywood songs', ['Quiet']],
    ['hip hop', ['Chill']],
    ['hiphop', ['Chill']],
    ['hip-hop', ['Chill']],
    ['rap', ['Chill']],
    ['drum and bass', ['Night']],
    ['drum & bass', ['Night']],
    ['d&b', ['Night']],
    ['dnb', ['Night']],
    ['more hip hop', ['Chill']],
    ['something more groovy', ['Moonlit', 'Hip']],
    ['mellow no bollywood', ['Paper']],
    ['less bollywood mellow', ['Paper']],
    ['गाना', []],
    ['zzzz', []],
  ])('%s', (text, titles) => expect(find(text)).toEqual(titles));

  it('compares with a song when asked for more or less', () => {
    const now = { size: 'groove', energy: 0.1 } as const;
    expect(find('more mellow', now).sort()).toEqual(['Paper', 'Quiet']);
    expect(find('calmer', now).sort()).toEqual(['Paper', 'Quiet']);
    expect(find('less hype', { size: 'hype', energy: 0.9 }).sort()).toEqual(['Hip', 'Moonlit', 'Paper', 'Quiet']);
    expect(find('more hype', now).sort()).toEqual(['Chill', 'Night']);
    // Within one size, clearly calmer still counts.
    expect(find('more mellow', { size: 'mellow', energy: -0.3 })).toEqual(['Quiet']);
    expect(find('more mellow').sort()).toEqual(['Paper', 'Quiet']);
  });

  it('gives everything for nothing', () => expect(find('  ')).toHaveLength(6));

  it('knows a slip from another word', () => {
    expect(slips('bolywood', 'bollywood', 2)).toBe(1);
    expect(slips('nigth', 'night', 2)).toBe(1);
    expect(likeness('bus', 'bug')).toBe(0);
    expect(likeness('river', 'fever')).toBe(0);
  });
});

describe('what goes well after a song', () => {
  const now: Traits = { size: 'groove', energy: 0.1, kind: 'DnB', speedOut: 174 };

  it('likes the same energy, kind and speed, and says so', () => {
    const { why, score } = goesAfter(now, { size: 'groove', energy: 0.2, kind: 'DnB', speedIn: 172 });
    expect(why).toEqual(['same energy', 'same kind', 'speed fits']);
    expect(score).toBeGreaterThan(goesAfter(now, { size: 'groove', energy: 0.2, kind: 'Dance', speedIn: 172 }).score);
    expect(score).toBeGreaterThan(goesAfter(now, { size: 'groove', energy: 0.2, kind: 'DnB', speedIn: 125 }).score);
  });

  it('takes half the speed as a fit', () => expect(goesAfter(now, { speedIn: 87 }).why).toEqual(['speed fits']));

  it('puts jumps from hype to mellow last, and claims nothing it doesn’t know', () => {
    const hype: Traits = { size: 'hype', energy: 0.8 };
    expect(goesAfter(hype, { size: 'mellow', energy: -0.6 }).score).toBeLessThan(goesAfter(hype, {}).score);
    expect(goesAfter(hype, {}).why).toEqual([]);
    expect(compare(hype, {})).toBeUndefined();
  });

  it('looks both ways when swapping', () => {
    const { why } = fitsBetween(now, { speedIn: 170, size: 'groove', energy: 0 }, { speedIn: 174, speedOut: 174, size: 'groove', energy: 0 });
    expect(why).toEqual(['speed fits', 'leads well into the next one']);
  });
});
