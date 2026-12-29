import { positionAt } from './curve';
import type { MixPlan } from './plan';
import type { Prepared } from './prepare';

/** The original song takes over from the prepared audio this long after the glide ends. */
export const JOIN_AFTER_GLIDE = 0.5;
const JOIN_FADE = 0.06;
const FADE_POINTS = 129;

export interface Track {
  buffer: AudioBuffer;
  /** Volume, where 1 leaves the song as it is. */
  gain: number;
}

/**
 * Volumes of the outgoing and incoming songs, `p` of the way (0 to 1) through
 * the blend. This is the constant-power crossfade of Mixxx at its default
 * setting (src/engine/enginexfader.cpp): the combined loudness stays steady.
 */
export function fadeGains(p: number): [number, number] {
  const length = Math.hypot(1 - p, p);
  return [(1 - p) / length, p / length];
}

/** One song's side of the fade, as values for `setValueCurveAtTime`. */
function fadeCurve(side: 0 | 1, gain: number): number[] {
  return Array.from({ length: FADE_POINTS }, (_, i) => gain * fadeGains(i / (FADE_POINTS - 1))[side]);
}

/**
 * Schedules the whole mix on the audio clock. Song A starts at `when`, `leadIn`
 * seconds before its leave point. If it has less than that before the leave
 * point, it starts at its beginning, correspondingly later. The blend starts at
 * `mixAt`, and `endsAt` is when song B runs out. `stop` silences the mix now, or
 * at the time given.
 */
export function scheduleMix(
  ctx: BaseAudioContext,
  out: AudioNode,
  a: Track,
  b: Track,
  plan: MixPlan,
  prepared: Prepared,
  { when, leadIn }: { when: number; leadIn: number },
): { mixAt: number; endsAt: number; stop(at?: number): void } {
  const { curve, overlap, leaveA, startB } = plan;
  const mixAt = when + leadIn;
  const sources: AudioBufferSourceNode[] = [];

  function play(buffer: AudioBuffer, gain: number, at: number, offset = 0) {
    const source = new AudioBufferSourceNode(ctx, { buffer });
    const volume = new GainNode(ctx, { gain });
    source.connect(volume).connect(out);
    source.start(at, offset);
    // Lets go of the audio once it has played, so that a long session doesn't pile it up.
    source.onended = () => {
      source.disconnect();
      volume.disconnect();
    };
    sources.push(source);
    return { source, volume: volume.gain };
  }

  const startA = leaveA - leadIn;
  const outgoing = play(a.buffer, a.gain, when + Math.max(0, -startA), Math.max(0, startA));
  outgoing.volume.setValueCurveAtTime(fadeCurve(0, a.gain), mixAt, overlap);
  outgoing.source.stop(mixAt + overlap);

  const incoming = play(prepared.audio, b.gain, mixAt);
  incoming.volume.setValueCurveAtTime(fadeCurve(1, b.gain), mixAt, overlap);
  let endsAt = mixAt + prepared.audio.duration;

  if (plan.joinsOriginal) {
    const sinceMix = curve.hold + curve.glide + JOIN_AFTER_GLIDE;
    const join = mixAt + sinceMix;
    const offset = startB + positionAt(curve, sinceMix) + prepared.joinOffset;
    const original = play(b.buffer, 0, join, offset);

    // The two are nearly the same signal here, so a straight crossfade keeps the level. The
    // constant-power one would make a bump.
    incoming.volume.setValueAtTime(b.gain, join);
    incoming.volume.linearRampToValueAtTime(0, join + JOIN_FADE);
    incoming.source.stop(join + JOIN_FADE);
    original.volume.setValueAtTime(0, join);
    original.volume.linearRampToValueAtTime(b.gain, join + JOIN_FADE);
    endsAt = join + b.buffer.duration - offset;
  }

  return {
    mixAt,
    endsAt,
    stop(at) {
      for (const source of sources) source.stop(at);
    },
  };
}
