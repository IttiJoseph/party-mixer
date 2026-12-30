/** Reads track lists: lines with a time and a title, the way people write them, and a few file formats. */

export interface Track {
  at: number;
  title: string;
}

const TIME = /(?<![\d:.])(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)(?:[.,]\d+)?(?![\d:])/;

function secondsIn(text: string): number | undefined {
  const found = TIME.exec(text);
  return found ? Number(found[1] ?? 0) * 3600 + Number(found[2]) * 60 + Number(found[3]) : undefined;
}

/** What is left of a line without its number, brackets and dividing marks. */
function titleIn(text: string): string {
  return text
    .replace(/[[(<]\s*[\])>]/g, ' ')
    .replace(/^\s*(?:#?\d{1,3}\s*[.)\]:]\s+|#\d{1,3}\s+)/, ' ')
    .replace(/^[\s\-–—|•*,;:>.]+|[\s\-–—|,;:<]+$/g, '')
    .replace(/^(?:\d{1,3}[.)]\s+)/, '')
    .replace(/^"(.*)"$/, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Each track comes after the one before. A time that goes back is something else, such as a length. */
function inOrder(tracks: Track[]): Track[] {
  const list: Track[] = [];
  for (const track of tracks) if (list.length === 0 || track.at > list.at(-1)!.at) list.push(track);
  return list;
}

/** Cue sheets give each track's title and start on lines of their own. The start counts 75 frames a second. */
function fromCue(text: string): Track[] {
  return text
    .split(/^\s*TRACK\s+\d+/im)
    .slice(1)
    .flatMap((part) => {
      const value = (name: string) => new RegExp(`^\\s*${name}\\s+"?(.*?)"?\\s*$`, 'im').exec(part)?.[1];
      const start = /INDEX\s+01\s+(\d+):(\d\d):(\d\d)/i.exec(part);
      if (!start) return [];
      const title = [value('PERFORMER'), value('TITLE')].filter(Boolean).join(' - ');
      return [{ at: Number(start[1]) * 60 + Number(start[2]) + Number(start[3]) / 75, title }];
    });
}

/** Lists saved by programs: the first list of things that have a time. */
function fromJson(data: unknown): Track[] {
  if (Array.isArray(data)) {
    const tracks = data.flatMap((item): Track[] => {
      if (typeof item === 'string') return fromLines(item);
      if (typeof item !== 'object' || item === null) return [];
      const fields = Object.entries(item as Record<string, unknown>);
      const pick = (names: RegExp) => fields.find(([name, value]) => names.test(name) && value !== null && value !== '')?.[1];
      const time = pick(/^(at|start|start_?(time|seconds)?|time|timestamp|cue|offset|seconds)$/i);
      const at = typeof time === 'number' ? time : typeof time === 'string' ? (secondsIn(time) ?? (/^\d+(\.\d+)?$/.test(time) ? Number(time) : undefined)) : undefined;
      if (at === undefined) return [];
      const [artist, title] = [pick(/^artists?$/i), pick(/^(title|track|name|song)$/i)];
      return [{ at, title: [artist, title].flat().filter((text) => typeof text === 'string').join(' - ') }];
    });
    if (tracks.length > 0) return tracks;
  }
  if (typeof data !== 'object' || data === null) return [];
  for (const inside of Object.values(data)) {
    const tracks = fromJson(inside);
    if (tracks.length > 0) return tracks;
  }
  return [];
}

function fromLines(text: string): Track[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const at = secondsIn(line);
    if (at === undefined) return [];
    // A second time says where the song ends.
    const rest = line.replace(TIME, ' ').replace(/^ *[\-–—>]* *(?:to +)?/, '').replace(new RegExp(`^${TIME.source}`), ' ');
    // In a table, each column is something of its own.
    const divider = line.includes('\t') ? '\t' : new RegExp(`^\\s*"?${TIME.source}"?\\s*,`).test(line) ? ',' : undefined;
    return [{ at, title: divider ? rest.split(divider).map(titleIn).filter(Boolean).join(' - ') : titleIn(rest) }];
  });
}

/** The tracks in a text, in order. Empty if it has no times. */
export function readTracks(text: string): Track[] {
  if (/^\s*INDEX\s+01\s/im.test(text)) return inOrder(fromCue(text));
  if (/^\s*[[{]\s*["{[\]}]/.test(text)) {
    try {
      return inOrder(fromJson(JSON.parse(text)));
    } catch {
      // It only looked like JSON.
    }
  }
  return inOrder(fromLines(text));
}
