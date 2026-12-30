/** How the whole night will go: how each song hands over to the next, and how long each is heard. */
import type { Look } from '../media/look';
import { choiceFor, followsOn, lengthOf, pairOf, type Night, type Row, type Song } from '../night/night';
import { planJoin, type Join } from './join';

export interface Step {
  row: Row;
  /** How it is come to from the song before. Undefined for a song that nothing comes before. */
  join?: Join | 'recorded';
  /** How long it is heard until the next one takes over, in seconds. */
  seconds: number;
}

/** Plans change-overs, remembering each until something about it changes. */
export class Outline {
  private readonly known = new Map<string, { a?: Look; b?: Look; choice: string; join: Join }>();

  constructor(private readonly lookAt: (file: string) => Look | undefined) {}

  between(night: Night, a: Song, b: Song): Join | 'recorded' {
    if (followsOn(a, b)) return 'recorded';
    const pair = pairOf(a, b);
    const made = choiceFor(night, a, b);
    const now = { a: this.lookAt(a.file), b: this.lookAt(b.file), choice: JSON.stringify(made) };
    const old = this.known.get(pair);
    if (old && old.a === now.a && old.b === now.b && old.choice === now.choice) return old.join;
    const join = planJoin({ song: a, look: now.a }, { song: b, look: now.b }, made);
    this.known.set(pair, { ...now, join });
    return join;
  }

  /**
   * `playing` holds the songs that have left the queue but aren't over. The first song's time counts from its
   * start. `real` is the change-over the player is about to make, which can differ from the usual one.
   */
  steps(night: Night, playing: Row[] = [], real?: { row: Row; join: Join | 'recorded' }): Step[] {
    const rows = [...playing, ...night.queue];
    const steps = rows.map((row, i): Step => {
      const join = i === 0 ? undefined : real?.row.key === row.key ? real.join : this.between(night, rows[i - 1], row);
      return { row, join, seconds: lengthOf(row) };
    });
    steps.forEach((step, i) => {
      const next = steps[i + 1]?.join;
      const from = typeof step.join === 'object' ? step.join.start : step.row.start;
      const to = typeof next === 'object' ? next.leave : step.row.end;
      step.seconds = Math.max(0, to - from);
    });
    return steps;
  }
}
