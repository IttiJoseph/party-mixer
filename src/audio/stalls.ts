/** Audio may drift this far behind the clock between two samples before it counts, in seconds. */
const TOLERANCE = 0.03;

/**
 * Counts interruptions in playback. Feed it the wall clock and the audio clock
 * together at regular intervals: audio that falls behind has stopped for a while.
 */
export class StallCounter {
  #last: { wallMs: number; audioSeconds: number } | undefined;
  #count = 0;

  get count(): number {
    return this.#count;
  }

  sample(wallMs: number, audioSeconds: number): void {
    if (this.#last) {
      const behind = (wallMs - this.#last.wallMs) / 1000 - (audioSeconds - this.#last.audioSeconds);
      if (behind > TOLERANCE) this.#count++;
    }
    this.#last = { wallMs, audioSeconds };
  }
}

/**
 * The part of Chrome's `AudioContext.playbackStats` used here. An underrun is a
 * moment when the speakers wanted audio that wasn't ready. Durations are in
 * seconds. Chrome updates the values in place, about once a second.
 */
export interface PlaybackStats {
  readonly underrunEvents: number;
  readonly underrunDuration: number;
}

/**
 * Counts interruptions from Chrome's own record of lost audio, starting from
 * the statistics given. Unlike `StallCounter`, it also sees dropouts so short
 * that the audio clock has caught up by the next sample.
 */
export class UnderrunCounter {
  #before: number;
  #events: number;
  #lost = 0;
  #count = 0;
  #interrupted = false;

  constructor(stats: PlaybackStats) {
    this.#before = stats.underrunDuration;
    this.#events = stats.underrunEvents;
  }

  /** One dropout makes several underruns, so those in the same or adjacent samples count once. */
  get count(): number {
    return this.#count;
  }

  get lostSeconds(): number {
    return this.#lost;
  }

  sample({ underrunEvents, underrunDuration }: PlaybackStats): void {
    const more = underrunEvents > this.#events;
    if (more && !this.#interrupted) this.#count++;
    this.#interrupted = more;
    this.#events = underrunEvents;
    this.#lost = underrunDuration - this.#before;
  }
}
