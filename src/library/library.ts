/** The host's music: which files there are, how to open them, and what is known about each. Files are only ever read. */
import type { Look } from '../media/look';
import { Media } from '../media/media';
import type { Entry } from '../night/night';
import * as db from './db';

const SOUND = /\.(mp3|m4a|aac|mp4|m4v|mov|wav|flac|ogg|opus|webm|mkv)$/i;
const NOTES = /\.(txt|md|csv|tsv|json|cue)$/i;
/** Goes up when files need listening to again, because more is noted about them. */
const LOOKS = 'v1:';
/** Folders inside folders are followed this far down. */
const DEEPEST = 6;

export interface FileInfo {
  id: string;
  name: string;
  title: string;
  artist?: string;
  /** In seconds. Undefined until the file has been opened. */
  duration?: number;
  /** Why it can't be used, if so. */
  problem?: 'missing' | 'unreadable';
}

type Place = FileSystemFileHandle | File;
type Folder = FileSystemDirectoryHandle | FileSystemFileHandle;

export const idOf = ({ name, size }: File): string => `${size}-${name}`;

/** A file's name without its ending, a track number such as "06." or a leading "Set - ". */
export function titleOf(name: string): string {
  return name
    .replace(/\.[^.]*$/, '')
    .replaceAll('｜', '|')
    .replace(/^(\d{1,2}\.|0\d) +(?=.)/, '')
    .replace(/^set\s*[-–]\s*(?=.)/i, '')
    .replaceAll('_', ' ')
    .trim();
}

export class Library {
  readonly files = new Map<string, FileInfo>();
  readonly looks = new Map<string, Look>();
  /** Text files found next to the music, which may hold track lists. */
  readonly notes = new Map<string, Place>();
  /** How far listening is, for files being listened to. */
  readonly progress = new Map<string, number>();
  readonly media: Media;
  folders: Folder[] = [];
  /** The browser wants a click before it opens the folders again. */
  locked = false;
  /** The folders are being gone through, so a file that isn't there may still turn up. */
  private scanning = false;
  private readonly places = new Map<string, Place>();
  private readonly listening = new Set<string>();
  /** Those waiting for a file that isn't open to the app yet. */
  private waiting: (() => void)[] = [];

  constructor(private readonly changed: () => void) {
    this.media = new Media((id) => this.open(id));
  }

  /** Brings back what was known last time, calls `known`, and opens the folders if the browser lets it. */
  async restore(known: () => void): Promise<void> {
    const [files, folders, looks] = await Promise.all([
      db.read<FileInfo[]>('saved', 'files'),
      db.read<Folder[]>('saved', 'folders'),
      db.readAll<Look>('looks'),
    ]);
    for (const file of files ?? []) this.files.set(file.id, file);
    for (const [key, look] of looks) if (key.startsWith(LOOKS)) this.looks.set(key.slice(LOOKS.length), look);
    this.folders = folders ?? [];
    const allowed = await Promise.all(this.folders.map((folder) => folder.queryPermission({ mode: 'read' })));
    this.locked = allowed.some((state) => state !== 'granted');
    known();
    if (!this.locked) await this.rescan();
  }

  /** Asks for the folders again. Only works right after a click. */
  async unlock(): Promise<void> {
    for (const folder of this.folders) {
      if ((await folder.queryPermission({ mode: 'read' })) === 'granted') continue;
      if ((await folder.requestPermission({ mode: 'read' })) !== 'granted') return;
    }
    this.locked = false;
    this.changed();
    await this.rescan();
  }

  async addFolders(folders: Folder[]): Promise<boolean> {
    for (const folder of folders) {
      const known = await Promise.all(this.folders.map((other) => other.isSameEntry(folder)));
      if (!known.includes(true)) this.folders = [...this.folders, folder];
    }
    this.save();
    // Even if they were known, to pick up new songs.
    return this.scan(folders);
  }

  /** Files that came without a lasting way to open them. They have to be added again after a reload. */
  async addFiles(files: File[]): Promise<void> {
    await this.take(files.map((file) => ({ file, place: file })));
  }

  async rescan(): Promise<void> {
    this.scanning = true;
    const found = await this.scan(this.folders);
    this.scanning = false;
    this.wake();
    if (!found) return;
    for (const file of this.files.values()) {
      if (!this.places.has(file.id)) this.note(file.id, { problem: 'missing' });
    }
    this.save();
    this.changed();
  }

