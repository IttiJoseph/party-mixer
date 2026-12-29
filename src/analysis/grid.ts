import type { Grid } from '../audio/tempo';

/** Spacing of the onset curve, in seconds. */
const STEP = 0.005;
const MIN_BPM = 70;
const MAX_BPM = 180;
const BPM_STEP = 0.01;
/**
 * How many frames back a band must be louder than to count as rising: 20 ms, a
 * whole cycle of a bass note. Against the previous frame alone, a held bass
 * note looks like a stream of hits.
 */
const MEMORY = 4;
/** A rise this small over the recent peak is a held note wavering, not a hit. */
const MARGIN = 1.1;
/** Edges between the low, middle and high bands, in Hz. */
const LOW_EDGE = 200;
const HIGH_EDGE = 2000;
/** How many of the strongest repeat lengths are looked at closely. */
const CANDIDATES = 5;
/**
 * Widens each onset to about 20 ms either side, so that a tempo between two
 * search steps still lands on it. Symmetric, so onsets don't move.
 */
const SPREAD = [1, 2, 3, 4, 3, 2, 1].map((weight) => weight / 16);

/**
 * How sharply the sound gets louder, once per `hop` samples: how far each of the
 * low, middle and high bands rises clearly above its loudest recent frame,
 * added together.
 */
function onsets(mono: Float32Array, sampleRate: number, start: number, end: number, hop: number): Float32Array {
  const low = 1 - Math.exp((-2 * Math.PI * LOW_EDGE) / sampleRate);
  const high = 1 - Math.exp((-2 * Math.PI * HIGH_EDGE) / sampleRate);
  const curve = new Float32Array(Math.floor((end - start) / hop));
  // Running low-passes. The bands are what lies under, between and above them.
  let under = 0;
  let below = 0;
  // Loudness of each band in the last few frames.
  const recent = [0, 1, 2].map(() => new Array<number>(MEMORY).fill(0));
  // Also reads a little before the start, where there is any, so that the first rise is a real one.
  const lead = Math.min(Math.floor(start / hop), MEMORY);
  for (let frame = -lead; frame < curve.length; frame++) {
    const sums = [0, 0, 0];
    const first = start + frame * hop;
    for (let i = first; i < first + hop; i++) {
      const sample = mono[i];
      under += low * (sample - under);
      below += high * (sample - below);
      sums[0] += under * under;
      sums[1] += (below - under) * (below - under);
      sums[2] += (sample - below) * (sample - below);
    }
    recent.forEach((last, band) => {
      const now = Math.sqrt(sums[band] / hop);
      if (frame >= 0) curve[frame] += Math.max(now - MARGIN * Math.max(...last), 0);
      last[(frame + MEMORY) % MEMORY] = now;
    });
  }
  return curve;
}

function spread(curve: Float32Array): Float32Array {
  const half = (SPREAD.length - 1) / 2;
  return curve.map((_, i) => SPREAD.reduce((sum, weight, k) => sum + weight * (curve[i + k - half] ?? 0), 0));
}

/** Beat lengths, in frames, at which the curve best repeats itself. */
function repeatLengths(curve: Float32Array, framesPerMinute: number): number[] {
  const mean = curve.reduce((sum, v) => sum + v, 0) / curve.length;
  const shortest = Math.floor(framesPerMinute / MAX_BPM);
  const longest = Math.ceil(framesPerMinute / MIN_BPM);
  const likeness: number[] = [];
  // One lag extra at each end, to tell whether the end ones are peaks.
  for (let lag = shortest - 1; lag <= longest + 1; lag++) {
    let sum = 0;
    for (let i = lag; i < curve.length; i++) sum += (curve[i] - mean) * (curve[i - lag] - mean);
    likeness.push(sum / (curve.length - lag));
  }
  return likeness
    .map((value, i) => ({ value, lag: shortest - 1 + i, i }))
    .filter(({ value, i }) => i > 0 && i < likeness.length - 1 && value >= likeness[i - 1] && value > likeness[i + 1])
    .sort((a, b) => b.value - a.value)
    .slice(0, CANDIDATES)
    .map(({ lag }) => lag);
}

interface Fit {
  bpm: number;
  /** Frame of the first beat. */
  phase: number;
  /** Average of the curve at the beats. */
  atBeats: number;
  /** Ranks fits. Favours the true tempo over its double and half. */
  score: number;
}

/** The tempo and first beat near `lag` whose beats collect the most onset. */
function fit(curve: Float32Array, framesPerMinute: number, lag: number): Fit {
  const from = Math.max(MIN_BPM, framesPerMinute / (lag + 1.5));
  const to = Math.min(MAX_BPM, framesPerMinute / (lag - 1.5));
  const best: Fit = { bpm: from, phase: 0, atBeats: 0, score: 0 };
  for (let step = Math.ceil(from / BPM_STEP); step <= Math.floor(to / BPM_STEP); step++) {
    const bpm = step * BPM_STEP;
    const period = framesPerMinute / bpm;
    // Beat positions are tried every half frame.
    for (let phase = 0; phase < period; phase += 0.5) {
      let sum = 0;
      let beats = 0;
      for (let at = phase; at < curve.length - 1; at += period) {
        const i = Math.floor(at);
        sum += curve[i] + (at - i) * (curve[i + 1] - curve[i]);
        beats++;
      }
      const score = sum / Math.sqrt(beats);
      if (score > best.score) Object.assign(best, { bpm, phase, atBeats: sum / beats, score });
    }
  }
  return best;
}

/**
 * Finds a song's tempo and beat positions from the stretch between `from` and
 * `to` seconds. `firstBar` is the earliest beat at or after 0; it may not be
 * the beat that starts a bar. `confidence` runs from 0 to 1.
 */
export function findGrid(
  mono: Float32Array,
  sampleRate: number,
  from: number,
  to: number,
): Grid & { confidence: number } {
  const hop = Math.round(sampleRate * STEP);
  const start = Math.max(Math.round(from * sampleRate), 0);
  const end = Math.min(Math.round(to * sampleRate), mono.length);
  const framesPerMinute = (60 * sampleRate) / hop;
  const curve = spread(onsets(mono, sampleRate, start, Math.max(end, start), hop));

  let best: Fit | undefined;
  for (const lag of repeatLengths(curve, framesPerMinute)) {
    const candidate = fit(curve, framesPerMinute, lag);
    if (!best || candidate.score > best.score) best = candidate;
  }
  // Silence, or a stretch too short to repeat.
  if (!best || best.atBeats === 0) return { bpm: 120, firstBar: 0, confidence: 0 };

  const beat = 60 / best.bpm;
  const average = curve.reduce((sum, v) => sum + v, 0) / curve.length;
  return {
    bpm: best.bpm,
    firstBar: (start / sampleRate + (best.phase * hop) / sampleRate) % beat,
    // Near 1 when the onsets sit on the beats, near 0 when the beats are no louder than the rest.
    confidence: Math.min(Math.max(1 - average / best.atBeats, 0), 1),
  };
}
