/** One set, or any long file: pick the part to play, cut it into songs, and save or queue it. */
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks';
import type { App } from '../app';
import { SURE } from '../analysis/points';
import { barTime } from '../audio/tempo';
import { jumpPoints } from '../media/look';
import { insert, newKey, savePart, type Entry } from '../night/night';
import { SHORTEST, changeMark, cut, draftOf, isCut, markAll, marksIn, moveStart, songsOf, uncut, type Draft, type Mark } from '../night/pieces';
import { readTracks, tracksAbout, type Track } from '../night/tracks';
import { TagChips, type TagMenuAt } from './bits';
import { drawWave, scaleFor } from './wave';
import { clock, count, howLong } from './words';

/** A handle this many dots from a good place moves onto it. */
const REACH = 9;
/** Pressing C comes a little late, so the cut goes to a sure bar this many seconds around it. */
const NEARBY = 1.2;
/** How much of the start and the end is played, in seconds. */
const TASTE = 12;
/** The smallest part to pick by dragging. Less than this is a click. */
const LEAST = 5;

interface Props {
  app: App;
  entry: Entry;
  openTags(menu: TagMenuAt): void;
  close(): void;
}

type Grip = 'start' | 'end' | 'new' | { cut: number };

export function SetView({ app, entry, openTags, close }: Props) {
  const { file } = entry.songs[0];
  const info = app.library.files.get(file);
  const look = app.library.looks.get(file) ?? app.library.partial.get(file);
  const duration = info?.duration ?? entry.songs.at(-1)!.end;
  const setTitle = info?.title ?? entry.title;
  const saved = app.night.parts.find(({ id }) => id === entry.id);

  const [past, setPast] = useState<(Draft | undefined)[]>([]);
  const [draft, setDraft] = useState<Draft | undefined>(() => (saved ? draftOf(saved) : app.drafts.get(file)));
  const [view, setView] = useState<[number, number]>([0, duration]);
  const [pasting, setPasting] = useState(false);
  const [done, setDone] = useState('');
  const [hover, setHover] = useState<number>();
  /** What was said before the set was opened isn't about it. */
  const told = useRef(app.message);
  const preview = app.preview;
  const position = preview.positions[0];
  const [, redraw] = useReducer((n: number, _: void) => n + 1, 0);
  useEffect(() => {
    if (!preview.isOn) return;
    const timer = setInterval(() => redraw(), 100);
    return () => clearInterval(timer);
  }, [preview.isOn]);

  const change = (next: Draft | undefined, remember = true) => {
    if (next === draft) return;
    typed.current = undefined;
    if (remember) setPast([...past.slice(-100), draft]);
    setDraft(next);
    setDone('');
    if (!saved) app.keepDraft(file, next);
  };
  /** Undoing takes back everything typed in one go, not letter by letter. */
  const typed = useRef<string>(undefined);
  const type = (where: string, next: Draft) => {
    change(next, typed.current !== where);
    typed.current = where;
  };
  /** Another part of the set. It is a new one, unless a saved part was opened to be changed. */
  const another = (start: number, end: number): Draft => ({ ...(saved && { id: saved.id, name: draft?.name }), marks: draft && draft.marks.length > 1 ? draft.marks : [], start, end });
  const back = () => {
    if (past.length === 0) return;
    const before = past.at(-1);
    // Saving isn't undone here, so it stays the part that was saved.
    const next = before && draft?.id && !before.id ? { ...before, id: draft.id } : before;
    setDraft(next);
    if (!saved) app.keepDraft(file, next);
    setPast(past.slice(0, -1));
  };

  const good = useMemo(() => (look ? jumpPoints(look) : []), [look]);
  const bars = useMemo(
    () => (look?.stretches.flatMap(({ grid, sure }) => sure.flatMap((s, i) => (s >= SURE ? [barTime(grid, i + 1)] : []))) ?? []).sort((a, b) => a - b),
    [look],
  );
  const scale = useMemo(() => (look ? scaleFor(look.levels) : 1), [look]);
  const nearest = (list: number[], time: number, reach: number) =>
    list.filter((point) => Math.abs(point - time) <= reach).sort((a, b) => Math.abs(a - time) - Math.abs(b - time))[0];

  const partName = draft?.name?.trim() || (draft ? `${setTitle} · ${clock(draft.start)}–${clock(draft.end)}` : '');
  const isKind = (kind?: string) => kind !== undefined && app.night.kinds.includes(kind);
  const songs = draft ? songsOf(draft, file, partName).map(({ kind, ...song }) => ({ ...song, ...(isKind(kind) && { kind }) })) : [];

  // The close-up follows the picked part, with a little room around it.
  const margin = draft ? Math.max(10, (draft.end - draft.start) * 0.04) : 0;
  const close1: [number, number] = draft ? [Math.max(0, draft.start - margin), Math.min(duration, draft.end + margin)] : [0, duration];
  const held = useRef<[number, number]>(undefined);
  const shown = held.current ?? close1;

  const busy = app.isOn ? 'Pause the music first to listen here.' : undefined;
  const listen = (from: number, to?: number) => {
    if (busy) return;
    preview.play(app.heard(file), Math.max(0, from), to).catch((error: unknown) => {
      console.error(error);
      app.say('This file can’t be played.');
    });
  };

  function cutHere(): void {
    if (position === undefined || !draft) return;
    const at = nearest(good, position, NEARBY) ?? nearest(bars, position, NEARBY) ?? position;
    const next = cut(draft, { at });
    if (next === draft) setDone('There is a cut right there already, or it is too close to the end of the part.');
    else change(next);
  }

  // Keys always act on what is on the screen now.
  const keys = useRef<(event: KeyboardEvent) => void>(() => {});
  keys.current = (event) => {
    if ((event.target as Element).closest('input, textarea') || document.querySelector('[role=dialog]')) return;
    const command = event.metaKey || event.ctrlKey;
    if (command && event.key === 'z' && !event.shiftKey) back();
    else if (command || event.altKey) return;
    else if (event.key.toLowerCase() === 'c') cutHere();
    else if (event.key === ' ' && !(event.target as Element).closest('button')) preview.isOn ? preview.stop() : listen(draft?.start ?? 0);
    else if (event.key === 'Escape') leave();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  useEffect(() => {
    const keyDown = (event: KeyboardEvent) => keys.current(event);
    document.addEventListener('keydown', keyDown, true);
    app.library.media.hurry([file]);
    return () => {
      document.removeEventListener('keydown', keyDown, true);
      preview.stop();
    };
  }, []);

  // Notes next to the music may have the songs of this very set.
  const [noted, setNoted] = useState<{ name: string; tracks: Track[] }>();
  const { notes } = app.library;
  useEffect(() => {
    let isGone = false;
    void (async () => {
      for (const name of notes.keys()) {
        const tracks = await app.library.readNote(name).then((text) => tracksAbout(text, setTitle), () => undefined);
        if (tracks && !isGone) return setNoted({ name, tracks });
      }
    })();
    return () => {
      isGone = true;
    };
  }, [notes.size, setTitle]);

  function cutWith(marks: Mark[]): void {
    const next = markAll(draft!, marks);
    change(next);
    if (!isCut(next)) setDone('None of those songs start inside the part you picked.');
  }

  function leave(): void {
    preview.stop();
    close();
  }

  function add(): void {
    app.edit(`adding ${partName}`, (night) => insert(night, [{ id: newKey(), title: partName, songs }], { at: night.queue.length }));
    setDone('Added to the end of Up next.');
  }

  function save(): void {
    const id = draft!.id ?? newKey();
    app.edit(`saving ${partName}`, (night) => savePart(night, { id, title: partName, songs }));
    // Saving again changes the same part.
    const next = { ...draft!, id, name: partName };
    setDraft(next);
    // What was kept for the next time this set is opened mustn't bring back an older version.
    if (!saved || app.drafts.get(file)?.id === id) app.keepDraft(file, next);
    setDone('Saved. It’s at the top of your catalog now.');
  }

  /** What the pointer took hold of, and where it was at first. */
  const grip = useRef<{ kind: Grip; from: number; before: Draft | undefined; moved: boolean }>(undefined);

  function lane(name: string, [from, to]: [number, number], isClose: boolean) {
    const share = (time: number) => (100 * (time - from)) / (to - from);
    const timeAt = (event: PointerEvent, element: Element) => {
      const { left, width } = element.getBoundingClientRect();
      return { time: Math.min(duration, Math.max(0, from + ((event.clientX - left) / width) * (to - from))), reach: (REACH / width) * (to - from) };
    };
    const snap = (time: number, reach: number) => nearest([0, duration, ...good], time, reach) ?? time;

    function down(event: PointerEvent): void {
      if (event.button !== 0) return;
      const element = event.currentTarget as HTMLElement;
      const { time, reach } = timeAt(event, element);
      const target = (event.target as Element).closest<HTMLElement>('[data-grip]')?.dataset.grip;
      const kind: Grip = target === 'start' || target === 'end' ? target : target ? { cut: Number(target) } : 'new';
      element.setPointerCapture(event.pointerId);
      grip.current = { kind, from: kind === 'new' ? snap(time, reach) : time, before: draft, moved: false };
      if (isClose) held.current = [from, to];
    }

    function move(event: PointerEvent): void {
      const { time, reach } = timeAt(event, event.currentTarget as Element);
      const hold = grip.current;
      if (!hold) return setHover(time);
      if (!hold.moved && Math.abs(time - hold.from) < reach / 3) return;
      hold.moved = true;
      const at = snap(time, reach);
      const { kind } = hold;
      if (kind === 'new') {
        // In the close-up, dragging across would throw away what is being looked at closely.
        if (isClose || Math.abs(at - hold.from) < LEAST) return;
        change(another(Math.min(at, hold.from), Math.max(at, hold.from)), false);
      } else if (draft && kind === 'start') change(moveStart(draft, Math.min(at, draft.end - LEAST)), false);
      else if (draft && kind === 'end') change({ ...draft, end: Math.max(at, draft.start + LEAST) }, false);
      else if (draft && typeof kind === 'object') {
        const marks = marksIn(draft);
        const [low, high] = [marks[kind.cut - 1].at + SHORTEST, (marks[kind.cut + 1]?.at ?? draft.end) - SHORTEST];
        change(changeMark(draft, kind.cut, { at: Math.min(high, Math.max(low, nearest([...good, ...bars], time, reach) ?? time)) }), false);
      }
    }

    function up(event: PointerEvent): void {
      const hold = grip.current;
      grip.current = undefined;
      held.current = undefined;
      if (!hold) return;
      if (hold.moved) {
        if (hold.before !== draft) setPast([...past.slice(-100), hold.before]);
        // The close-up catches up with the part.
        setView([...view]);
      } else if (hold.kind === 'new') listen(timeAt(event, event.currentTarget as Element).time);
    }

    function nudge(event: KeyboardEvent, which: 'start' | 'end'): void {
      const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!by || !draft) return;
      event.preventDefault();
      const now = draft[which];
      const next = event.shiftKey ? (by > 0 ? good.find((point) => point > now + 0.01) : good.findLast((point) => point < now - 0.01)) : now + by;
      if (next === undefined) return;
      const time = Math.min(duration, Math.max(0, next));
      change(which === 'start' ? moveStart(draft, Math.min(time, draft.end - LEAST)) : { ...draft, end: Math.max(time, draft.start + LEAST) });
    }

    return (
      <div
        class={`lane${isClose ? ' close' : ''}`}
        aria-label={name}
        role="group"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerLeave={() => setHover(undefined)}
      >
        <Wave levels={look?.levels} from={from} to={to} scale={scale} picked={draft && [draft.start, draft.end]} />
        {good.filter((time) => time >= from && time <= to).map((time) => <i key={time} class="good" style={{ left: `${share(time)}%` }} />)}
        {draft && (
          <>
            <div class="picked" style={{ left: `${share(draft.start)}%`, width: `${share(draft.end) - share(draft.start)}%` }} />
            {isClose && marksIn(draft).slice(1).map(({ at }, i) => <div key={i} class="cut" data-grip={i + 1} title="Drag to move this cut" style={{ left: `${share(at)}%` }} />)}
            {(['start', 'end'] as const).map((which) => (
              <div
                key={which}
                class={`handle ${which}${good.includes(draft[which]) ? ' snapped' : ''}`}
                data-grip={which}
                role="slider"
                tabIndex={0}
                aria-label={which === 'start' ? 'Start of the part' : 'End of the part'}
                aria-valuemin={0}
                aria-valuemax={Math.round(duration)}
                aria-valuenow={Math.round(draft[which])}
                aria-valuetext={clock(draft[which])}
                title="Drag it, or use the arrow keys. With shift they go to the next good place."
                onKeyDown={(event) => nudge(event, which)}
                style={{ left: `${share(draft[which])}%` }}
              />
            ))}
          </>
        )}
        {position !== undefined && position >= from && position <= to && <i class="playhead" style={{ left: `${share(position)}%` }} />}
        {!isClose && [0, 0.25, 0.5, 0.75, 1].map((at) => <span key={at} class="hour" style={{ left: `${100 * at}%` }}>{clock(duration * at)}</span>)}
      </div>
    );
  }

  return (
    <main class="set-view">
      <header>
        <button type="button" onClick={leave}>← Back</button>
        <h1>{setTitle}</h1>
        <span class="soft">{howLong(duration)}</span>
        <button type="button" disabled={past.length === 0} onClick={back}>↶ Undo</button>
      </header>
      {info?.problem && <p class="problem">This file can’t be found or played.</p>}
      {app.message && app.message !== told.current && <p class="problem" role="alert">{app.message}</p>}

      <h2>1 · Drag across the set to pick the part you like</h2>
      {lane('The whole set', [0, duration], false)}
      <div class="line">
        <span class="soft"><b class="key">│</b> green = a good place to jump in or out. The handles snap to these. Click anywhere to listen{hover !== undefined ? ` (${clock(hover)})` : ''}.</span>
        {!look && <span class="soft">Still listening to this one, so the picture isn’t there yet.</span>}
        {app.library.progress.has(file) && <span class="soft">Listening for good places: {Math.round(100 * app.library.progress.get(file)!)}%</span>}
        <button type="button" class="quiet" onClick={() => change(another(0, duration))}>Pick all of it</button>
        {preview.isOn || preview.isLoading ? <button type="button" onClick={() => preview.stop()}>■ Stop</button> : null}
      </div>

      {draft && (
        <>
          <div class="line">
            <h2>2 · Get the start and the end right</h2>
            <span class="times">{clock(draft.start)} → {clock(draft.end)} · {howLong(draft.end - draft.start)}</span>
            <button type="button" disabled={Boolean(busy)} title={busy} onClick={() => listen(draft.start, draft.start + TASTE)}>▶ Hear the start</button>
            <button type="button" disabled={Boolean(busy)} title={busy} onClick={() => listen(Math.max(draft.start, draft.end - TASTE), draft.end)}>▶ Hear the end</button>
          </div>
          {lane('The part you picked', shown, true)}

          <div class="line">
            <h2>3 · Cut it into songs, if you like, so you can drop one later</h2>
            <button type="button" disabled={position === undefined} title="Plays first: click in the picture, then press C where a song starts" onClick={cutHere}>✂ Cut here while it plays (press C)</button>
            <button type="button" onClick={() => setPasting(true)}>Paste a track list with times</button>
            {noted && (
              <button type="button" title={`From “${noted.name}”, next to your music`} onClick={() => cutWith(noted.tracks.map(markOf))}>Use the {noted.tracks.length} songs from your notes</button>
            )}
            {look && look.chapters.length > 1 && (
              <button type="button" onClick={() => cutWith(look.chapters.map(({ at, title }) => ({ at, title })))}>Use the {look.chapters.length} songs marked in the file</button>
            )}
            {isCut(draft) && <button type="button" class="quiet" onClick={() => change({ ...draft, marks: [] })}>Take out all cuts</button>}
          </div>
          {isCut(draft) ? (
            <ol class="pieces" aria-label="Songs in this part">
              {songs.map((song, i) => (
                <li key={song.start} class={position !== undefined && position >= song.start && position < song.end ? 'on' : ''}>
                  <button type="button" class="small" disabled={Boolean(busy)} title={busy ?? 'Play from here'} aria-label={`Play ${song.title}`} onClick={() => listen(song.start)}>▶</button>
                  <input value={marksIn(draft)[i].title ?? ''} placeholder={`Song ${i + 1}`} aria-label={`Name of song ${i + 1}`} onInput={(event) => type(`song ${i}`, changeMark(draft, i, { title: event.currentTarget.value || undefined }))} />
                  <span class="length">{clock(song.start)} – {clock(song.end)}</span>
                  {tagsOf(i)}
                  <button type="button" class="small bare" disabled={i === 0} title={i === 0 ? 'This is where the part starts' : 'Join it to the song before'} aria-label={`Join song ${i + 1} to the one before`} onClick={() => change(uncut(draft, i))}>✕</button>
                </li>
              ))}
            </ol>
          ) : (
            <div class="line">
              <span class="soft">Uncut is fine too: it stays one song of {howLong(draft.end - draft.start)}.</span>
              {tagsOf(0)}
            </div>
          )}

          <div class="line save">
            <label>
              Call it <input class="name" value={draft.name ?? ''} placeholder={partName} maxLength={120} onInput={(event) => type('name', { ...draft, name: event.currentTarget.value || undefined })} />
            </label>
            <span class="soft" role="status">{done || busy}</span>
            <button type="button" onClick={save}>{draft.id ? 'Save the changes' : 'Save to catalog'}</button>
            <button type="button" class="main" onClick={add}>Add to queue</button>
          </div>
        </>
      )}
      {pasting && draft && (
        <PasteList
          app={app}
          set={setTitle}
          close={() => setPasting(false)}
          use={(marks) => {
            cutWith(marks);
            setPasting(false);
          }}
        />
      )}
    </main>
  );

  function tagsOf(i: number) {
    const { size, kind, title } = songs[i];
    const guess = app.sizeOf(songs[i]);
    return (
      <TagChips
        size={guess.size}
        guessed={guess.guessed}
        kind={kind}
        onClick={(event) => openTags({ x: event.clientX, y: event.clientY, title, now: { size, kind }, apply: (tags) => change(changeMark(draft!, i, tags)) })}
      />
    );
  }
}

