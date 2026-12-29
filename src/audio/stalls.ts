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
