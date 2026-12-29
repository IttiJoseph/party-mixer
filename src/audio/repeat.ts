import type { MixPlan } from './plan';
import { scheduleMix, type Track } from './play';
import type { Prepared } from './prepare';

export const REPEAT_SECONDS = 30 * 60;
/** An excerpt runs from this long before its blend to this long after its glide. */
const PADDING = 10;
const FADE = 1;
/** An excerpt is scheduled once it is due to start within this long. */
const AHEAD = 30;

/** One blend, ready to be played. */
export interface Direction {
  a: Track;
  b: Track;
  plan: MixPlan;
  prepared: Prepared;
}

/** One scheduled excerpt. Times are on the audio clock, in seconds. */
export interface Excerpt {
  /** Which of the directions it plays. */
  direction: number;
  startsAt: number;
  mixAt: number;
  endsAt: number;
}

/**
 * Plays excerpts of the blends back to back, taking the directions in turn,
 * until `seconds` after `when`. Call `tick` often: it schedules each excerpt
 * well before the one before it ends.
 */
export class Repeat {
  #ctx: BaseAudioContext;
  #out: AudioNode;
  #directions: Direction[];
  #deadline: number;
  #next: number;
  #turn = 0;
  #scheduled: (Excerpt & { release(): void; stop(): void })[] = [];

  constructor(
    ctx: BaseAudioContext,
    out: AudioNode,
    directions: Direction[],
    when: number,
    seconds = REPEAT_SECONDS,
  ) {
    this.#ctx = ctx;
    this.#out = out;
    this.#directions = directions;
    this.#next = when;
    this.#deadline = when + seconds;
    this.tick();
  }

  /** The excerpts playing or still to come, earliest first. Empty once it has all ended. */
  get excerpts(): readonly Excerpt[] {
    return this.#scheduled;
  }

  tick(): void {
    const now = this.#ctx.currentTime;
    while (this.#scheduled.length > 0 && this.#scheduled[0].endsAt <= now) this.#scheduled.shift()!.release();
    // Too little time left to fade in and out again is left as quiet.
    while (this.#next < now + AHEAD && this.#deadline - Math.max(this.#next, now) >= 2 * FADE) {
      // A sleeping computer can leave the next start behind the clock.
      this.#schedule(Math.max(this.#next, now));
    }
  }

  stop(): void {
    for (const excerpt of this.#scheduled) {
      excerpt.stop();
      excerpt.release();
    }
    this.#scheduled = [];
    this.#deadline = this.#next;
  }

  #schedule(startsAt: number): void {
    const direction = this.#turn++ % this.#directions.length;
    const { a, b, plan, prepared } = this.#directions[direction];
    const fade = new GainNode(this.#ctx, { gain: 0 });
    fade.connect(this.#out);
    const leadIn = Math.min(PADDING, plan.leaveA);
    const mix = scheduleMix(this.#ctx, fade, a, b, plan, prepared, { when: startsAt, leadIn });
    const endsAt = Math.min(mix.mixAt + plan.curve.hold + plan.curve.glide + PADDING, mix.endsAt, this.#deadline);

    fade.gain.setValueAtTime(0, startsAt);
    fade.gain.linearRampToValueAtTime(1, startsAt + FADE);
    fade.gain.setValueAtTime(1, endsAt - FADE);
    fade.gain.linearRampToValueAtTime(0, endsAt);
    mix.stop(endsAt);

    this.#next = endsAt;
    this.#scheduled.push({
      direction,
      startsAt,
      mixAt: mix.mixAt,
      endsAt,
      stop: () => mix.stop(),
      release: () => fade.disconnect(),
    });
  }
}
