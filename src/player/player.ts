/**
 * Plays the night: one song after another without a break. It runs on the clock of the sound itself.
 * `tick` has to be called a few times a second, but late calls do no harm, since everything is lined up ahead.
 */
import { positionAt } from '../audio/curve';
import { crossOver } from '../audio/play';
import { prepareIncoming, type Prepared } from '../audio/prepare';
import type { Sounds } from '../media/media';
import { RATE } from '../media/resample';
import type { Row, Song } from '../night/night';
import type { Join, Now } from './join';
import { Voice, bufferOf, fetchLead, type Lead } from './voice';

/** A change-over can't be altered any more this long before it starts, in seconds. */
export const LOCK = 4;
/** The least time to line one up in, once its sound is ready, and before that. */
const SOONEST = 1;
const GET_READY = 2.5;
/** When the song before is over already, the next one starts this soon after its sound is there. */
const AT_ONCE = 0.3;
/** With less than this left of a song and the next one not ready, its plain start is fetched too, to be on the safe side. */
const HURRY = 15;
/** A song that has to wait for the one before to get back to its own speed needs this much left after that. */
const ROOM = 12;
/** In an emergency, a song goes on this long past its picked end. */
const EXTRA = 5;
/** A picked part with nothing after it fades out this quickly. */
const FADE_OUT = 3;
/** Moving ahead in a song goes no closer than this to where the next one comes in, so that it still does so as planned. */
export const BEFORE_NEXT = LOCK + 2;
/** Starting in the middle of a song, or leaving it there, takes this long, or it would click. */
const SOFTEN = 0.02;
/** After this many tries that weren't ready in time, the simplest change-over will do. */
const TRIES = 2;
/** Seconds read around a stretch that is prepared at another speed. */
const MARGIN = 1;

/** What the player needs to know. It asks again on every tick, so edits need no telling. */
export interface Host {
  /** The next song that can be played, if any. */
  next(): Row | undefined;
  /** The change-over between two songs. The same object as last time, unless something about it has changed. */
  join(a: Song, b: Song): Join | 'recorded';
  /** The same, when it can't be the usual one. */
  plan(a: Song, b: Song, now: Now): Join;
  duration(file: string): number;
  gain(file: string): number;
  /** This song has left the queue: it is about to play, whatever is edited from now on. */
  took(row: Row): void;
  failed(file: string): void;
  changed(): void;
}

/** The start of the next song, being fetched or done. */
interface Made {
  key: string;
  row: Row;
  lead?: Lead;
  prepared?: Prepared;
  dropped: boolean;
}

interface Next {
  row: Row;
  usual: Join | 'recorded';
  soon: boolean;
  /** When it starts, on the clock. */
  at: number;
  /** Undefined when it only starts once the song before has run out. */
  join?: Join | 'recorded';
  made?: Made;
  /** The least time it is lined up ahead. */
  least: number;
}

/** A song on its way out. */
interface Leaving {
  voice: Voice;
  until: number;
  release(): void;
}

const onSample = (time: number) => Math.round(time * RATE) / RATE;
const isReady = (made?: Made) => Boolean(made?.lead ?? made?.prepared);
const isFor = ({ row }: Made, { key, file, start }: Row) => row.key === key && row.file === file && row.start === start;

/** Where moving some seconds ahead or back from a moment ends up, in a song that is left at `end`. */
export const jumpFrom = (from: number, seconds: number, start: number, end: number): number =>
  seconds > 0 ? Math.max(from, Math.min(from + seconds, end - BEFORE_NEXT)) : Math.min(from, Math.max(from + seconds, start));

