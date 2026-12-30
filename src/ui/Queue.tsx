/** Up next: the songs to come, with the change-over between each pair. */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { App } from '../app';
import { insert, lengthOf, move, putBack, remove, replace, tagRows, type Row, type Spot } from '../night/night';
import type { Step } from '../player/outline';
import { TagChips, clicked, dragging, endDrag, startDrag, type TagMenuAt } from './bits';
import { clock, count, howLong, pillText } from './words';

interface Props {
  app: App;
  steps: Step[];
  selected: ReadonlySet<string>;
  select(keys: Set<string>): void;
  openTags(menu: TagMenuAt): void;
  openJoin(a: Row, b: Row): void;
  swap(row: Row): void;
  swapping?: string;
  children?: ComponentChildren;
}

type Target = { spot: Spot } | { onto: string[] };

/** Rows of one block, or a single row on its own. */
interface Group {
  block?: string;
  rows: { row: Row; at: number }[];
}

function groupsOf(queue: Row[]): Group[] {
  const groups: Group[] = [];
  queue.forEach((row, at) => {
    const last = groups.at(-1);
    if (row.block !== undefined && last?.block === row.block) last.rows.push({ row, at });
    else groups.push({ block: row.block, rows: [{ row, at }] });
  });
  return groups;
}

