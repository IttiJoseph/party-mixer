/**
 * Finds the bars where the music moves on to something new, such as a verse, a
 * chorus or a drop. It listens for the change itself. Counting in fours or
 * eights from the start of a song is wrong too often: about 4 lines in 10,
 * even when every bar is known exactly.
 */
import { chance, last, run, type Net } from './net';
import { BANDS, FRAMES, hitAt, type Picture } from './picture';

const WIDTHS = [1, 2, 4, 8];
/** How many bars either side are looked at. */
const AROUND = 8;
/** How many bars either side say which bars the changes tend to fall on. */
const HABIT = 32;
export const PHRASE_CLUES = 50;

export interface PhraseNets {
  /** Is this where a new part starts? */
  part: Net;
  /** Is this a multiple of 4 bars from where its part started? */
  line: Net;
}

export interface Phrase {
  part: number;
  line: number;
}

function difference(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let band = 0; band < BANDS; band++) sum += Math.abs(a[band] - b[band]);
  return sum / BANDS;
}

const average = (list: number[]) => list.reduce((a, b) => a + b, 0) / (list.length || 1);

/** What happens at each bar line, given when every bar starts. */
export function phraseClues(picture: Picture, times: number[]): Float32Array[] {
  const count = times.length;
  if (count < 2) return times.map(() => new Float32Array(PHRASE_CLUES));
  const { sums, length, lag } = picture;
  const bar = (times[count - 1] - times[0]) / (count - 1);
  /** The reading at which bar `i` starts. */
  const edge = (i: number) => {
    const time = i < count ? times[Math.max(0, i)] : times[count - 1] + (i - count + 1) * bar;
    return Math.max(0, Math.min(length, Math.round((time + lag) * FRAMES)));
  };
  /** The average sound of the bars from `a` up to `b`. */
  const sound = (a: number, b: number) => {
    const from = Math.min(edge(a), length - 1);
    const to = Math.max(edge(b), from + 1);
    return Float32Array.from({ length: BANDS }, (_, band) => (sums[to][band] - sums[from][band]) / (to - from));
  };
  const bars = times.map((_, i) => sound(i, i + 1));
  const relative = (list: number[]) => {
    const usual = average(list) || 1;
    return list.map((v) => v / usual);
  };
  const changes = WIDTHS.map((width) =>
    relative(
      times.map((_, i) =>
        i < 1 ? 0 : difference(sound(Math.max(0, i - width), i), sound(i, Math.min(count, i + width))),
      ),
    ),
  );
  const loud = bars.map((list) => average([...list]));
  const bass = bars.map((list) => average([...list.slice(0, 4)]));
  const hits = [0, 1, 2, 3].map((group) => relative(times.map((time) => hitAt(picture, group, time))));

  // How well the four bars from each one match four bars somewhere else.
  const echoes = times.map((_, i) => {
    if (i + 4 > count) return 0;
    let closest = 99;
    for (let j = 0; j + 4 <= count; j++) {
      if (Math.abs(j - i) < 4) continue;
      let gap = 0;
      for (let k = 0; k < 4; k++) gap += difference(bars[i + k], bars[j + k]) / 4;
      closest = Math.min(closest, gap);
    }
    return -closest;
  });

  return times.map((_, i) => {
    const clues = changes.map((list) => list[i] - 1);
    for (const list of [changes[1], changes[2]]) {
      for (let k = -AROUND; k <= AROUND; k++) if (k !== 0) clues.push((list[i + k] ?? 1) - 1);
    }
    for (const list of [loud, bass]) {
      for (const width of [1, 4]) {
        clues.push((average(list.slice(i, i + width)) - average(list.slice(Math.max(0, i - width), i))) / 6);
      }
    }
    for (const list of hits) clues.push(list[i] - 1);
    // A drum fill or a gap in the last beat before.
    const end = edge(i);
    const beat = Math.max(1, Math.round((end - edge(i - 1)) / 4));
    if (i > 0 && end - 2 * beat > 0) {
      let fill = 0;
      for (let band = 0; band < BANDS; band++) {
        fill += sums[end][band] - 2 * sums[end - beat][band] + sums[end - 2 * beat][band];
      }
      clues.push(fill / beat / BANDS / 6);
    } else clues.push(0);
    clues.push((echoes[i] - average(echoes.slice(Math.max(0, i - 3), i + 4))) / 2);
    // Whether changes nearby tend to fall a multiple of 4 or 8 bars away.
    for (const every of [4, 8]) {
      const totals = new Array<number>(every).fill(0);
      const seen = new Array<number>(every).fill(0);
      for (let j = Math.max(0, i - HABIT); j <= Math.min(count - 1, i + HABIT); j++) {
        if (Math.abs(j - i) < 2) continue;
        const place = (((j - i) % every) + every) % every;
        totals[place] += changes[2][j] ** 2;
        seen[place]++;
      }
      const [own, ...others] = totals.map((total, k) => (seen[k] ? total / seen[k] : 0));
      clues.push(own / (average(others) + 1e-6) - 1, own - Math.max(...others));
    }
    return Float32Array.from(clues, (v) => Math.max(-5, Math.min(5, v)));
  });
}

export function findPhrases(picture: Picture, times: number[], nets: PhraseNets): Phrase[] {
  const judge = (net: Net, clues: Float32Array) => chance(run(net, clues) - last(net));
  return phraseClues(picture, times).map((clues) => ({ part: judge(nets.part, clues), line: judge(nets.line, clues) }));
}
