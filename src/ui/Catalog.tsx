/** Everything there is to choose from: songs, saved parts and sets. */
import { useRef, useState } from 'preact/hooks';
import type { App } from '../app';
import { LONG } from '../media/look';
import { SIZES, deleteParts, insert, lengthOf, remove, tagEntries, type Entry, type Row, type Size } from '../night/night';
import { search as find, understood } from '../night/search';
import { goesAfter } from '../night/suggest';
import { TagChips, clicked, dragging, endDrag, startDrag, type TagMenuAt } from './bits';
import { SIZE_NAMES, clock, count, howLong } from './words';

interface Props {
  app: App;
  /** Out of sight while a song is being swapped, so that a search isn't lost. */
  hidden?: boolean;
  /** The song that suggestions go after: the one clicked in Up next, or else the one that is on. */
  after?: Row;
  openTags(menu: TagMenuAt): void;
  openSet(id: string): void;
}

export const isSet = ({ songs }: Entry): boolean => songs.length === 1 && Boolean(songs[0].whole) && lengthOf(songs[0]) > LONG;

/** How many suggestions are shown. */
const BEST = 4;

export function Catalog({ app, hidden, after, openTags, openSet }: Props) {
  const [suggests, setSuggests] = useState(true);
  const [search, setSearch] = useState('');
  const [size, setSize] = useState<Size>();
  const [chosenKind, setKind] = useState<string>();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [removing, setRemoving] = useState(false);
  const anchor = useRef<string>(undefined);
  const { library, night } = app;
  // It may have been taken off the list since.
  const kind = night.kinds.find((name) => name === chosenKind);

  const all = app.catalog;
  const sets = all.filter(isSet);
  const from = after && app.traitsOf([after]);
  const others = all
    .filter((entry) => !isSet(entry))
    .map((entry) => ({ entry, title: entry.title, artist: library.files.get(entry.songs[0].file)?.artist, ...app.traitsOf(entry.songs) }));
  const fitting = find(search, others, night.kinds, from).filter((song) => (!size || song.size === size) && (!kind || song.kind === kind));
  const near = [app.playing, app.coming, ...night.queue].map((row) => row && `${row.file}@${row.start}`);
  const best =
    from && suggests && !search.trim()
      ? fitting
          .filter(({ entry: { songs: [song] } }) => !near.includes(`${song.file}@${song.start}`) && !app.hasPlayed(song) && !app.problemOf(song))
          .map((song) => ({ song, ...goesAfter(from, song) }))
          .filter(({ why }) => why.length > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, BEST)
      : [];
  const reasons = new Map(best.map(({ song, why }) => [song.entry.id, why.join(' · ')]));
  const songs = [...best.map(({ song }) => song.entry), ...fitting.filter(({ entry }) => !reasons.has(entry.id)).map(({ entry }) => entry)];
  const meant = search.trim() ? understood(search, night.kinds, SIZE_NAMES, after?.title) : '';
  const ids = songs.map(({ id }) => id);
  const chosen = ids.filter((id) => selected.has(id));
  const together = (id: string) => (selected.has(id) ? chosen : [id]);
  const named = (list: string[]) => (list.length === 1 ? (all.find(({ id }) => id === list[0])?.title ?? '') : count(list.length, 'song'));
  const add = (list: string[], at: number) => {
    const entries = list.flatMap((id) => all.find((entry) => entry.id === id) ?? []);
    app.edit(`adding ${named(list)}`, (now) => insert(now, entries, { at }));
    setSelected(new Set());
  };

  function line(entry: Entry) {
    const { id, title, songs: pieces } = entry;
    const { size: big, guessed, kind: sort } = app.look(entry);
    const part = night.parts.some((other) => other.id === id);
    const problem = app.problemOf(pieces[0]);
    const length = pieces.reduce((sum, song) => sum + lengthOf(song), 0);
    return (
      <div
        key={id}
        class={`song${selected.has(id) ? ' selected' : ''}${part ? ' part' : ''}`}
        data-entry={id}
        role="option"
        aria-selected={selected.has(id)}
        tabIndex={0}
        draggable
        onDragStart={(event) => startDrag(event, { from: 'catalog', ids: together(id) }, named(together(id)))}
        onDragEnd={endDrag}
        onClick={(event) => {
          if ((event.target as Element).closest('button')) return;
          setSelected(clicked(ids, selected, anchor.current, id, event));
          if (!event.shiftKey) anchor.current = id;
        }}
        onDblClick={(event) => !(event.target as Element).closest('button') && add([id], night.queue.length)}
      >
        <span class="grip" aria-hidden="true">⠿</span>
        <span class="title" title={title}>
          {title}
          {reasons.has(id) && <span class="why">{reasons.get(id)}</span>}
        </span>
        {problem && <span class="problem">{problem}</span>}
        <TagChips
          size={big}
          guessed={guessed}
          kind={sort}
          onClick={(event) => {
            const list = together(id);
            openTags({
              x: event.clientX,
              y: event.clientY,
              title: named(list),
              now: app.tagsOf(entry),
              apply: (tags) => app.edit(`tagging ${named(list)}`, (now) => tagEntries(now, list, tags)),
            });
          }}
        />
        <span class="length">{pieces.length > 1 ? `${count(pieces.length, 'song')} · ${howLong(length)}` : clock(length)}</span>
        {part && (
          <button type="button" class="small" title="Open, to change it" aria-label={`Open ${title}`} onClick={() => openSet(id)}>✂</button>
        )}
        {part && (
          <button type="button" class="small bare" title="Delete this saved part" aria-label={`Delete the saved part ${title}`} onClick={() => app.edit(`deleting ${title}`, (now) => deleteParts(now, [id]))}>✕</button>
        )}
      </div>
    );
  }

  const problems = [...library.files.values()].filter(({ problem }) => problem === 'unreadable');
  return (
    <section
      class={`catalog${removing ? ' removing' : ''}`}
      aria-label="My catalog"
      hidden={hidden}
      onDragOver={(event) => {
        if (dragging()?.from !== 'queue') return;
        event.preventDefault();
        event.dataTransfer!.dropEffect = 'move';
        setRemoving(true);
      }}
      onDragLeave={(event) => !(event.currentTarget as Element).contains(event.relatedTarget as Node | null) && setRemoving(false)}
      onDrop={(event) => {
        const drag = dragging();
        setRemoving(false);
        endDrag();
        if (drag?.from !== 'queue') return;
        event.preventDefault();
        const rows = night.queue.filter(({ key }) => drag.keys.includes(key));
        app.edit(`taking out ${rows.length === 1 ? rows[0].title : count(rows.length, 'song')}`, (now) => remove(now, drag.keys));
      }}
    >
      <div class="heading">
        <h2>My catalog</h2>
        <button type="button" onClick={() => app.addFolder()}>+ Folder</button>
        <button type="button" onClick={() => app.addFiles()}>+ Files</button>
      </div>
      <input type="search" class="search" placeholder="Try “more mellow”, “hip hop”, or a name" aria-label="Search your songs" maxLength={200} value={search} onInput={(event) => setSearch(event.currentTarget.value)} />
      {meant && <p class="soft">Showing {meant}</p>}
      {after && !search.trim() && (
        <div class="line">
          <button type="button" class="after" aria-pressed={suggests} onClick={() => setSuggests(!suggests)}>
            ✦ Goes well after {after === app.playing ? 'what’s playing' : `“${after.title}”`}
          </button>
          {after === app.playing && <span class="soft">or click a song in Up next</span>}
        </div>
      )}
      <div class="choices filters">
        {SIZES.map((name) => (
          <button type="button" class={`tag ${name}`} aria-pressed={size === name} onClick={() => setSize(size === name ? undefined : name)}>{SIZE_NAMES[name]}</button>
        ))}
        <span class="bar" />
        {night.kinds.map((name) => (
          <button type="button" class="tag" aria-pressed={kind === name} onClick={() => setKind(kind === name ? undefined : name)}>{name}</button>
        ))}
      </div>
      <div class="scroll">
        <div class="rows" role="listbox" aria-multiselectable="true" aria-label="Songs in the catalog" onKeyDown={(event) => event.key === 'Enter' && chosen.length > 0 && add(chosen, night.queue.length)}>
          {best.length > 0 && <h3>Best next</h3>}
          {songs.slice(0, best.length).map(line)}
          {best.length > 0 && songs.length > best.length && <h3>Everything else</h3>}
          {songs.slice(best.length).map(line)}
          {songs.length === 0 && <p class="empty">{all.length === sets.length ? 'No songs here yet.' : 'No song fits that.'}</p>}
        </div>
        {sets.length > 0 && <h3>Sets</h3>}
        <div class="sets">
          {sets.map(({ id, title, songs: [song] }) => (
            <button type="button" key={id} class="set" draggable onDragStart={(event) => startDrag(event, { from: 'catalog', ids: [id] }, title)} onDragEnd={endDrag} onClick={() => openSet(id)} title="Open, to pick a part">
              <span class="title">{title}</span>
              <span class="soft">{library.progress.has(id) ? `listening, ${Math.round(100 * library.progress.get(id)!)}%` : howLong(lengthOf(song))} · Open</span>
            </button>
          ))}
        </div>
        {problems.length > 0 && <p class="soft">Can’t play {problems.map(({ name }) => name).join(', ')}.</p>}
      </div>
      <div class="foot">
        {removing ? (
          <p class="takeout">Let go here to take it out.</p>
        ) : chosen.length > 0 ? (
          <div class="actions">
            <span>{count(chosen.length, 'song')} selected</span>
            <button type="button" onClick={() => add(chosen, 0)}>Play next</button>
            <button type="button" class="main" onClick={() => add(chosen, night.queue.length)}>Add to end</button>
          </div>
        ) : (
          <p class="soft">
            Drop <b>between</b> songs to add, <b>on</b> a song to replace. <b class="takeout">Drag a song from Up next back here to take it out.</b>
          </p>
        )}
      </div>
    </section>
  );
}
