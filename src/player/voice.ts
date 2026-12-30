/** One song coming out of the speakers. It is fetched a few seconds at a time and scheduled on the audio clock. */
import { positionAt, timeAt, type Curve } from '../audio/curve';
import { JOIN_AFTER_GLIDE, JOIN_FADE, Strip, handOver } from '../audio/play';
import type { Prepared } from '../audio/prepare';
import type { Sounds, Stream } from '../media/media';
import type { Stereo } from '../media/reader';
import { RATE } from '../media/resample';

/** Seconds fetched at a time, and how far ahead of what is heard they are lined up. */
export const CHUNK = 5;
const AHEAD = 25;
/** A piece that comes too late starts this long after it has come. */
const LATE = 0.03;

/** The start of a song, fetched ahead so that it can start on time. */
export interface Lead {
  stream: Stream;
  first: Stereo;
  /** Where in the file it starts, in seconds. */
  from: number;
}

export async function fetchLead(sounds: Sounds, file: string, from: number): Promise<Lead> {
  const sample = Math.max(0, Math.round(from * RATE));
  const stream = sounds.stream(file, sample, CHUNK * RATE);
  try {
    return { stream, first: await stream.next(), from: sample / RATE };
  } catch (error) {
    stream.close();
    throw error;
  }
}

export function bufferOf([left, right]: Stereo): AudioBuffer {
  const buffer = new AudioBuffer({ length: left.length, sampleRate: RATE, numberOfChannels: 2 });
  buffer.copyToChannel(left, 0);
  buffer.copyToChannel(right, 1);
  return buffer;
}

/** Times on the audio clock are rounded to whole samples, so that pieces meet exactly. */
const onSample = (time: number) => Math.round(time * RATE) / RATE;

export class Voice {
  readonly strip: Strip;
  /** When the song is back at its own speed, on the audio clock. */
  steadyFrom = 0;
  /** How many pieces came too late to be heard in full. */
  late = 0;
  /** When it is first heard. */
  startsAt = 0;
  /** Set if the file could not be read any further. */
  failed = false;
  private readonly sources = new Set<AudioBufferSourceNode>();
  /** The part played at a changing speed, if any. */
  private bent?: { at: number; from: number; curve: Curve; until: number };
  /** The rest, which starts `from` seconds into the file at time `at`. */
  private straight?: { at: number; from: number; volume: GainNode; stream?: Stream };
  /** How many samples of it have been scheduled. */
  private done = 0;
  private fetching = false;
  private stopAt = Infinity;

  constructor(
    private readonly ctx: BaseAudioContext,
    out: AudioNode,
    private readonly sounds: Sounds,
    readonly file: string,
    /** How long the file is, in seconds. */
    private readonly duration: number,
    gain: number,
  ) {
    this.strip = new Strip(ctx, out, gain);
  }

  /** Starts at a time on the audio clock, at the song's own speed. */
  play(at: number, { stream, first, from }: Lead): void {
    this.startsAt = at;
    const volume = new GainNode(this.ctx);
    volume.connect(this.strip.input);
    this.straight = { at: onSample(at), from, volume, stream };
    this.schedule(first);
  }

  /** Starts with audio prepared at a changing speed, which was made from the file from `from` on, and goes on with the file. */
  playPrepared(at: number, { audio, joinOffset }: Prepared, from: number, curve: Curve, joins: boolean): void {
    this.startsAt = at;
    const source = new AudioBufferSourceNode(this.ctx, { buffer: audio });
    const volume = new GainNode(this.ctx);
    source.connect(volume).connect(this.strip.input);
    source.start(at);
    this.keep(source, volume);
    const sinceStart = curve.hold + curve.glide + JOIN_AFTER_GLIDE;
    const until = joins ? onSample(at + sinceStart) : Infinity;
    this.bent = { at, from, curve, until };
    this.steadyFrom = joins ? until + JOIN_FADE : Infinity;
    if (!joins) return;
    const rest = new GainNode(this.ctx, { gain: 0 });
    rest.connect(this.strip.input);
    handOver(volume.gain, rest.gain, until);
    source.stop(until + JOIN_FADE);
    const sample = Math.round((from + positionAt(curve, until - at) + joinOffset) * RATE);
    this.straight = { at: until, from: sample / RATE, volume: rest };
  }

  /** When it stops, as far as is known. */
  get endsAt(): number {
    return this.stopAt;
  }

  /** How far into the file its sound has been fetched. */
  get reached(): number {
    return this.straight ? this.straight.from + this.done / RATE : Infinity;
  }

  /** Which moment of the file is heard at a time on the audio clock. */
  position(time: number): number {
    const { bent, straight } = this;
    if (bent && time < bent.until) return bent.from + positionAt(bent.curve, Math.max(0, time - bent.at));
    return straight ? straight.from + Math.max(0, time - straight.at) : 0;
  }

  /** When a moment of the file is heard. The inverse of `position`. */
  timeOf(position: number): number {
    const { bent, straight } = this;
    if (bent && (!straight || position < straight.from)) return bent.at + timeAt(bent.curve, Math.max(0, position - bent.from));
    return straight ? straight.at + position - straight.from : 0;
  }

  /** Fetches and schedules what is needed next. To be called often, but it doesn't matter when. */
  pump(): void {
    const { straight } = this;
    if (!straight || this.fetching || this.failed) return;
    const next = straight.at + this.done / RATE;
    const now = this.ctx.currentTime;
    if (next > now + AHEAD || next >= this.stopAt || straight.from + this.done / RATE > this.duration) return;
    this.fetching = true;
    straight.stream ??= this.sounds.stream(this.file, Math.round(straight.from * RATE), CHUNK * RATE);
    straight.stream.next().then(
      (sound) => {
        this.fetching = false;
        if (this.stopAt <= this.ctx.currentTime) return;
        this.schedule(sound);
        this.pump();
      },
      (error) => {
        this.fetching = false;
        if (this.stopAt <= this.ctx.currentTime) return;
        console.error(error);
        this.failed = true;
      },
    );
  }

  private schedule(sound: Stereo): void {
    const { at, volume } = this.straight!;
    const start = at + this.done / RATE;
    this.done += sound[0].length;
    if (start >= this.stopAt) return;
    const now = this.ctx.currentTime;
    const missed = start < now ? now + LATE - start : 0;
    if (missed > 0) this.late++;
    if (missed >= sound[0].length / RATE) return;
    const source = new AudioBufferSourceNode(this.ctx, { buffer: bufferOf(sound) });
    source.connect(volume);
    source.start(start + missed, missed);
    if (this.stopAt < Infinity) source.stop(this.stopAt);
    this.keep(source);
  }

  private keep(source: AudioBufferSourceNode, volume?: GainNode): void {
    this.sources.add(source);
    source.onended = () => {
      this.sources.delete(source);
      source.disconnect();
      volume?.disconnect();
    };
  }

  /** Stops the sound at a time on the audio clock. */
  stop(at: number): void {
    this.stopAt = at;
    for (const source of this.sources) source.stop(at);
  }

  /** Stops the sound without a click, unless it stops before that anyway. */
  fadeOut(from: number, to: number): void {
    if (this.stopAt <= from) return;
    this.strip.fade(from, to);
    if (to < this.stopAt) this.stop(to);
  }

  /** Lets go of everything. To be called once it has stopped. */
  release(): void {
    this.stopAt = Math.min(this.stopAt, 0);
    this.straight?.stream?.close();
    this.straight?.volume.disconnect();
    this.strip.release();
  }
}
