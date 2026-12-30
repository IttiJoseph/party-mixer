import { positionAt } from './curve';
import type { MixPlan } from './plan';
import type { Prepared } from './prepare';

/** The original song takes over from the prepared audio this long after the glide ends. */
export const JOIN_AFTER_GLIDE = 0.5;
export const JOIN_FADE = 0.06;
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
 * What one song's sound goes through on its way out: its volume, then filters
 * that leave the sound exactly as it is until a style turns them.
 */
export class Strip {
  readonly input: GainNode;
  readonly bass: BiquadFilterNode;
  readonly thin: BiquadFilterNode;
  readonly open: BiquadFilterNode;
  /** Apart from the volume, so that a song can be faded out in the middle of a change-over. */
  private readonly end: GainNode;

  constructor(
    ctx: BaseAudioContext,
    out: AudioNode,
    readonly gain: number,
  ) {
    this.input = new GainNode(ctx, { gain });
    this.bass = new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: BASS_EDGE });
    this.thin = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 0 });
    this.open = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: ctx.sampleRate / 2 });
    this.end = new GainNode(ctx);
    this.input.connect(this.bass).connect(this.thin).connect(this.open).connect(this.end).connect(out);
  }

  get volume(): AudioParam {
    return this.input.gain;
  }

  /** Fades out what is heard between two moments. */
  fade(from: number, to: number): void {
    this.end.gain.setValueAtTime(1, from);
    this.end.gain.linearRampToValueAtTime(0, to);
  }

  release(): void {
    for (const node of [this.input, this.bass, this.thin, this.open, this.end]) node.disconnect();
  }
}

/**
 * Schedules one song giving way to another, which must not have been heard yet, from `mixAt` and for
 * `overlap` seconds, in which `bars` bars pass. The first song's sound has to stop by the end of it.
 * `mute` silences the echoes, which would otherwise ring on after their song has stopped, and
 * `release` lets go of them.
 */
