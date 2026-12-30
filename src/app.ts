/** Everything the screens show, and everything that can be done to it. */
import { Library } from './library/library';
import * as db from './library/db';
import { edit, undo, type History } from './night/history';
import { EMPTY, load, played, type Entry, type Night, type Row, type Size, type Song, type Tags } from './night/night';
import { guessSize } from './night/size';
import { Outline, type Step } from './player/outline';

export interface LineUp extends Pick<Night, 'queue' | 'blocks' | 'choices'> {
  id: string;
  name: string;
  /** When it was saved, in milliseconds. */
  at: number;
}

export class App {
  readonly library = new Library(() => this.changed());
  readonly outline = new Outline((file) => this.library.looks.get(file));
  lineUps: LineUp[] = [];
  /** Something to tell the host, until it is dismissed or replaced. */
  message = '';
  private history: History = { night: EMPTY, past: [] };
  /** Songs that have been played tonight, or are playing. They never come back by undoing. */
  private readonly gone = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private saving = false;
  private unsaved = false;

  get night(): Night {
    return this.history.night;
  }

  /** What the last edit was, if it can be undone. */
  get undoable(): string | undefined {
    return this.history.past.at(-1)?.done;
  }

  async start(): Promise<void> {
    const [night, lineUps] = await Promise.all([db.read<Night>('saved', 'night'), db.read<LineUp[]>('saved', 'lineups')]);
    if (night) this.history = { night: { ...EMPTY, ...night }, past: [] };
    this.lineUps = lineUps ?? [];
    this.changed();
    await this.library.restore();
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  changed(): void {
    for (const listener of this.listeners) listener();
  }

  say(message: string): void {
    this.message = message;
    this.changed();
  }

  /** `done` says what the edit was, as in "Undo: `done`". */
  edit(done: string, change: (night: Night) => Night): void {
    this.history = edit(this.history, done, change(this.night));
    this.message = '';
    this.save();
    this.changed();
  }

  undo(): void {
    this.history = undo(this.history, this.gone);
    this.message = '';
    this.save();
    this.changed();
  }

  /** Takes a song off the queue because it is being played. */
  took(key: string): void {
    this.gone.add(key);
    this.history = { ...this.history, night: played(this.night, this.gone) };
    this.save();
    this.changed();
  }

  get played(): ReadonlySet<string> {
    return this.gone;
  }

  /** Everything there is to choose from: saved parts first, then whole files, each with its tags. */
  get catalog(): Entry[] {
    const { parts, tags } = this.night;
    const whole = this.library.entries().map((entry) => ({ ...entry, songs: [{ ...entry.songs[0], ...tags[entry.id] }] }));
    whole.sort((a, b) => a.title.localeCompare(b.title));
    return [...parts, ...whole];
  }

  tagsOf({ songs }: Entry): Tags {
    const same = <K extends keyof Tags>(name: K) => (songs.every((song) => song[name] === songs[0][name]) ? songs[0][name] : undefined);
    return { size: same('size'), kind: same('kind') };
  }

  saveLineUp(name: string): void {
    const { queue, blocks, choices } = this.night;
    const same = this.lineUps.find((lineUp) => lineUp.name === name);
    const lineUp = { id: same?.id ?? crypto.randomUUID(), name, at: Date.now(), queue, blocks, choices };
    this.lineUps = [lineUp, ...this.lineUps.filter((other) => other !== same)];
    this.saveLineUps(`Saved “${name}”`);
  }

  loadLineUp(lineUp: LineUp): void {
    this.edit(`loading “${lineUp.name}”`, (night) => load(night, lineUp));
  }

  deleteLineUp(id: string): void {
    this.lineUps = this.lineUps.filter((lineUp) => lineUp.id !== id);
    this.saveLineUps('');
  }

  private saveLineUps(done: string): void {
    db.write('saved', 'lineups', this.lineUps).then(
      () => this.say(done),
      () => this.say("Couldn't save. This computer may be out of space."),
    );
  }

  /** Saves at once, because a page being closed doesn't wait. Edits made meanwhile are saved right after. */
  private save(): void {
    this.unsaved = true;
    if (this.saving) return;
    this.saving = true;
    const next = async () => {
      while (this.unsaved) {
        this.unsaved = false;
        await db.write('saved', 'night', this.night);
      }
    };
    next()
      .catch(() => this.say("Couldn't save. This computer may be out of space."))
      .finally(() => (this.saving = false));
  }

  /** The song that is on, if any. */
  get playing(): Row | undefined {
    return undefined;
  }

  /** Whether music is coming out. */
  get isOn(): boolean {
    return false;
  }

  /** Whether the next change-over is all set. */
  get nextReady(): boolean {
    return false;
  }

  steps(): Step[] {
    return this.outline.steps(this.night, this.playing);
  }

  /** How long the music lasts from now on, in seconds. */
  secondsLeft(steps: Step[]): number {
    return steps.reduce((sum, { seconds }) => sum + seconds, 0);
  }

  /** How big a song is: as tagged, or else as guessed from its sound. */
  sizeOf(song: Song): { size?: Size; guessed: boolean } {
    if (song.size) return { size: song.size, guessed: false };
    return { size: guessSize(this.library.looks.get(song.file), song), guessed: true };
  }

  /** The tags to show for a catalog entry. A part with several songs shows the size that most of its time has. */
  look(entry: Entry): Tags & { guessed: boolean } {
    const { size, kind } = this.tagsOf(entry);
    if (size) return { size, kind, guessed: false };
    const { songs } = entry;
    return { ...this.sizeOf({ ...songs[0], end: songs.at(-1)!.end }), kind };
  }

  /** What is wrong with a song in the queue, if anything. */
  problemOf({ file }: Song): string | undefined {
    const known = this.library.files.get(file);
    if (!known || known.problem === 'missing') return this.library.locked ? undefined : 'can’t find this file';
    return known.problem === 'unreadable' ? 'can’t play this file' : undefined;
  }

  /** Lets the host choose a folder of music, or files where the browser has no folder chooser. */
  async addFolder(): Promise<void> {
    if (!window.showDirectoryPicker) return this.askForFiles(true);
    const folder = await window.showDirectoryPicker({ mode: 'read', startIn: 'downloads' }).catch(notChosen);
    if (folder) await this.library.addFolders([folder]);
  }

  async addFiles(): Promise<void> {
    if (!window.showOpenFilePicker) return this.askForFiles(false);
    const files = await window.showOpenFilePicker({ multiple: true, startIn: 'downloads' }).catch(notChosen);
    if (files) await this.library.addFolders(files);
  }

  private askForFiles(folder: boolean): void {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, webkitdirectory: folder });
    input.addEventListener('change', () => void this.library.addFiles([...(input.files ?? [])]));
    input.click();
  }

  async unlock(): Promise<void> {
    await this.library.unlock().catch(notChosen);
  }

  /** The title of the row's file, for telling where a piece is from. */
  fileTitle({ file }: Pick<Row, 'file'>): string {
    return this.library.files.get(file)?.title ?? 'a missing file';
  }
}

/** Closing a chooser without choosing isn't a failure. */
function notChosen(error: unknown): undefined {
  if (!(error instanceof DOMException && ['AbortError', 'SecurityError'].includes(error.name))) throw error;
  return undefined;
}
