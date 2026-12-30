import { positionAt } from './curve';
import type { MixPlan } from './plan';
import type { Prepared } from './prepare';

/** The original song takes over from the prepared audio this long after the glide ends. */
export const JOIN_AFTER_GLIDE = 0.5;
const JOIN_FADE = 0.06;
const FADE_POINTS = 129;
/** Fade at a sudden switch: too short to hear, long enough not to click. */
const CUT = 0.005;
/** Where the bass ends, in Hz, for the bass swap, and how far it is turned down, in dB. */
const BASS_EDGE = 250;
const NO_BASS = -40;
/** How long the bass takes to change over. */
const BASS_SWAP = 0.05;
/** How far the filter sweep thins the outgoing song and first muffles the incoming one, in Hz. */
const THIN = 4000;
const MUFFLED = 250;
/** How much quieter each echo is than the one before. */
const ECHO = 0.65;

/** How one song gives way to the next. A `fade` is a `blend` in which each song keeps its own speed. */
export type Style = 'blend' | 'fade' | 'bass' | 'echo' | 'sweep' | 'cut';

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

/** A quarter wave from `from` to `to` times `gain`, where one is 0 and the other 1. */
function quarter(from: 0 | 1, gain: number): number[] {
  return Array.from({ length: FADE_POINTS }, (_, i) => {
    const turn = ((i / (FADE_POINTS - 1)) * Math.PI) / 2;
    return gain * (from === 0 ? Math.sin(turn) : Math.cos(turn));
  });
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
 * at the time given. `style` decides what happens while both songs play.
 */
export function scheduleMix(
  ctx: BaseAudioContext,
  out: AudioNode,
  a: Track,
  b: Track,
  plan: MixPlan,
  prepared: Prepared,
  { when, leadIn }: { when: number; leadIn: number },
  style: Style = 'blend',
): { mixAt: number; endsAt: number; stop(at?: number): void } {
  const { bars, curve, overlap, leaveA, startB } = plan;
  const mixAt = when + leadIn;
  const half = overlap / 2;
  const sources: AudioBufferSourceNode[] = [];
  /** Closes the echoes, which would otherwise ring on after their song has stopped. */
  let muteEchoes = (_at: number) => {};
  /** Nodes to let go of along with a song, besides its own. */
  const tails = new Map<AudioBufferSourceNode, AudioNode[]>();

  /** Extra nodes sit between the song's volume and the output, in order. */
  function play(buffer: AudioBuffer, gain: number, at: number, offset = 0, extra: AudioNode[] = []) {
    const source = new AudioBufferSourceNode(ctx, { buffer });
    const volume = new GainNode(ctx, { gain });
    [source, volume, ...extra, out].reduce((from, to) => from.connect(to));
    source.start(at, offset);
    // Lets go of the audio once it has played, so that a long session doesn't pile it up.
    source.onended = () => {
      source.disconnect();
      volume.disconnect();
      for (const node of [...extra, ...(tails.get(source) ?? [])]) node.disconnect();
    };
    sources.push(source);
    return { source, output: volume, volume: volume.gain };
  }

  // Where they start and end, these filters leave the sound exactly as it is.
  const filterA: BiquadFilterNode[] = [];
  const filterB: BiquadFilterNode[] = [];
  if (style === 'bass') {
    const bassA = new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: BASS_EDGE });
    const bassB = new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: BASS_EDGE, gain: NO_BASS });
    bassA.gain.setValueAtTime(0, mixAt + half);
    bassA.gain.linearRampToValueAtTime(NO_BASS, mixAt + half + BASS_SWAP);
    bassB.gain.setValueAtTime(NO_BASS, mixAt + half);
    bassB.gain.linearRampToValueAtTime(0, mixAt + half + BASS_SWAP);
    filterA.push(bassA);
    filterB.push(bassB);
  } else if (style === 'sweep') {
    const top = ctx.sampleRate / 2;
    const thin = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 0 });
    const open = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: MUFFLED });
    thin.frequency.setValueAtTime(20, mixAt);
    thin.frequency.exponentialRampToValueAtTime(THIN, mixAt + overlap);
    open.frequency.setValueAtTime(MUFFLED, mixAt);
    open.frequency.exponentialRampToValueAtTime(top, mixAt + overlap);
    filterA.push(thin);
    filterB.push(open);
  }

  const startA = leaveA - leadIn;
  const outgoing = play(a.buffer, a.gain, when + Math.max(0, -startA), Math.max(0, startA), filterA);
  const incoming = play(prepared.audio, b.gain, mixAt, 0, filterB);
  outgoing.source.stop(mixAt + overlap);

  if (style === 'blend' || style === 'fade') {
    outgoing.volume.setValueCurveAtTime(fadeCurve(0, a.gain), mixAt, overlap);
    incoming.volume.setValueCurveAtTime(fadeCurve(1, b.gain), mixAt, overlap);
  } else if (style === 'cut' || style === 'echo') {
    outgoing.volume.setValueAtTime(a.gain, mixAt);
    outgoing.volume.linearRampToValueAtTime(0, mixAt + CUT);
    if (style === 'echo') {
      addEchoes();
      incoming.volume.setValueCurveAtTime(quarter(0, b.gain), mixAt, half);
    } else {
      incoming.volume.setValueAtTime(0, mixAt);
      incoming.volume.linearRampToValueAtTime(b.gain, mixAt + CUT);
    }
  } else {
    // Song B arrives in the first half and song A leaves in the second, so both are full in the middle.
    incoming.volume.setValueCurveAtTime(quarter(0, b.gain), mixAt, half);
    outgoing.volume.setValueCurveAtTime(quarter(1, a.gain), mixAt + half, half);
  }

  /** Repeats song A's last beat before the mix, in time with it, until the mix is over. */
  function addEchoes(): void {
    const beat = overlap / bars / 4;
    const send = new GainNode(ctx, { gain: 0 });
    const delay = new DelayNode(ctx, { maxDelayTime: beat, delayTime: beat });
    const feedback = new GainNode(ctx, { gain: ECHO });
    const wet = new GainNode(ctx, { gain: ECHO });
    outgoing.output.connect(send).connect(delay).connect(wet).connect(out);
    delay.connect(feedback).connect(delay);
    const from = Math.max(mixAt - beat, 0);
    send.gain.setValueAtTime(0, from);
    send.gain.linearRampToValueAtTime(1, from + CUT);
    // Song A's own volume closes the way in.
    wet.gain.setValueAtTime(ECHO, mixAt + half);
    wet.gain.linearRampToValueAtTime(0, mixAt + overlap);
    muteEchoes = (at) => {
      wet.gain.cancelScheduledValues(at);
      wet.gain.setValueAtTime(0, at);
    };
    tails.set(outgoing.source, [send, delay, feedback, wet]);
  }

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
      muteEchoes(at ?? ctx.currentTime);
    },
  };
}
