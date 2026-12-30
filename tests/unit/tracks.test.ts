import { describe, expect, it } from 'vitest';
import { readTracks, tracksAbout } from '../../src/night/tracks';

const read = (text: string) => readTracks(text).map(({ at, title }) => [at, title]);

describe('reading track lists', () => {
  it.each([
    ['0:00 One - First\n3:20 Two – Second', [[0, 'One - First'], [200, 'Two – Second']]],
    ['[00:00] One\n[1:02:03] Two', [[0, 'One'], [3723, 'Two']]],
    ['1. 0:00 One\n2. 4:05 Two\n10) 9:10 Ten', [[0, 'One'], [245, 'Two'], [550, 'Ten']]],
    ['One 0:00\nTwo (4:05)', [[0, 'One'], [245, 'Two']]],
    ['01. One - 0:00\n02. 50 Things - 4:05', [[0, 'One'], [245, '50 Things']]],
    ['0:00 - 3:20 One\n3:20 - 5:00 Two', [[0, 'One'], [200, 'Two']]],
    ['Tracklist\n\n00:00:00 | ID\n00:62:10 | Two', [[0, 'ID'], [3730, 'Two']]],
    ['63:10 Late one', [[3790, 'Late one']]],
    ['time,artist,title\n0:00,Someone,One\n4:05,Other,Two', [[0, 'Someone - One'], [245, 'Other - Two']]],
    ['0:00\tSomeone\tOne', [[0, 'Someone - One']]],
    ['3:20 99 Problems of a tester', [[200, '99 Problems of a tester']]],
    ['5:00', [[300, '']]],
    ['no times at all\n12 songs', []],
  ])('%j', (text, tracks) => expect(read(text)).toEqual(tracks));

  it('leaves out times that go back, such as lengths', () => {
    expect(read('0:00 One\n4:00 Two\n1:30 a note\n8:00 Three').map(([at]) => at)).toEqual([0, 240, 480]);
  });

  it('isn’t thrown by one time that is far too late', () => {
    expect(read('Night set (1:58:20)\n0:00 A\n3:20 B\n7:10 C').map(([, title]) => title)).toEqual(['A', 'B', 'C']);
    expect(read('0:00 A\n3:20 B\n70:10 C\n9:30 D\n12:00 E').map(([, title]) => title)).toEqual(['A', 'B', 'D', 'E']);
  });

  it('reads cue sheets', () => {
    const cue = 'TITLE "The set"\nFILE "set.mp3" MP3\n  TRACK 01 AUDIO\n    TITLE "One"\n    PERFORMER "Someone"\n    INDEX 01 00:00:00\n  TRACK 02 AUDIO\n    TITLE "Two"\n    INDEX 00 04:00:00\n    INDEX 01 04:05:00\n';
    expect(read(cue)).toEqual([[0, 'Someone - One'], [245, 'Two']]);
  });

  it('reads lists saved as JSON', () => {
    expect(read(JSON.stringify({ set: 'x', tracks: [{ start: 0, title: 'One' }, { start: '4:05', artist: 'Other', title: 'Two' }] }))).toEqual([[0, 'One'], [245, 'Other - Two']]);
    expect(read(JSON.stringify(['0:00 One', '4:05 Two']))).toEqual([[0, 'One'], [245, 'Two']]);
    expect(read('[00:00] "One"')).toEqual([[0, 'One']]);
  });

  describe('notes about several sets', () => {
    const table = (rows: string) => `| # | Time | Song and artist | Layered with |\n|---|---|---|---|\n${rows}\n`;
    const NOTES = `# My notes

Go to 12:30 first.

## Tessa Roof Terrace x Some Studio: Lisbon

### Top moments

1. **T-02 · 4:00-5:00 · One -> Two**

### Full timeline

${table('| T-01 | 0:00-4:05 | One - Someone | 5:00 of noise |\n| T-02 | 4:05-1:02:00 | [Two](https://example.com/0:30) **live** | |\n| T-03 | 1:02:00-1:05:00 | A \\| B | |')}
### Unknown

- 3:00 what is this

## Tesso Garden & Friends Roof Terrace x Some Studio: Lisbon

### Full timeline

${table('| G-01 | 0:10-2:00 | Three | |')}
## Kitchen.. Party Set (Ana's Birthday, Faro)

| # | Starts | Song | Worth knowing |
|---|---|---|---|
| K-01 | 0:33 | Four | |
| K-02 | 2:57 | Five | |

## The best across every set

| | Set | Time in your file | What happens | ID |
|---|---|---|---|---|
| 1 | Tessa | 33:05-34:30 | A big one | T-9 |
`;
    const about = (set: string) => tracksAbout(NOTES, set)?.map(({ at, title }) => [at, title]);

    it('finds the one that is meant', () => {
      expect(about('Set - Tessa’s Roof Terrace')).toEqual([[0, 'One - Someone'], [245, 'Two live'], [3720, 'A | B']]);
      expect(about('Set - Tesso Garden’s Roof Terrace')).toEqual([[10, 'Three']]);
      expect(about('Set - Kitchen (Anas Birthday Faro)')).toEqual([[33, 'Four'], [177, 'Five']]);
      expect(readTracks(NOTES, 'Kitchen party')).toHaveLength(2);
    });

    it('takes none rather than the wrong one', () => {
      expect(about('Set - Something else only')).toBeUndefined();
      expect(about('Roof Terrace')).toBeUndefined();
      expect(readTracks(NOTES, 'Something else')).toEqual([]);
      expect(tracksAbout('0:00 One\n3:00 Two', 'One')).toBeUndefined();
    });

    it('takes a single table whatever it is called', () => expect(read(table('| 1 | 0:10 | Three | |'))).toEqual([[10, 'Three']]));
  });
});
