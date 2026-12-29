/**
 * How the incoming song is played: at `rate` for `hold` seconds, then speeding
 * up or slowing down evenly for `glide` seconds, then at natural speed.
 */
export interface Curve {
  rate: number;
  hold: number;
  glide: number;
}

/** A stretch of prepared audio, starting `output` seconds in, that plays the song from `input` at `rate`. */
export interface Segment {
  output: number;
  input: number;
  rate: number;
}

const GLIDE_STEP = 0.1;

/** Seconds of song played after `t` seconds. */
export function positionAt({ rate, hold, glide }: Curve, t: number): number {
  if (t <= hold) return t * rate;
  const u = Math.min(t - hold, glide);
  const after = Math.max(t - hold - glide, 0);
  return hold * rate + u * rate + ((1 - rate) * u * u) / (2 * glide) + after;
}

/** Seconds it takes to play `position` seconds of song. The inverse of `positionAt`. */
export function timeAt(c: Curve, position: number): number {
  const { rate, hold, glide } = c;
  const glideStart = positionAt(c, hold);
  if (position <= glideStart) return position / rate;
  const glideEnd = positionAt(c, hold + glide);
  if (position >= glideEnd) return hold + glide + (position - glideEnd);
  // Solves the glide's quadratic in a form that also works when `rate` is 1.
  const d = position - glideStart;
  return hold + (2 * d) / (rate + Math.sqrt(rate * rate + (2 * (1 - rate) * d) / glide));
}

/** The curve as constant-speed pieces, for a song entered at `songStart` seconds. */
export function segments(c: Curve, songStart: number): Segment[] {
  const { rate, hold, glide } = c;
  const steps = Math.round(glide / GLIDE_STEP);
  const list: Segment[] = [{ output: 0, input: songStart, rate }];
  for (let i = 0; i < steps; i++) {
    const start = hold + (glide * i) / steps;
    const end = hold + (glide * (i + 1)) / steps;
    const from = positionAt(c, start);
    list.push({ output: start, input: songStart + from, rate: (positionAt(c, end) - from) / (end - start) });
  }
  list.push({ output: hold + glide, input: songStart + positionAt(c, hold + glide), rate: 1 });
  return list;
}
