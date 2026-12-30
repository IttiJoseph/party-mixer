/** Undo. Songs that have been played stay played, however far back it goes. */
import { played, type Night } from './night';

const MOST = 200;

export interface History {
  night: Night;
  /** Older nights, the latest last, each with what was done to it. */
  past: { night: Night; done: string }[];
}

export function edit({ night, past }: History, done: string, next: Night): History {
  if (next === night) return { night, past };
  return { night: next, past: [...past, { night, done }].slice(-MOST) };
}

export function undo(history: History, gone: ReadonlySet<string>): History {
  const last = history.past.at(-1);
  if (!last) return history;
  return { night: played(last.night, gone), past: history.past.slice(0, -1) };
}