function Wave({ levels, from, to, scale, picked }: { levels?: Uint8Array; from: number; to: number; scale: number; picked?: [number, number] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    watcher.observe(canvas.current!);
    return () => watcher.disconnect();
  }, []);
  useEffect(() => {
    if (!levels || width === 0) return;
    drawWave(canvas.current!, levels, from, to, (time) => (picked && time >= picked[0] && time < picked[1] ? '#1f3a33' : '#a3afa8'), scale);
  }, [levels, from, to, scale, picked?.[0], picked?.[1], width]);
  return <canvas ref={canvas} aria-hidden="true" />;
}

const markOf = ({ at, title }: Track): Mark => ({ at, ...(title && { title }) });

/** Takes a track list, pasted or from a text file that lies next to the music. */
function PasteList({ app, set, use, close }: { app: App; set: string; use(marks: Mark[]): void; close(): void }) {
  const [text, setText] = useState('');
  const area = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => area.current!.focus(), []);
  const tracks = readTracks(text, set);
  const notes = [...app.library.notes.keys()];
  return (
    <div class="shade" onPointerDown={(event) => event.target === event.currentTarget && close()} onKeyDown={(event) => event.key === 'Escape' && close()}>
      <div class="box" role="dialog" aria-label="Track list" tabIndex={-1}>
        <h2>Paste a track list with times</h2>
        <p class="soft">One song a line, with the time it starts at in the set, like “12:30 Artist – Title”.</p>
        <textarea ref={area} rows={12} value={text} onInput={(event) => setText(event.currentTarget.value)} aria-label="The track list" placeholder={'0:00 First song\n3:20 Second song'} />
        {notes.length > 0 && (
          <div class="choices">
            <span class="label">Or from a file next to your music:</span>
            {notes.map((name) => (
              <button type="button" class="tag" key={name} onClick={() => void app.library.readNote(name).then(setText, () => app.say('That file can’t be read.'))}>{name}</button>
            ))}
          </div>
        )}
        <div class="actions">
          <span class="soft">{text.trim() === '' ? '' : tracks.length > 0 ? `${count(tracks.length, 'song')} found` : 'No times found for this set.'}</span>
          <button type="button" onClick={close}>Never mind</button>
          <button type="button" class="main" disabled={tracks.length === 0} onClick={() => use(tracks.map(markOf))}>Cut the part with this</button>
        </div>
      </div>
    </div>
  );
}