export function crossOver(
  ctx: BaseAudioContext,
  out: AudioNode,
  a: Strip,
  b: Strip,
  style: Style,
  { mixAt, overlap, bars }: { mixAt: number; overlap: number; bars: number },
): { mute(at: number): void; release(): void } {
  const half = overlap / 2;
  // Times are rounded, so its sound may start a sample before its fade does. That sample would be a click.
  b.volume.value = 0;
  if (style === 'bass') {
    a.bass.gain.setValueAtTime(0, mixAt + half);
    a.bass.gain.linearRampToValueAtTime(NO_BASS, mixAt + half + BASS_SWAP);
    b.bass.gain.value = NO_BASS;
    b.bass.gain.setValueAtTime(NO_BASS, mixAt + half);
    b.bass.gain.linearRampToValueAtTime(0, mixAt + half + BASS_SWAP);
  } else if (style === 'sweep') {
    a.thin.frequency.setValueAtTime(20, mixAt);
    a.thin.frequency.exponentialRampToValueAtTime(THIN, mixAt + overlap);
    b.open.frequency.value = MUFFLED;
    b.open.frequency.setValueAtTime(MUFFLED, mixAt);
    b.open.frequency.exponentialRampToValueAtTime(ctx.sampleRate / 2, mixAt + overlap);
  }

  if (style === 'blend' || style === 'fade') {
    a.volume.setValueCurveAtTime(fadeCurve(0, a.gain), mixAt, overlap);
    b.volume.setValueCurveAtTime(fadeCurve(1, b.gain), mixAt, overlap);
  } else if (style === 'cut' || style === 'echo') {
    a.volume.setValueAtTime(a.gain, mixAt);
    a.volume.linearRampToValueAtTime(0, mixAt + CUT);
    if (style === 'cut') {
      b.volume.setValueAtTime(0, mixAt);
      b.volume.linearRampToValueAtTime(b.gain, mixAt + CUT);
    } else {
      b.volume.setValueCurveAtTime(quarter(0, b.gain), mixAt, half);
      return addEchoes();
    }
  } else {
    // Song B arrives in the first half and song A leaves in the second, so both are full in the middle.
    b.volume.setValueCurveAtTime(quarter(0, b.gain), mixAt, half);
    a.volume.setValueCurveAtTime(quarter(1, a.gain), mixAt + half, half);
  }
  return { mute() {}, release() {} };

  /** Repeats song A's last beat before the mix, in time with it, until the mix is over. */
  function addEchoes() {
    const beat = overlap / bars / 4;
    const send = new GainNode(ctx, { gain: 0 });
    const delay = new DelayNode(ctx, { maxDelayTime: beat, delayTime: beat });
    const feedback = new GainNode(ctx, { gain: ECHO });
    const wet = new GainNode(ctx, { gain: ECHO });
    a.input.connect(send).connect(delay).connect(wet).connect(out);
    delay.connect(feedback).connect(delay);
    const from = Math.max(mixAt - beat, 0);
    send.gain.setValueAtTime(0, from);
    send.gain.linearRampToValueAtTime(1, from + CUT);
    // Song A's own volume closes the way in.
    wet.gain.setValueAtTime(ECHO, mixAt + half);
    wet.gain.linearRampToValueAtTime(0, mixAt + overlap);
    return {
      mute(at: number) {
        wet.gain.cancelScheduledValues(at);
        wet.gain.setValueAtTime(0, at);
      },
      release() {
        for (const node of [send, delay, feedback, wet]) node.disconnect();
      },
    };
  }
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
  const sources: AudioBufferSourceNode[] = [];

  /** Lets go of the audio once it has played, so that a long session doesn't pile it up. */
  function play(buffer: AudioBuffer, strip: Strip, gain: number, at: number, offset: number, last = () => {}) {
    const source = new AudioBufferSourceNode(ctx, { buffer });
    const volume = new GainNode(ctx, { gain });
    source.connect(volume).connect(strip.input);
    source.start(at, offset);
    source.onended = () => {
      source.disconnect();
      volume.disconnect();
      last();
    };
    sources.push(source);
    return { source, volume: volume.gain };
  }

  const [stripA, stripB] = [new Strip(ctx, out, a.gain), new Strip(ctx, out, b.gain)];
  const echoes = crossOver(ctx, out, stripA, stripB, style, { mixAt, overlap, bars });
  const startA = leaveA - leadIn;
  const outgoing = play(a.buffer, stripA, 1, when + Math.max(0, -startA), Math.max(0, startA), () => {
    stripA.release();
    echoes.release();
  });
  outgoing.source.stop(mixAt + overlap);
  const incoming = play(prepared.audio, stripB, 1, mixAt, 0, () => !plan.joinsOriginal && stripB.release());

  let endsAt = mixAt + prepared.audio.duration;

  if (plan.joinsOriginal) {
    const sinceMix = curve.hold + curve.glide + JOIN_AFTER_GLIDE;
    const joinAt = mixAt + sinceMix;
    const offset = startB + positionAt(curve, sinceMix) + prepared.joinOffset;
    const original = play(b.buffer, stripB, 0, joinAt, offset, () => stripB.release());
    handOver(incoming.volume, original.volume, joinAt);
    incoming.source.stop(joinAt + JOIN_FADE);
    endsAt = joinAt + b.buffer.duration - offset;
  }

  return {
    mixAt,
    endsAt,
    stop(at) {
      for (const source of sources) source.stop(at);
      echoes.mute(at ?? ctx.currentTime);
    },
  };
}

/** Goes from the prepared audio to the original, or between any two copies of the same sound. */
export function handOver(from: AudioParam, to: AudioParam, at: number): void {
  // The two are nearly the same signal here, so a straight crossfade keeps the level. The
  // constant-power one would make a bump.
  from.setValueAtTime(1, at);
  from.linearRampToValueAtTime(0, at + JOIN_FADE);
  to.setValueAtTime(0, at);
  to.linearRampToValueAtTime(1, at + JOIN_FADE);
}
