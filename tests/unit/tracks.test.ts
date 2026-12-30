import { describe, expect, it } from 'vitest';
import { readTracks } from '../../src/night/tracks';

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

  it('reads cue sheets', () => {
    const cue = 'TITLE "The set"\nFILE "set.mp3" MP3\n  TRACK 01 AUDIO\n    TITLE "One"\n    PERFORMER "Someone"\n    INDEX 01 00:00:00\n  TRACK 02 AUDIO\n    TITLE "Two"\n    INDEX 00 04:00:00\n    INDEX 01 04:05:00\n';
    expect(read(cue)).toEqual([[0, 'Someone - One'], [245, 'Two']]);
  });

  it('reads lists saved as JSON', () => {
    expect(read(JSON.stringify({ set: 'x', tracks: [{ start: 0, title: 'One' }, { start: '4:05', artist: 'Other', title: 'Two' }] }))).toEqual([[0, 'One'], [245, 'Other - Two']]);
    expect(read(JSON.stringify(['0:00 One', '4:05 Two']))).toEqual([[0, 'One'], [245, 'Two']]);
    expect(read('[00:00] "One"')).toEqual([[0, 'One']]);
  });
});
