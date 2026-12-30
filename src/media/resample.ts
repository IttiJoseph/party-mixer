/** Every sound in the app runs at this many samples a second, whatever its file has. */
export const RATE = 48000;

/** How many of the nearest samples on each side go into a new one. */
const SIDE = 16;

/**
 * Changes sound from one sample rate to another. Each new sample has a fixed
 * place in the song and depends only on the samples around it. So a song made
 * in pieces is exactly the same as one made whole, and the pieces join up.
 */
export interface Resampler {
  /** Which old samples new samples `from` up to `to` depend on, as the first and the one after the last. */
  needs(from: number, to: number): [from: number, to: number];
  /** New samples `from` up to `to`, given old ones of which the first is number `at`. Missing ones are silent. */
  run(old: Float32Array, at: number, from: number, to: number): Float32Array<ArrayBuffer>;
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

export function resampler(oldRate: number, newRate = RATE): Resampler {
  if (oldRate === newRate) {
    return {
      needs: (from, to) => [from, to],
      run: (old, at, from, to) => Float32Array.from({ length: to - from }, (_, i) => old[from + i - at] ?? 0),
    };
  }
  const shared = gcd(oldRate, newRate);
  const up = newRate / shared;
  const down = oldRate / shared;
  // Going down, pitches too high for the new rate are smoothed away.
  const cutoff = Math.min(1, newRate / oldRate) * 0.95;
  const reach = Math.ceil(SIDE / cutoff);
  const taps = 2 * reach;
  const table = new Float32Array(up * taps);
  for (let phase = 0; phase < up; phase++) {
    let sum = 0;
    for (let k = 0; k < taps; k++) {
      const x = k - reach + 1 - phase / up;
      const window = Math.abs(x) < reach ? 0.42 + 0.5 * Math.cos((Math.PI * x) / reach) + 0.08 * Math.cos((2 * Math.PI * x) / reach) : 0;
      const wave = x === 0 ? 1 : Math.sin(Math.PI * cutoff * x) / (Math.PI * cutoff * x);
      sum += table[phase * taps + k] = wave * window;
    }
    for (let k = 0; k < taps; k++) table[phase * taps + k] /= sum;
  }
  return {
    needs: (from, to) => [Math.floor((from * down) / up) - reach + 1, Math.floor(((to - 1) * down) / up) + reach + 1],
    run(old, at, from, to) {
      const out = new Float32Array(to - from);
      for (let i = from; i < to; i++) {
        const place = i * down;
        const whole = Math.floor(place / up);
        const row = (place - whole * up) * taps;
        const first = whole - reach + 1 - at;
        let sum = 0;
        for (let k = Math.max(0, -first); k < taps; k++) {
          const j = first + k;
          if (j >= old.length) break;
          sum += old[j] * table[row + k];
        }
        out[i - from] = sum;
      }
      return out;
    },
  };
}