export function Queue({ app, steps, selected, select, openTags, openJoin, swap, swapping, children }: Props) {
  const { night } = app;
  const { queue } = night;
  const [target, setTarget] = useState<Target>();
  const anchor = useRef<string>(undefined);
  const list = useRef<HTMLDivElement>(null);
  const keys = queue.map(({ key }) => key);
  const stepOf = new Map(steps.map((step) => [step.row.key, step]));
  const before = (at: number): Row | undefined => (at > 0 ? queue[at - 1] : (app.coming ?? app.playing));

  useEffect(() => {
    // Songs that have left the queue can't stay selected.
    if ([...selected].some((key) => !keys.includes(key))) select(new Set([...selected].filter((key) => keys.includes(key))));
  });

  const titles = (chosen: string[]) => {
    const rows = queue.filter(({ key }) => chosen.includes(key));
    return rows.length === 1 ? rows[0].title : count(rows.length, 'song');
  };
  const takeOut = (chosen: string[]) => app.edit(`taking out ${titles(chosen)}`, (night) => remove(night, chosen));
  const together = (key: string) => (selected.has(key) ? keys.filter((other) => selected.has(other)) : [key]);
  const blockKeys = (block: string) => queue.filter((row) => row.block === block).map(({ key }) => key);

  /** What a drop at the pointer would do. */
  function aim(event: DragEvent): Target | undefined {
    const drag = dragging();
    if (!drag) return undefined;
    const element = (event.target as Element).closest<HTMLElement>('[data-row],[data-head],[data-gap]');
    if (!element) return { spot: { at: queue.length } };
    if (element.dataset.gap !== undefined) return { spot: { at: Number(element.dataset.gap), inside: element.dataset.inside } };
    const { top, height } = element.getBoundingClientRect();
    const share = (event.clientY - top) / height;
    const edge = drag.from === 'catalog' ? 0.28 : 0.5;
    if (element.dataset.head !== undefined) {
      const block = element.dataset.head;
      const at = queue.findIndex((row) => row.block === block);
      if (share < edge) return { spot: { at } };
      return drag.from === 'catalog' ? { onto: blockKeys(block) } : { spot: { at, inside: block } };
    }
    const at = keys.indexOf(element.dataset.row!);
    const inside = queue[at].block;
    if (share < edge) return { spot: { at, inside } };
    if (share > 1 - edge) return { spot: { at: at + 1, inside } };
    return { onto: [queue[at].key] };
  }

  /** Also for entering something, or letting go right then would do nothing. */
  function dragOver(event: DragEvent): void {
    if (!dragging()) return;
    event.preventDefault();
    event.dataTransfer!.dropEffect = 'move';
    const next = aim(event);
    if (JSON.stringify(next) !== JSON.stringify(target)) setTarget(next);
  }

  function drop(event: DragEvent): void {
    event.preventDefault();
    const [drag, goal] = [dragging(), aim(event)];
    setTarget(undefined);
    endDrag();
    if (!drag || !goal) return;
    if (drag.from === 'queue') {
      if ('spot' in goal) app.edit(`moving ${titles(drag.keys)}`, (night) => move(night, drag.keys, goal.spot));
      return;
    }
    const entries = drag.ids.flatMap((id) => app.catalog.find((entry) => entry.id === id) ?? []);
    const what = entries.length === 1 ? entries[0].title : count(entries.length, 'song');
    if ('spot' in goal) app.edit(`adding ${what}`, (night) => insert(night, entries, goal.spot));
    else app.edit(`swapping in ${what}`, (night) => replace(night, goal.onto, entries));
  }

  function keyDown(event: KeyboardEvent): void {
    if ((event.target as Element).closest('input, button')) return;
    const chosen = keys.filter((key) => selected.has(key));
    if (chosen.length === 0) return;
    if (event.key === 'Delete' || event.key === 'Backspace') takeOut(chosen);
    else if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      const [first, last] = [keys.indexOf(chosen[0]), keys.indexOf(chosen.at(-1)!)];
      const at = event.key === 'ArrowUp' ? first - 1 : last + 2;
      if (at < 0 || at > keys.length) return;
      const { block } = queue[first];
      app.edit(`moving ${titles(chosen)}`, (night) => move(night, chosen, { at, inside: chosen.length === 1 ? block : undefined }));
    } else return;
    event.preventDefault();
  }

  const isAt = (at: number, inside?: string) => target && 'spot' in target && target.spot.at === at && (inside === undefined || target.spot.inside === inside);

  function pill(at: number) {
    const [a, b] = [before(at), queue[at]];
    if (!a || !b) return null;
    const join = stepOf.get(b.key)?.join;
    if (!join) return null;
    if (join === 'recorded') return <span class="recorded">as recorded, nothing to do</span>;
    const known = app.library.looks.has(a.file) && app.library.looks.has(b.file);
    const ready = at === 0 && app.isOn && app.nextReady;
    return (
      <button type="button" class="pill" onClick={() => openJoin(a, b)} aria-label={`Change-over from ${a.title} to ${b.title}: ${pillText(join)}`}>
        ⤵ {pillText(join)}
        {ready ? ' · ready ✓' : !known ? ' · still listening to these' : join.why.includes('unsure') && !join.auto ? ' · have a listen' : ''}
      </button>
    );
  }

  /** The space above a row, and what was taken out there. */
  function gap(at: number, inside?: string) {
    const block = inside !== undefined ? night.blocks[inside] : undefined;
    const pieces = queue.map((row, i) => ({ row, i })).filter(({ row }) => row.block === inside && row.place !== undefined);
    const missing = block?.out.filter(({ place }) => (pieces.findLast(({ row }) => row.place! < place!)?.i ?? pieces[0]?.i - 1) + 1 === at) ?? [];
    return (
      <div class={`gap${isAt(at, inside) && (inside !== undefined || !isInside(target)) ? ' aimed' : ''}`} data-gap={at} data-inside={inside}>
        {missing.length > 0 && (
          <p class="missing">
            {count(missing.length, 'song')} taken out ·{' '}
            <button type="button" class="link" onClick={() => app.edit('putting it back', (night) => putBack(night, inside!, missing.map(({ key }) => key), app.played))}>
              put {missing.length === 1 ? 'it' : 'them'} back
            </button>
          </p>
        )}
        {(inside === undefined || (queue[at]?.block === inside && before(at)?.block === inside)) && pill(at)}
      </div>
    );
  }

  function line({ row, at }: { row: Row; at: number }) {
    const { size, guessed } = app.sizeOf(row);
    const onto = target && 'onto' in target && target.onto.includes(row.key);
    const problem = app.problemOf(row);
    return (
      <div
        key={row.key}
        class={`song${selected.has(row.key) ? ' selected' : ''}${onto ? ' aimed' : ''}${swapping === row.key ? ' swapping' : ''}`}
        data-row={row.key}
        role="option"
        aria-selected={selected.has(row.key)}
        tabIndex={0}
        draggable
        onDragStart={(event) => {
          event.stopPropagation();
          const moving = together(row.key);
          startDrag(event, { from: 'queue', keys: moving }, titles(moving));
        }}
        onDragEnd={() => {
          endDrag();
          setTarget(undefined);
        }}
        onClick={(event) => {
          if ((event.target as Element).closest('button')) return;
          select(clicked(keys, selected, anchor.current, row.key, event));
          if (!event.shiftKey) anchor.current = row.key;
        }}
      >
        <span class="grip" aria-hidden="true">⠿</span>
        <span class="title" title={row.title}>
          {row.title}
          {problem && <span class="problem">{problem}</span>}
        </span>
        <TagChips
          size={size}
          guessed={guessed}
          kind={row.kind}
          onClick={(event) => {
            const chosen = together(row.key);
            openTags({
              x: event.clientX,
              y: event.clientY,
              title: titles(chosen),
              now: { size: row.size, kind: row.kind },
              apply: (tags) => app.edit(`tagging ${titles(chosen)}`, (night) => tagRows(night, chosen, tags)),
            });
          }}
        />
        <span class="length">{clock(lengthOf(row))}</span>
        <button type="button" class="small" title="Swap for something else" aria-label={`Swap ${row.title}`} onClick={() => swap(row)}>⇄</button>
        <button type="button" class="small bare" title="Take out" aria-label={`Take out ${row.title}`} onClick={() => takeOut([row.key])}>✕</button>
      </div>
    );
  }

  function group({ block, rows }: Group) {
    const first = rows[0].at;
    if (block === undefined) return [gap(first), line(rows[0])];
    const { title } = night.blocks[block];
    const onto = target && 'onto' in target && rows.every(({ row }) => target.onto.includes(row.key));
    const own = rows.map(({ row }) => row.key);
    // Between the song that is playing and the rest of its block, the change-over is inside the frame.
    const goesOn = first === 0 && before(0)?.block === block;
    return [
      goesOn ? null : gap(first),
      <div key={block} class={`block${onto ? ' aimed' : ''}`}>
        <div
          class="head"
          data-head={block}
          tabIndex={0}
          draggable
          onDragStart={(event) => startDrag(event, { from: 'queue', keys: own }, title)}
          onDragEnd={() => {
            endDrag();
            setTarget(undefined);
          }}
          onClick={(event) => !(event.target as Element).closest('button') && select(new Set(own.every((key) => selected.has(key)) ? [] : own))}
        >
          <span class="grip" aria-hidden="true">⠿</span>
          <span class="title">{title}</span>
          <span class="soft">moves as one</span>
          <button type="button" class="small bare" title="Take out the whole block" aria-label={`Take out all of ${title}`} onClick={() => takeOut(own)}>✕</button>
        </div>
        {rows.map((entry) => [gap(entry.at, block), line(entry)])}
        {gap(rows.at(-1)!.at + 1, block)}
      </div>,
    ];
  }

  const total = steps.filter(({ row }) => keys.includes(row.key)).reduce((sum, { seconds }) => sum + seconds, 0);
  return (
    <section class="queue" aria-label="Up next">
      <div class="heading">
        <h2>Up next</h2>
        {queue.length > 0 && <span class="soft">{count(queue.length, 'song')} · {howLong(total)}</span>}
      </div>
      {children}
      <div
        ref={list}
        class="rows"
        role="listbox"
        aria-multiselectable="true"
        aria-label="Songs up next"
        onKeyDown={keyDown}
        onDragEnter={dragOver}
        onDragOver={dragOver}
        onDragLeave={(event) => !list.current!.contains(event.relatedTarget as Node | null) && setTarget(undefined)}
        onDrop={drop}
      >
        {queue.length === 0 && (
          <p class={`empty${target ? ' aimed' : ''}`}>
            {app.playing ? 'Nothing after this one yet.' : 'Nothing lined up yet.'} Drag songs here from the right, or select some and press “Add to end”.
          </p>
        )}
        {groupsOf(queue).map(group)}
        {queue.length > 0 && <div class={`gap end${isAt(queue.length) && !isInside(target) ? ' aimed' : ''}`} data-gap={queue.length} />}
      </div>
    </section>
  );

  /** Whether the spot aimed at is within a block's frame. */
  function isInside(goal: Target | undefined): boolean {
    if (!goal || !('spot' in goal) || goal.spot.inside === undefined) return false;
    const { at, inside } = goal.spot;
    return queue[at]?.block === inside || queue[at - 1]?.block === inside;
  }
}
