/** Trying things out while nothing is playing for the party: a moment of a file, or a change-over. */
import { crossOver } from '../audio/play';
import { positionAt } from '../audio/curve';
import { prepareIncoming } from '../audio/prepare';
import type { Sounds } from '../media/media';
import { RATE } from '../media/resample';
import type { Join } from './join';
import { Voice, bufferOf, fetchLead } from './voice';

/** How long the first song is heard before a change-over, and the second after it, in seconds. */
export const BEFORE = 8;
const AFTER = 10;
const PUMP_MS = 500;
const MARGIN = 1;

export interface Heard {
  file: string;
  duration: number;
  gain: number;
}

export class Preview {
  private ctx?: AudioContext;
  private voices: Voice[] = [];
  private release = () => {};
  private endsAt = Infinity;
  private timer?: number;
  private run = 0;
  /** Set while sound is being fetched. */
  isLoading = false;

  constructor(
    private readonly sounds: Sounds,
    private readonly changed: () => void,
  ) {}

  get isOn(): boolean {
    return this.voices.length > 0;
  }

  /** Where in its file each song is, while it is heard. */
  get positions(): (number | undefined)[] {
    const now = this.ctx?.currentTime ?? 0;
    return this.voices.map((voice) => (now >= voice.startsAt && now < voice.endsAt ? voice.position(now) : undefined));
  }

  stop(): void {
    this.run++;
    window.clearInterval(this.timer);
    for (const voice of this.voices) {
      voice.stop(this.ctx!.currentTime);
      voice.release();
    }
    this.release();
    this.release = () => {};
    this.voices = [];
    this.endsAt = Infinity;
    this.isLoading = false;
    this.changed();
  }

  private async begin(work: (ctx: AudioContext, current: () => boolean) => Promise<void>): Promise<void> {
    this.stop();
    const run = this.run;
    this.ctx ??= new AudioContext({ sampleRate: RATE });
    this.isLoading = true;
    this.changed();
    try {
      await this.ctx.resume();
      await work(this.ctx, () => run === this.run);
    } finally {
      if (run === this.run) {
        this.isLoading = false;
        this.changed();
      }
    }
    if (run !== this.run) return;
    this.timer = window.setInterval(() => {
      for (const voice of this.voices) voice.pump();
      if (this.ctx!.currentTime >= this.endsAt) this.stop();
    }, PUMP_MS);
  }

  /** Plays a file from a moment in it, to another or to its end. */
  play({ file, duration, gain }: Heard, from: number, to = duration): Promise<void> {
    return this.begin(async (ctx, current) => {
      const lead = await fetchLead(this.sounds, file, from);
      if (!current()) return lead.stream.close();
      const voice = new Voice(ctx, ctx.destination, this.sounds, file, duration, gain);
      const at = ctx.currentTime + 0.05;
      voice.play(at, lead);
      voice.strip.volume.setValueAtTime(0, at);
      voice.strip.volume.linearRampToValueAtTime(gain, at + 0.02);
      this.endsAt = at + to - from;
      voice.stop(this.endsAt);
      this.voices = [voice];
    });
  }

  /** Plays a change-over the way the party would hear it. */
  playJoin(a: Heard, b: Heard, { style, plan, stretched, leave, start }: Join): Promise<void> {
    return this.begin(async (ctx, current) => {
      const from = Math.max(0, leave - BEFORE);
      const { curve, renderSeconds, overlap, bars, joinsOriginal } = plan;
      const first = Math.max(0, Math.floor((start - MARGIN) * RATE));
      const last = Math.ceil((start + positionAt(curve, renderSeconds) + MARGIN) * RATE);
      const [leadA, leadB, prepared] = await Promise.all([
        fetchLead(this.sounds, a.file, from),
        stretched ? undefined : fetchLead(this.sounds, b.file, start),
        stretched ? this.sounds.read(b.file, first, last).then((sound) => prepareIncoming(bufferOf(sound), { ...plan, startB: start - first / RATE })) : undefined,
      ]);
      if (!current()) {
        leadA.stream.close();
        return leadB?.stream.close();
      }
      const [one, two] = [a, b].map(({ file, duration, gain }) => new Voice(ctx, ctx.destination, this.sounds, file, duration, gain));
      const at = ctx.currentTime + 0.1;
      const mixAt = Math.round((at + leave - from) * RATE) / RATE;
      one.play(at, leadA);
      one.strip.volume.setValueAtTime(0, at);
      one.strip.volume.linearRampToValueAtTime(a.gain, at + 0.02);
      if (leadB) two.play(mixAt, leadB);
      else two.playPrepared(mixAt, prepared!, start, curve, joinsOriginal);
      const echoes = crossOver(ctx, ctx.destination, one.strip, two.strip, style, { mixAt, overlap, bars });
      one.stop(mixAt + overlap);
      this.endsAt = mixAt + overlap + AFTER;
      two.stop(this.endsAt);
      this.release = () => echoes.release();
      this.voices = [one, two];
      two.pump();
    });
  }
}