  /** The file itself. Waits if the folders have yet to be opened. */
  private async open(id: string): Promise<File> {
    while (this.locked || (this.scanning && !this.places.has(id))) await new Promise<void>((done) => this.waiting.push(done));
    const place = this.places.get(id);
    if (!place) throw new Error('The file is missing');
    return place instanceof File ? place : place.getFile();
  }

  /** What a text file next to the music says. */
  async readNote(name: string): Promise<string> {
    const place = this.notes.get(name);
    if (!place) return '';
    return (place instanceof File ? place : await place.getFile()).text();
  }

  isOpen(id: string): boolean {
    return !this.locked && this.places.has(id);
  }

  /** Goes through folders for music. False if one couldn't be read. */
  private async scan(folders: Folder[]): Promise<boolean> {
    let fine = true;
    for (const folder of folders) {
      try {
        const found: { file: File; place: Place }[] = [];
        for await (const handle of walk(folder)) {
          if (NOTES.test(handle.name)) this.notes.set(handle.name, handle);
          else if (SOUND.test(handle.name)) {
            // One that can't be opened, or is gone by now, mustn't keep the others out.
            const file = await handle.getFile().catch((error: unknown) => console.error(error));
            if (file) found.push({ file, place: handle });
          }
        }
        await this.take(found);
      } catch (error) {
        console.error(error);
        fine = false;
      }
    }
    return fine;
  }

  private async take(found: { file: File; place: Place }[]): Promise<void> {
    for (const { file, place } of found) {
      const id = idOf(file);
      this.places.set(id, place);
      const known = this.files.get(id);
      if (!known) this.files.set(id, { id, name: file.name, title: titleOf(file.name) });
      else if (known.problem) this.note(id, { problem: undefined });
    }
    this.changed();
    const ids = found.map(({ file }) => idOf(file));
    for (const id of ids) {
      if (this.files.get(id)!.duration !== undefined) continue;
      try {
        const { duration, title, artist } = await this.media.facts(id);
        this.note(id, { duration, artist, ...(title && { title: title.replaceAll('｜', '|') }) });
      } catch (error) {
        console.error(error);
        this.note(id, { problem: 'unreadable' });
      }
      this.changed();
    }
    this.save();
    // Songs first: they are quick, and there are more of them.
    const length = (id: string) => this.files.get(id)!.duration ?? 0;
    for (const id of [...ids].sort((a, b) => length(a) - length(b))) this.listen(id);
  }

  private note(id: string, facts: Partial<FileInfo>): void {
    this.files.set(id, { ...this.files.get(id)!, ...facts });
  }

  private listen(id: string): void {
    if (this.looks.has(id) || this.listening.has(id) || this.files.get(id)?.problem) return;
    this.listening.add(id);
    this.media
      .listen(id, (share, look) => {
        this.progress.set(id, share);
        this.partial.set(id, look);
        this.changed();
      })
      .then((look) => {
        this.looks.set(id, look);
        void db.write('looks', LOOKS + id, look).catch(console.error);
      })
      .catch(console.error)
      .finally(() => {
        this.listening.delete(id);
        this.progress.delete(id);
        this.partial.delete(id);
        this.changed();
      });
  }

  /** What is known so far about files still being listened to. */
  readonly partial = new Map<string, Look>();

  /** How many files are still to be listened to. */
  get left(): number {
    return this.listening.size;
  }

  /** Whole files, as songs to choose from. */
  entries(): Entry[] {
    return [...this.files.values()]
      .filter(({ duration, problem }) => duration !== undefined && !problem)
      .map(({ id, title, duration }) => ({ id, title, songs: [{ title, file: id, start: 0, end: duration!, whole: true }] }));
  }

  private save(): void {
    void db.write('saved', 'files', [...this.files.values()]).catch(console.error);
    void db.write('saved', 'folders', this.folders).catch(console.error);
  }

  private wake(): void {
    for (const done of this.waiting.splice(0)) done();
  }
}

async function* walk(folder: Folder, depth = 0): AsyncGenerator<FileSystemFileHandle> {
  if (folder.kind === 'file') return void (yield folder as FileSystemFileHandle);
  for await (const inside of (folder as FileSystemDirectoryHandle).values()) {
    if (inside.name.startsWith('.')) continue;
    if (inside.kind === 'file') yield inside as FileSystemFileHandle;
    else if (depth < DEEPEST) yield* walk(inside as FileSystemDirectoryHandle, depth + 1);
  }
}
