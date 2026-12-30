/** The page's side of the workers that read files. */
import type { Look } from './look';
import type { Facts, Stereo } from './reader';
import type { Answer, Ask } from './worker';

type Unsent = Ask extends infer T ? (T extends { id: number } ? Omit<T, 'id'> : never) : never;

class Helper {
  private readonly worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  private readonly waiting = new Map<number, { done(value: unknown): void; fail(error: Error): void; part?(share: number, look: Look): void }>();
  private last = 0;

  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<Answer>) => {
      const waiting = this.waiting.get(data.id);
      if (!waiting) return;
      if (data.ok === 'part') return waiting.part?.(data.share, data.look);
      this.waiting.delete(data.id);
      if (data.ok) waiting.done(data.value);
      else waiting.fail(new Error(data.error));
    };
    this.worker.onerror = (event) => {
      for (const { fail } of this.waiting.values()) fail(new Error(event.message || 'The worker stopped'));
      this.waiting.clear();
    };
  }

  ask<T>(ask: Unsent, part?: (share: number, look: Look) => void): { id: number; answer: Promise<T> } {
    const id = ++this.last;
    const answer = new Promise<T>((done, fail) => this.waiting.set(id, { done: done as (value: unknown) => void, fail, part }));
    this.worker.postMessage({ ...ask, id });
    return { id, answer };
  }

  close(stream: number): void {
    this.worker.postMessage({ op: 'close', stream } satisfies Ask);
  }
}

/** One song's sound, coming in a piece at a time. */
export interface Stream {
  next(): Promise<Stereo>;
  close(): void;
}

/** Where sound comes from. Files go by name, and times are in samples. */
export interface Sounds {
  read(name: string, from: number, to: number): Promise<Stereo>;
  stream(name: string, from: number, size: number): Stream;
}

export class Media implements Sounds {
  /** Only for what is about to be heard, so that it never waits for anything else. */
  private readonly live = new Helper();
  private readonly listeners = Array.from({ length: (navigator.hardwareConcurrency ?? 4) >= 8 ? 2 : 1 }, () => ({ helper: new Helper(), busy: false }));
  private queue: { name: string; start(helper: Helper): Promise<void> }[] = [];

  constructor(private readonly fileOf: (name: string) => Promise<Blob>) {}

  /** Fails if the file can't be played. */
  async facts(name: string): Promise<Facts> {
    return this.live.ask<Facts>({ op: 'facts', name, file: await this.fileOf(name) }).answer;
  }

  async read(name: string, from: number, to: number): Promise<Stereo> {
    return this.live.ask<Stereo>({ op: 'read', name, file: await this.fileOf(name), from, to }).answer;
  }

  stream(name: string, from: number, size: number): Stream {
    let closed = false;
    const opened = this.fileOf(name).then((file) => {
      const { id, answer } = this.live.ask<void>({ op: 'open', name, file, from, size });
      return answer.then(() => id);
    });
    // Whoever asks for the first piece hears of it.
    opened.catch(() => {});
    return {
      next: async () => {
        const stream = await opened;
        if (closed) throw new Error('The stream was closed');
        return this.live.ask<Stereo>({ op: 'next', stream }).answer;
      },
      close: () => {
        if (closed) return;
        closed = true;
        opened.then((stream) => this.live.close(stream), () => {});
      },
    };
  }

  /** Listens through a file once every earlier one is done, unless it is hurried. */
  listen(name: string, part: (share: number, look: Look) => void): Promise<Look> {
    return new Promise((done, fail) => {
      const start = async (helper: Helper) => {
        try {
          done(await helper.ask<Look>({ op: 'listen', name, file: await this.fileOf(name) }, part).answer);
        } catch (error) {
          fail(error as Error);
        }
      };
      this.queue.push({ name, start });
      this.work();
    });
  }

  /** Puts these files first in line. */
  hurry(names: string[]): void {
    const first = names.flatMap((name) => this.queue.filter((job) => job.name === name));
    this.queue = [...first, ...this.queue.filter((job) => !first.includes(job))];
  }

  private work(): void {
    for (const listener of this.listeners) {
      if (listener.busy) continue;
      const job = this.queue.shift();
      if (!job) return;
      listener.busy = true;
      void job.start(listener.helper).then(() => {
        listener.busy = false;
        this.work();
      });
    }
  }
}
