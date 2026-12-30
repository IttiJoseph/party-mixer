/**
 * A picture of a song's sound: how strong each pitch range is, about 21 times a
 * second. It is made the same way as the pictures of the Harmonix Set
 * (https://github.com/urinieto/harmonixset), the marked songs that the bar and
 * phrase finders learned from, so that what they learned holds here too.
 */

const RATE = 22050;
const SIZE = 2048;
const HOP = 1024;
export const BANDS = 80;
/** Readings per second. */
export const FRAMES = RATE / HOP;
/** Anything this far below the loudest moment counts as silence, in dB. */
const RANGE = 70;
/** Edges between the four groups of pitches whose hits are followed separately, in Hz. */
const GROUPS = [0, 110, 350, 2500, Infinity];

export interface Picture {
  /** How many readings there are. */
  length: number;
  /** Strength of each pitch range at each reading, in dB. */
  frames: Float32Array[];
  /** How sharply each group of pitches gets louder, at each reading. */
  hits: Float32Array[];
  /** Running totals of `frames`, for quick averages: `sums[i]` covers the first `i`. */
  sums: Float64Array[];
  /** How late a hit shows up, in seconds. */
  lag: number;
}

/** Mel scale (Slaney's): even steps up to 1000 Hz, then even ratios. */
const STEP = Math.log(6.4) / 27;
const toMel = (hz: number) => (hz < 1000 ? (hz * 3) / 200 : 15 + Math.log(hz / 1000) / STEP);
const toHz = (mel: number) => (mel < 15 ? (mel * 200) / 3 : 1000 * Math.exp((mel - 15) * STEP));
const EDGES = Array.from({ length: BANDS + 2 }, (_, i) => toHz((i * toMel(RATE / 2)) / (BANDS + 1)));

/** Which bands belong to each stretch between `edges`, in Hz, going by their middles. */
export function bandsBetween(edges: number[]): number[][] {
  return edges.slice(1).map((to, i) =>
    Array.from({ length: BANDS }, (_, band) => band).filter((band) => EDGES[band + 1] >= edges[i] && EDGES[band + 1] < to),
  );
}

/** In-place Fourier transform. The length must be a power of 2. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    for (let k = 0; k < half; k++) {
      const c = Math.cos((-2 * Math.PI * k) / size);
      const s = Math.sin((-2 * Math.PI * k) / size);
      for (let a = k; a < n; a += size) {
        const b = a + half;
        const x = re[b] * c - im[b] * s;
        const y = re[b] * s + im[b] * c;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
    }
  }
}

/** Changes the sample rate to `RATE`, removing pitches too high for it. */
function resample(mono: Float32Array, sampleRate: number): Float32Array {
  if (sampleRate === RATE) return mono;
  const ratio = sampleRate / RATE;
  const wide = Math.max(1, ratio);
  const FINE = 256;
  const SIDE = 6;
  // One side of the smoothing curve, worked out in advance.
  const curve = Float64Array.from({ length: SIDE * FINE + 2 }, (_, i) => {
    const x = i / FINE;
    if (x >= SIDE) return 0;
    return (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * (0.5 + 0.5 * Math.cos((Math.PI * x) / SIDE));
  });
  const out = new Float32Array(Math.floor(mono.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const middle = i * ratio;
    let sum = 0;
    let weights = 0;
    const to = Math.min(mono.length - 1, Math.floor(middle + SIDE * wide));
    for (let k = Math.max(0, Math.ceil(middle - SIDE * wide)); k <= to; k++) {
      const weight = curve[Math.round((Math.abs(k - middle) / wide) * FINE)];
      sum += weight * mono[k];
      weights += weight;
    }
    out[i] = weights ? sum / weights : 0;
  }
  return out;
}

/** Sound made by this file shows a hit this much later than it happens, in seconds. Measured with clicks. */
const LAG = -0.005;

export function takePicture(mono: Float32Array, sampleRate: number): Picture {
  const sound = resample(mono, sampleRate);
  // How much each frequency counts towards each band.
  const shares = Array.from({ length: BANDS }, (_, band) => {
    const [from, middle, to] = EDGES.slice(band, band + 3);
    const list: [bin: number, share: number][] = [];
    for (let bin = Math.floor((from * SIZE) / RATE); bin <= SIZE / 2; bin++) {
      const hz = (bin * RATE) / SIZE;
      const share = Math.min((hz - from) / (middle - from), (to - hz) / (to - middle)) * (2 / (to - from));
      if (share > 0) list.push([bin, share]);
      else if (hz > to) break;
    }
    return list;
  });
  const fade = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  const re = new Float64Array(SIZE);
  const im = new Float64Array(SIZE);
  const frames: Float32Array[] = [];
  for (let frame = 0; frame * HOP <= sound.length; frame++) {
    const from = frame * HOP - SIZE / 2;
    for (let i = 0; i < SIZE; i++) re[i] = (sound[from + i] ?? 0) * fade[i];
    im.fill(0);
    fft(re, im);
    frames.push(
      Float32Array.from(shares, (list) => {
        let power = 0;
        for (const [bin, share] of list) power += share * (re[bin] ** 2 + im[bin] ** 2);
        return 10 * Math.log10(power + 1e-10);
      }),
    );
  }
  return develop(frames, LAG);
}

/** Works out the rest of a picture from its readings. */
export function develop(raw: Float32Array[], lag: number): Picture {
  let loudest = -Infinity;
  for (const frame of raw) for (const v of frame) loudest = Math.max(loudest, v);
  const frames = raw.map((frame) => frame.map((v) => Math.max(v, loudest - RANGE)));
  const hits = bandsBetween(GROUPS).map((bands) =>
    Float32Array.from(frames, (frame, i) => {
      if (i === 0) return 0;
      let rise = 0;
      for (const band of bands) rise += Math.max(0, frame[band] - frames[i - 1][band]);
      return rise / bands.length;
    }),
  );
  const sums = [new Float64Array(BANDS)];
  for (const frame of frames) sums.push(sums[sums.length - 1].map((sum, band) => sum + frame[band]));
  return { length: frames.length, frames, hits, sums, lag };
}

/** The strongest hit of one group of pitches within a reading of `time`. */
export function hitAt({ hits, lag }: Picture, group: number, time: number): number {
  const i = Math.round((time + lag) * FRAMES);
  const curve = hits[group];
  return Math.max(curve[i - 1] ?? 0, curve[i] ?? 0, curve[i + 1] ?? 0);
}
