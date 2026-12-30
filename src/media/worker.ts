/** Reads and listens to files away from the page, so that heavy work never holds up the music or the screen. */
import { chaptersOf } from './chapters';
import { listen } from './listen';
import type { Look } from './look';
import { Reader, type Stereo } from './reader';

export type Ask =
  | { op: 'facts'; id: number; name: string; file: Blob }
  | { op: 'read'; id: number; name: string; file: Blob; from: number; to: number }
  | { op: 'open'; id: number; name: string; file: Blob; from: number; size: number }
  | { op: 'next'; id: number; stream: number }
  | { op: 'close'; stream: number }
  | { op: 'listen'; id: number; name: string; file: Blob };

export type Answer =
  | { id: number; ok: true; value?: unknown }
  | { id: number; ok: false; error: string }
  | { id: number; ok: 'part'; share: number; look: Look };

/** Files kept open when nothing is using them, so that the next read is quick. */
const KEPT = 4;

interface Open {
  reader: Promise<Reader>;
  users: number;
}
const open = new Map<string, Open>();
const streams = new Map<number, { name: string; sound: AsyncGenerator<Stereo, void> }>();

function take(name: string, file: Blob): Promise<Reader> {
  const entry = open.get(name) ?? { reader: Reader.open(file), users: 0 };
  // Put last, so that the ones first in line are those not used for longest.
  open.delete(name);
  open.set(name, entry);
  entry.users++;
  return entry.reader;
}

function release(name: string): void {
  const entry = open.get(name);
  if (!entry) return;
  entry.users--;
  // One that failed to open is tried again next time.
  entry.reader.catch(() => entry.users === 0 && open.get(name) === entry && open.delete(name));
  const idle = [...open].filter(([, { users }]) => users === 0);
  for (const [old, { reader }] of idle.slice(0, Math.max(0, idle.length - KEPT))) {
    open.delete(old);
    reader.then((made) => made.close(), () => {});
  }
}

const post = (answer: Answer, sound?: Stereo) => self.postMessage(answer, { transfer: sound ? sound.map(({ buffer }) => buffer) : [] });

async function answer(ask: Ask): Promise<void> {
  if (ask.op === 'close') {
    const stream = streams.get(ask.stream);
    streams.delete(ask.stream);
    await stream?.sound.return();
    if (stream) release(stream.name);
    return;
  }
  const { id } = ask;
  if (ask.op === 'open') {
    const reader = await take(ask.name, ask.file).catch((error) => {
      release(ask.name);
      throw error;
    });
    streams.set(id, { name: ask.name, sound: reader.stream(ask.from, ask.size) });
    return post({ id, ok: true });
  }
  if (ask.op === 'next') {
    const next = await streams.get(ask.stream)?.sound.next();
    if (!next?.value) throw new Error('The stream was closed');
    return post({ id, ok: true, value: next.value }, next.value);
  }
  try {
    const reader = await take(ask.name, ask.file);
    if (ask.op === 'facts') return post({ id, ok: true, value: reader.facts });
    if (ask.op === 'read') {
      const sound = await reader.read(ask.from, ask.to);
      return post({ id, ok: true, value: sound }, sound);
    }
    const chapters = await chaptersOf(ask.file).catch(() => []);
    post({ id, ok: true, value: await listen(reader, chapters, (share, look) => post({ id, ok: 'part', share, look })) });
  } finally {
    release(ask.name);
  }
}

self.onmessage = ({ data }: MessageEvent<Ask>) => {
  answer(data).catch((error: unknown) => {
    if ('id' in data) post({ id: data.id, ok: false, error: String(error) });
  });
};
