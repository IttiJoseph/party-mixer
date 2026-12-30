/** Finds the songs marked inside an MP4 file, where whoever made it marked them. */

const HEAD = 16;
/** The list is never big. More than this, and something else was found. */
const MOST = 1 << 24;

interface Box {
  type: string;
  from: number;
  to: number;
}

const name = (view: DataView, at: number) => String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(at + i)));

/** The parts that a part of the file is made of. */
async function* boxes(file: Blob, from: number, to: number): AsyncGenerator<Box> {
  while (from + 8 <= to) {
    const view = new DataView(await file.slice(from, from + HEAD).arrayBuffer());
    let size = view.getUint32(0);
    let head = 8;
    if (size === 1 && view.byteLength >= 16) {
      size = Number(view.getBigUint64(8));
      head = 16;
    } else if (size === 0) size = to - from;
    if (size < head) return;
    yield { type: name(view, 4), from: from + head, to: Math.min(from + size, to) };
    from += size;
  }
}

async function find(file: Blob, path: string[], from = 0, to = file.size): Promise<Box | undefined> {
  for await (const box of boxes(file, from, to)) {
    if (box.type !== path[0]) continue;
    const found = path.length === 1 ? box : await find(file, path.slice(1), box.from, box.to);
    if (found) return found;
  }
  return undefined;
}

export async function chaptersOf(file: Blob): Promise<{ at: number; title: string }[]> {
  const list = await find(file, ['moov', 'udta', 'chpl']);
  if (!list || list.to - list.from > MOST) return [];
  const view = new DataView(await file.slice(list.from, list.to).arrayBuffer());
  const chapters: { at: number; title: string }[] = [];
  // After the version and some spare room comes a count, and then the start and title of each.
  const count = view.getUint8(8);
  let at = 9;
  for (let i = 0; i < count && at + 9 <= view.byteLength; i++) {
    const start = Number(view.getBigUint64(at)) / 1e7;
    const length = view.getUint8(at + 8);
    const text = new Uint8Array(view.buffer, at + 9, Math.min(length, view.byteLength - at - 9));
    chapters.push({ at: start, title: new TextDecoder().decode(text) });
    at += 9 + length;
  }
  return chapters;
}
