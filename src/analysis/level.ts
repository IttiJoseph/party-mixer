const TARGET_DB = -14;
const MAX_GAIN = 2;
/** An average level below this is silence (-100 dBFS). */
const SILENCE = 1e-5;

/** Volume multiplier that brings a song's average level to -14 dBFS. */
export function matchGain(mono: Float32Array): number {
  let squares = 0;
  for (const sample of mono) squares += sample * sample;
  const rms = Math.sqrt(squares / mono.length);
  // Written so that an empty song, whose average is NaN, also counts as silence.
  if (!(rms > SILENCE)) return 1;
  return Math.min(10 ** (TARGET_DB / 20) / rms, MAX_GAIN);
}
