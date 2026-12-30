/** Everything the screens show, and everything that can be done to it. */
import { Library } from './library/library';
import * as db from './library/db';
import { edit, undo, type History } from './night/history';
import { stretchAt } from './media/look';
import { EMPTY, choiceFor, load, played, type Entry, type Night, type Row, type Size, type Song, type Tags } from './night/night';
import { energyOf, guessSize } from './night/size';
import type { Traits } from './night/suggest';
import { planJoin, type Join } from './player/join';
import { Live } from './player/live';
import { jumpFrom } from './player/player';
import { Preview, type Heard } from './player/preview';
import type { Draft } from './night/pieces';
import { Outline, type Step } from './player/outline';

export interface LineUp extends Pick<Night, 'queue' | 'blocks' | 'choices'> {
  id: string;
  name: string;
  /** When it was saved, in milliseconds. */
  at: number;
}

/** What was playing, and where in its file, so that it can go on after a reload. */
interface Held {
  row: Row;
  position: number;
}

/** How long a file that couldn't be read is passed over before it's tried again. */
const SECOND_CHANCE_MS = 10_000;
/** How often what is playing is noted, in milliseconds. */
const NOTE_EVERY_MS = 3000;

export class App {
  readonly library = new Library(() => this.changed());
  readonly outline = new Outline((file) => this.library.looks.get(file));
  lineUps: LineUp[] = [];
  /** Whether what was saved is back. Nothing can be edited before that. */
  isLoaded = false;
  /** What was saved couldn't be read. It is left alone, so that nothing is written over it. */
  isStuck = false;
  /** Parts of sets that were being picked but not saved, by file. */
  readonly drafts = new Map<string, Draft>();
  /** For trying things out while nothing is playing. */
  readonly preview = new Preview(this.library.media, () => this.changed());
  /** Something to tell the host, until it is dismissed or replaced. */
  message = '';
  private history: History = { night: EMPTY, past: [] };
  /** Songs that have been played tonight, or are playing. They never come back by undoing. */
  private readonly gone = new Set<string>();
  private readonly listeners = new Set<() => void>();
  /** Files that turned out not to play. They are passed over until the folders are opened again. */
  /** Files that couldn't be played just now, and how often that happened. */
  private readonly broken = new Map<string, number>();
  private readonly heardToday = new Set<string>();
  private held?: Held;
  private noted = 0;
  private starting = false;
  readonly live = new Live(
    this.library.media,
    {
      next: () => this.night.queue.find((row) => !this.problemOf(row)),
      join: (a, b) => this.outline.between(this.night, a, b),
      plan: (a, b, now) => {
        const { looks } = this.library;
        return planJoin({ song: a, look: looks.get(a.file) }, { song: b, look: looks.get(b.file) }, choiceFor(this.night, a, b), now);
      },
      duration: (file) => this.library.files.get(file)?.duration ?? 0,
      gain: (file) => (this.library.looks.get(file) ?? this.library.partial.get(file))?.gain ?? 1,
      took: ({ key }) => this.took(key),
      failed: (file) => {
        const times = (this.broken.get(file) ?? 0) + 1;
        this.broken.set(file, times);
        this.changed();
        // A disk may only have been asleep, so it gets one more chance.
        if (times === 1) setTimeout(() => this.broken.get(file) === 1 && (this.broken.set(file, 0), this.changed()), SECOND_CHANCE_MS);
      },
      changed: () => this.changed(),
    },
    () => this.noteDown(),
  );

  get night(): Night {
    return this.history.night;
  }

  /** What the last edit was, if it can be undone. */
  get undoable(): string | undefined {
    return this.history.past.at(-1)?.done;
  }

  async start(): Promise<void> {
    try {
      await this.bringBack();
    } catch (error) {
      console.error(error);
      this.isStuck = !this.isLoaded;
      this.say(this.isStuck ? '' : 'Something went wrong while opening your music folders. Reload the page to try again.');
    }
  }

