/** Made-up songs whose beats, bars and sections are known exactly. */

export const RATE = 22050;

export interface Section {
  bars: number;
  /** One chord a bar, as semitones above A. Repeats if the section is longer. */
  chords?: number[];
  /** What hits on each half beat of the bar: k kick, s snare, h hat, . nothing. */
  drums?: string;
  /** Loudness, from 0 to 1. */
  level?: number;
  /** Beats in this section's last bar, if not 4. */
  lastBar?: number;
}

export interface MadeSong {
  mono: Float32Array;
  /** Start of every bar, in seconds. */
  bars: number[];
  /** Start of every section, in seconds. */
  sections: number[];
}

/** Repeatable noise in -1 to 1. */
export function noise(seed = 1): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return (state / 2147483647) * 2 - 1;
  };
}

/** Builds a song. `pickup` is how many beats of hats come before the first bar. */
export function makeSong(sections: Section[], { bpm = 120, pickup = 0, lead = 0.2, seed = 1 } = {}): MadeSong {
  const beat = 60 / bpm;
  const beats = sections.reduce((sum, { bars, lastBar = 4 }) => sum + (bars - 1) * 4 + lastBar, pickup);
  const mono = new Float32Array(Math.ceil((lead + beats * beat + 0.5) * RATE));
  const random = noise(seed);
  const add = (at: number, seconds: number, sound: (t: number) => number) => {
    const from = Math.round(at * RATE);
    for (let i = 0; i < seconds * RATE && from + i < mono.length; i++) mono[from + i] += sound(i / RATE);
  };
  const hits: Record<string, (at: number, level: number) => void> = {
    k: (at, level) => add(at, 0.15, (t) => 0.7 * level * Math.exp(-t / 0.05) * Math.sin(2 * Math.PI * 60 * t)),
    s: (at, level) => add(at, 0.12, (t) => 0.4 * level * Math.exp(-t / 0.03) * random()),
    h: (at, level) => {
      let last = 0;
      add(at, 0.04, (t) => {
        const now = random();
        const sharp = now - last;
        last = now;
        return 0.1 * level * Math.exp(-t / 0.008) * sharp;
      });
    },
  };
  const chord = (at: number, seconds: number, root: number, level: number) => {
    for (const [note, size] of [[root - 12, 0.2], [root + 12, 0.07], [root + 16, 0.06], [root + 19, 0.06]]) {
      const pitch = 110 * 2 ** (note / 12);
      add(at, seconds, (t) => {
        const edge = Math.min(1, t / 0.01, (seconds - t) / 0.01);
        return level * size * edge * Math.sin(2 * Math.PI * pitch * t);
      });
    }
  };

  let at = lead;
  for (let i = 0; i < pickup; i++, at += beat) hits.h(at, 0.6);
  const bars: number[] = [];
  const starts: number[] = [];
  for (const { bars: count, chords, drums = '', level = 1, lastBar = 4 } of sections) {
    starts.push(at);
    for (let bar = 0; bar < count; bar++) {
      const length = bar === count - 1 ? lastBar : 4;
      bars.push(at);
      if (chords) chord(at, length * beat, chords[bar % chords.length], level);
      for (let half = 0; half < length * 2; half++) {
        for (const hit of drums.split(' ')[half % 8] ?? '') hits[hit]?.(at + (half * beat) / 2, level);
      }
      at += length * beat;
    }
  }
  return { mono, bars, sections: starts };
}

/** An ordinary drum beat, a busier one, and one that gives no clue where bars start. */
export const ROCK = 'kh h sh h kh h sh h';
export const BUSY = 'kh h sh kh h kh sh h';
export const PLAIN = 'kh h kh h kh h kh h';