export class Player {
  /** The song that is on, and the one taking over from it once that can't be changed any more. */
  on?: Row;
  coming?: Row;
  /** Pieces that came too late, for checking. */
  late = 0;
  /** The latest song's sound, and that of the song that is on. */
  private voice?: Voice;
  private heard?: Voice;
  private leaving: Leaving[] = [];
  /** When the song taking over counts as the one that is on. */
  private turnAt = 0;
  private next?: Next;
  private made?: Made;
  /** The plain start of the next song, in case the change-over isn't ready in time. */
  private spare?: Made;
  private soon = false;
  private tries = 0;
  /** When the music stops, once that is certain. */
  private ending?: number;
  private starting = 0;
  /** Where in the song that is on it is about to move to. */
  private jumping?: { to: number };

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly out: AudioNode,
    private readonly sounds: Sounds,
    private readonly host: Host,
  ) {}

  /** Starts with a song, from a moment in its file. False if it can't be played. */
  async start(row: Row, from = row.start): Promise<boolean> {
    const start = ++this.starting;
    let lead: Lead;
    try {
      lead = await fetchLead(this.sounds, row.file, from);
    } catch (error) {
      console.error(error);
      this.host.failed(row.file);
      return false;
    }
    if (start !== this.starting) {
      lead.stream.close();
      return true;
    }
    this.stop();
    this.startPlain(row, lead, this.ctx.currentTime + 0.1);
    this.heard = this.voice;
    this.on = row;
    this.host.changed();
    return true;
  }

  stop(): void {
    this.starting++;
    if (this.voice) this.leaving.push({ voice: this.voice, until: 0, release() {} });
    for (const { voice, release } of this.leaving.splice(0)) {
      voice.stop(this.ctx.currentTime);
      release();
      voice.release();
    }
    this.voice = this.heard = this.on = this.coming = this.ending = this.jumping = undefined;
    this.forget();
  }

  /** Goes on to the next song at the next good moment, a few seconds from now. */
  skip(): void {
    if (this.coming || !this.host.next()) return;
    this.soon = true;
    this.tries = 0;
    this.tick();
  }

  /**
   * Moves some seconds ahead in the song that is on, or back if there is a minus before them. It stays within
   * the song, and does nothing while the next one is taking over.
   */
  async jump(seconds: number): Promise<void> {
    const { on } = this;
    if (!on || !this.voice || this.coming) return;
    // Pressing again before it has moved adds up.
    const from = this.jumping?.to ?? this.position;
    const to = jumpFrom(from, seconds, on.start, this.position + this.left);
    if (to === from) return;
    const jump = (this.jumping = { to });
    let lead: Lead | undefined;
    try {
      lead = await fetchLead(this.sounds, on.file, to);
    } catch (error) {
      // It just plays on.
      console.error(error);
    }
    const isLatest = this.jumping === jump;
    if (isLatest) this.jumping = undefined;
    if (!lead) return;
    if (!isLatest || this.coming) return lead.stream.close();

    const at = onSample(this.ctx.currentTime + 0.05);
    const old = this.voice;
    for (const { voice } of this.leaving) voice.fadeOut(at, at + SOFTEN);
    old.fadeOut(at, at + SOFTEN);
    this.leaving.push({ voice: old, until: at + SOFTEN, release() {} });
    this.ending = undefined;
    this.startPlain(on, lead, at);
    this.heard = this.voice;
    // The next song comes in at another time now. What has been made for it can stay.
    this.next = undefined;
    this.tick();
    this.host.changed();
  }

  get isSkipping(): boolean {
    return this.soon;
  }

  /** Whether the next song's sound is lined up. */
  get nextReady(): boolean {
    return this.next !== undefined && (this.next.join === 'recorded' || isReady(this.next.made));
  }

  /** The change-over that is coming, as it will really be played. */
  get nextJoin(): { row: Row; join: Join | 'recorded' } | undefined {
    return this.next?.join && { row: this.next.row, join: this.next.join };
  }

  /** Which moment of the file is heard now. */
  get position(): number {
    return this.heard?.position(this.ctx.currentTime) ?? 0;
  }

  /** Seconds until the next change-over starts, or else until the music stops. */
  get left(): number {
    if (!this.voice || !this.on) return 0;
    const now = this.ctx.currentTime;
    if (this.coming) return Math.max(0, this.turnAt - now);
    return Math.max(0, (this.next?.at ?? this.ending ?? this.voice.timeOf(this.endOf(this.on))) - now);
  }

  /** When the songs on their way out are gone. */
  private get clearFrom(): number {
    return Math.max(0, ...this.leaving.map(({ until }) => until));
  }

  /** Where the song's sound stops, whatever was picked. */
  private limit(voice: Voice): number {
    return voice.failed ? Math.min(voice.reached, this.host.duration(voice.file)) : this.host.duration(voice.file);
  }

  private endOf(row: Row): number {
    return Math.min(row.end, this.limit(this.voice!));
  }

  tick(): void {
    const now = this.ctx.currentTime;
    for (const { voice } of this.leaving) voice.pump();
    this.voice?.pump();
    if (this.coming && now >= this.turnAt) {
      this.on = this.coming;
      this.heard = this.voice;
      this.coming = undefined;
      this.host.changed();
    }
    for (const gone of this.leaving.filter(({ until }) => now >= until + 0.1)) {
      this.leaving.splice(this.leaving.indexOf(gone), 1);
      this.late += gone.voice.late;
      gone.release();
      gone.voice.release();
    }
    if (!this.voice || !this.on || this.coming) return;
    if (this.voice.failed) this.soon = true;

    const row = this.host.next();
    if (!row) {
      this.soon = false;
      this.forget();
      return this.windDown(now);
    }
    const next = this.lineUp(row, now);
    if (now < next.at - LOCK) return;
    if (next.join === 'recorded') this.carryOn(next);
    else if (isReady(next.made)) this.commit(next);
  }

  /** Works out when and how the next song comes in. What is known already stays, unless something has changed. */
  private lineUp(row: Row, now: number): Next {
    const [voice, on, old] = [this.voice!, this.on!, this.next];
    const usual = this.host.join(on, row);
    const same = old && old.row.key === row.key && old.row.start === row.start && old.usual === usual && old.soon === this.soon;
    if (same && (old.join === 'recorded' || old.at >= now + (isReady(old.made) ? old.least / 4 : old.least))) {
      // Its tags may have changed.
      old.row = row;
      return old;
    }
    if (same) this.tries++;
    else this.tries = 0;

    const next = { row, usual, soon: this.soon, least: SOONEST };
    /** The song before is all but over, so the next just starts, with whatever is there. */
    const justStart = (over: number) => {
      const spare = this.makeSpare(row);
      const made = !isReady(spare) && this.made?.lead && isFor(this.made, row) ? this.made : spare;
      return this.keep({ ...next, at: onSample(Math.max(over, now + AT_ONCE)), made, least: AT_ONCE });
    };
    if (this.ending !== undefined) return justStart(this.ending);
    if (usual === 'recorded' && !this.soon) {
      this.dropMade();
      return this.keep({ ...next, at: voice.timeOf(row.start), join: 'recorded' });
    }

    const free = Math.max(now + (isReady(this.made) ? SOONEST : GET_READY), this.clearFrom + 0.1);
    const end = this.endOf(on);
    let earliest = voice.position(free);
    let unsteady = this.tries >= TRIES;
    if (voice.steadyFrom > free) {
      const steady = voice.steadyFrom < Infinity ? voice.position(voice.steadyFrom) : Infinity;
      if (!this.soon && steady + ROOM < end) earliest = steady;
      else unsteady = true;
    }
    let join = usual as Join;
    if (usual === 'recorded' || this.soon || unsteady || usual.leave < earliest || usual.leave > end) {
      // With too little left of what was picked, a bit more of the file has to do.
      const more = Math.max(end, Math.min(this.limit(voice), earliest + EXTRA));
      const from = { ...on, end: end - earliest < EXTRA ? more : end };
      join = this.host.plan(from, row, { earliest, soon: this.soon, unsteady });
    }
    const at = onSample(voice.timeOf(join.leave));
    if (at < free - 0.05) return justStart(voice.timeOf(end));
    const made = join.stretched ? this.prepare(row, join) : this.lead(row, join.start);
    if (!isReady(made) && voice.timeOf(end) - now < HURRY) this.makeSpare(row);
    return this.keep({ ...next, at, join, made });
  }

  private keep(next: Next): Next {
    this.next = next;
    this.host.changed();
    return next;
  }

  /** The next song is the same recording going on, so there is nothing to do but count it as on. */
  private carryOn({ row, at }: Next): void {
    this.coming = row;
    this.turnAt = at;
    this.dropSpare();
    this.taken(row);
  }

  private commit({ row, at, join, made }: Next): void {
    const { ctx, out, sounds, host } = this;
    const from = this.voice!;
    if (!join || join === 'recorded') {
      if (this.ending === undefined) from.stop(at);
      this.leaving.push({ voice: from, until: at, release() {} });
      this.turnAt = at;
      this.startPlain(row, made!.lead!, at);
    } else {
      const { overlap, bars, curve, startB, joinsOriginal } = join.plan;
      const voice = new Voice(ctx, out, sounds, row.file, host.duration(row.file), host.gain(row.file));
      if (made!.lead) voice.play(at, made!.lead);
      else voice.playPrepared(at, made!.prepared!, startB, curve, joinsOriginal);
      const echoes = crossOver(ctx, out, from.strip, voice.strip, join.style, { mixAt: at, overlap, bars });
      from.stop(at + overlap);
      this.leaving.push({ voice: from, until: at + overlap, release: () => echoes.release() });
      this.turnAt = join.style === 'cut' || join.style === 'echo' ? at : at + overlap / 2;
      this.voice = voice;
    }
    // Its sound belongs to the voice now.
    if (this.made === made) this.made = undefined;
    if (this.spare === made) this.spare = undefined;
    this.dropMade();
    this.dropSpare();
    this.coming = row;
    this.ending = undefined;
    this.voice!.pump();
    this.taken(row);
  }

  private taken(row: Row): void {
    this.soon = false;
    this.tries = 0;
    this.next = undefined;
    this.host.took(row);
  }

  /** Starts a song by itself. */
  private startPlain(row: Row, lead: Lead, at: number): void {
    const { ctx, out, sounds, host } = this;
    const gain = host.gain(row.file);
    this.voice = new Voice(ctx, out, sounds, row.file, host.duration(row.file), gain);
    this.voice.play(at, lead);
    // From the middle of a song, a sudden start would click.
    this.voice.strip.volume.value = 0;
    this.voice.strip.volume.setValueAtTime(0, at);
    this.voice.strip.volume.linearRampToValueAtTime(gain, at + SOFTEN);
    this.voice.pump();
  }

  /** With nothing after it, a picked part fades out, and a whole song plays to its end. */
  private windDown(now: number): void {
    const [voice, row] = [this.voice!, this.on!];
    if (this.ending === undefined) {
      const end = voice.timeOf(this.endOf(row));
      if (now < end - LOCK) return;
      this.ending = Math.max(end, now);
      const from = Math.max(this.ending - FADE_OUT, now, this.clearFrom);
      if (row.end < this.limit(voice) - 1 && from < this.ending) {
        voice.strip.volume.setValueAtTime(voice.strip.gain, from);
        voice.strip.volume.linearRampToValueAtTime(0, this.ending);
      }
      voice.stop(this.ending);
    }
    if (now < this.ending) return;
    this.stop();
    this.host.changed();
  }

  /** Fetches the start of a song that keeps its own speed. */
  private lead(row: Row, start: number): Made {
    return this.make(`${row.file}@${start}`, row, async (made) => {
      const lead = await fetchLead(this.sounds, row.file, start);
      if (made.dropped) lead.stream.close();
      else made.lead = lead;
    });
  }

  /** Prepares the start of a song that comes in at another speed. */
  private prepare(row: Row, { plan }: Join): Made {
    const { startB, curve, renderSeconds } = plan;
    return this.make(`${row.file}@${startB} ${JSON.stringify(curve)} ${renderSeconds}`, row, async (made) => {
      const first = Math.max(0, Math.floor((startB - MARGIN) * RATE));
      const last = Math.ceil((startB + positionAt(curve, renderSeconds) + MARGIN) * RATE);
      const sound = bufferOf(await this.sounds.read(row.file, first, last));
      if (!made.dropped) made.prepared = await prepareIncoming(sound, { ...plan, startB: startB - first / RATE });
    });
  }

  /** The same from where it was picked to start, kept beside whatever else is tried. */
  private makeSpare(row: Row): Made {
    if (this.spare && isFor(this.spare, row)) return this.spare;
    this.dropSpare();
    return (this.spare = this.work({ key: '', row, dropped: false }, async (made) => {
      const lead = await fetchLead(this.sounds, row.file, row.start);
      if (made.dropped) lead.stream.close();
      else made.lead = lead;
    }));
  }

  private make(key: string, row: Row, work: (made: Made) => Promise<void>): Made {
    if (this.made?.key === key) return this.made;
    this.dropMade();
    return (this.made = this.work({ key, row, dropped: false }, work));
  }

  private work(made: Made, work: (made: Made) => Promise<void>): Made {
    work(made).then(
      () => !made.dropped && this.host.changed(),
      (error) => {
        if (made.dropped) return;
        console.error(error);
        this.forget();
        this.host.failed(made.row.file);
      },
    );
    return made;
  }

  private dropMade(): void {
    if (!this.made) return;
    this.made.dropped = true;
    this.made.lead?.stream.close();
    this.made = undefined;
  }

  private dropSpare(): void {
    if (!this.spare) return;
    this.spare.dropped = true;
    this.spare.lead?.stream.close();
    this.spare = undefined;
  }

  private forget(): void {
    this.next = undefined;
    this.dropMade();
    this.dropSpare();
  }
}