  private async bringBack(): Promise<void> {
    const [night, lineUps, held, drafts] = await Promise.all([
      db.read<Night>('saved', 'night'),
      db.read<LineUp[]>('saved', 'lineups'),
      db.read<Held>('saved', 'position'),
      db.read<[string, Draft][]>('saved', 'drafts'),
    ]);
    if (night) this.history = { night: { ...EMPTY, ...night }, past: [] };
    this.lineUps = lineUps ?? [];
    this.held = held;
    for (const [file, draft] of drafts ?? []) this.drafts.set(file, draft);
    if (held) this.gone.add(held.row.key);
    await this.library.restore(() => {
      this.isLoaded = true;
      this.changed();
    });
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
    const row = this.night.queue.find((song) => song.key === key);
    if (row) this.heardToday.add(`${row.file}@${row.start}`);
    this.gone.add(key);
    // First, or it would be saved nowhere for a moment.
    this.noteDown(true);
    this.history = { ...this.history, night: played(this.night, this.gone) };
    this.save();
    this.changed();
  }

  /** Whether a song was on since the app was opened. */
  hasPlayed({ file, start }: Song): boolean {
    return this.heardToday.has(`${file}@${start}`);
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

  /** Remembers a part being picked, so that it isn't lost by leaving or reloading. */
  keepDraft(file: string, draft: Draft | undefined): void {
    if (draft) this.drafts.set(file, draft);
    else this.drafts.delete(file);
    db.write('saved', 'drafts', [...this.drafts]).catch(console.error);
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

  /** Saves at once, because a page being closed doesn't wait. The browser keeps the saves in order. */
  private save(): void {
    db.write('saved', 'night', this.night).catch(() => this.say("Couldn't save. This computer may be out of space."));
  }

  /** The song that is on, or was when the app was last closed. */
  get playing(): Row | undefined {
    return this.live.player?.on ?? this.held?.row;
  }

  /** The song taking over from it, once that can't be changed any more. */
  get coming(): Row | undefined {
    return this.live.player?.coming;
  }

  /** Whether music is coming out. */
  get isOn(): boolean {
    return this.live.isOn;
  }

  /** Whether the next change-over is all set. */
  get nextReady(): boolean {
    return this.live.player?.nextReady ?? false;
  }

  /** Where in its file the song that is on is, in seconds. */
  get position(): number {
    return this.live.player?.on ? this.live.player.position : (this.held?.position ?? 0);
  }

  /** Starts the music, or goes on where it was. */
  async play(): Promise<void> {
    if (this.starting) return;
    this.starting = true;
    this.message = '';
    this.broken.clear();
    this.preview.stop();
    try {
      if (this.live.player?.on) return this.live.resume();
      if (this.library.locked) await this.unlock();
      if (this.library.locked) return this.say('The browser needs your OK to open the music folders.');
      if (this.held) {
        const { row, position } = this.held;
        this.held = undefined;
        if (!this.problemOf(row) && (await this.live.start(row, position))) return this.noteDown(true);
      }
      for (let row = this.firstPlayable(); row; row = this.firstPlayable()) {
        if (!(await this.live.start(row))) continue;
        this.took(row.key);
        return this.noteDown(true);
      }
      this.say('There is nothing up next that can be played.');
    } finally {
      this.starting = false;
      this.changed();
    }
  }

  pause(): void {
    this.live.pause();
    this.noteDown(true);
  }

  /** Moves some seconds ahead in the song that is on, or back if there is a minus before them. */
  async jump(seconds: number): Promise<void> {
    const { player } = this.live;
    if (player?.on) await player.jump(seconds);
    else if (this.held) {
      const { row, position } = this.held;
      this.held = { row, position: jumpFrom(position, seconds, row.start, row.start + this.steps()[0].seconds) };
      this.changed();
    }
    this.noteDown(true);
  }

  private firstPlayable(): Row | undefined {
    return this.night.queue.find((row) => !this.problemOf(row));
  }

  /** Remembers what is playing, for after a reload. */
  private noteDown(now = false): void {
    if (!now && this.live.isOn && Date.now() - this.noted < NOTE_EVERY_MS) return;
    this.noted = Date.now();
    const { player } = this.live;
    const held = player?.on ? { row: player.on, position: player.position } : this.held;
    // During a change-over, the song coming in is what to go on with.
    const saved = player?.coming ? { row: player.coming, position: player.coming.start } : held;
    db.write('saved', 'position', saved).catch(console.error);
  }

  /** The change-over between two songs, as it will be played. */
  joinOf(a: Row, b: Row): Join | 'recorded' {
    const real = this.live.player?.nextJoin;
    return real?.row.key === b.key && this.playing?.key === a.key ? real.join : this.outline.between(this.night, a, b);
  }

  /** What is needed to try a file out. */
  heard(file: string): Heard {
    const look = this.library.looks.get(file) ?? this.library.partial.get(file);
    return { file, duration: this.library.files.get(file)?.duration ?? 0, gain: look?.gain ?? 1 };
  }

  steps(): Step[] {
    const playing = [this.playing, this.coming].filter((row) => row !== undefined);
    return this.outline.steps(this.night, playing, this.live.player?.nextJoin);
  }

  /** How long the music lasts from now on, in seconds. */
  secondsLeft(steps: Step[]): number {
    const all = steps.reduce((sum, { seconds }) => sum + seconds, 0);
    if (!this.playing) return all;
    const { player } = this.live;
    const now = player?.on ? player.left : Math.max(0, steps[0].row.start + steps[0].seconds - this.position);
    return all - steps[0].seconds + now;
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

  /** What there is to go by when choosing what goes before or after some songs that belong together. */
  traitsOf(songs: Song[]): Traits {
    const [first, last] = [songs[0], songs.at(-1)!];
    const look = this.library.looks.get(first.file);
    const all = { ...first, end: last.end };
    const speed = (time: number) => {
      const stretch = look && stretchAt(look, time);
      return stretch && stretch.confidence > 0 ? stretch.grid.bpm : undefined;
    };
    return { size: this.sizeOf(all).size, energy: energyOf(look, all), kind: first.kind, speedIn: speed(first.start), speedOut: speed(last.end) };
  }

  /** What is wrong with a song in the queue, if anything. */
  problemOf({ file }: Song): string | undefined {
    const known = this.library.files.get(file);
    if (!known || known.problem === 'missing') return this.library.locked ? undefined : 'can’t find this file';
    return known.problem === 'unreadable' || this.broken.get(file) ? 'can’t play this file' : undefined;
  }

  /** Lets the host choose a folder of music, or files where the browser has no folder chooser. */
  async addFolder(): Promise<void> {
    if (!window.showDirectoryPicker) return this.askForFiles(true);
    const folder = await window.showDirectoryPicker({ mode: 'read', startIn: 'downloads' }).catch(notChosen);
    if (folder) await this.add([folder]);
  }

  async addFiles(): Promise<void> {
    if (!window.showOpenFilePicker) return this.askForFiles(false);
    const files = await window.showOpenFilePicker({ multiple: true, startIn: 'downloads' }).catch(notChosen);
    if (files) await this.add(files);
  }

  private async add(folders: Parameters<Library['addFolders']>[0]): Promise<void> {
    this.broken.clear();
    if (!(await this.library.addFolders(folders))) this.say('Not all of that could be read. Try adding it again.');
  }

  private askForFiles(folder: boolean): void {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, webkitdirectory: folder });
    input.addEventListener('change', () => void this.library.addFiles([...(input.files ?? [])]));
    input.click();
  }

  async unlock(): Promise<void> {
    this.broken.clear();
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
