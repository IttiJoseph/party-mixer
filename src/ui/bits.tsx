/** Small pieces that several screens share. */
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { App } from '../app';
import { addKind, dropKind, SIZES, type Size, type Tags } from '../night/night';
import { SIZE_NAMES } from './words';

/** A song's tags. Clicking them opens the menu to change them. */
export function TagChips({ size, guessed, kind, onClick }: { size?: Size; guessed?: boolean; kind?: string; onClick?: (event: MouseEvent) => void }) {
  const chips = (
    <>
      {size && <span class={`tag ${size}${guessed ? ' guessed' : ''}`}>{SIZE_NAMES[size]}</span>}
      {kind && <span class="tag">{kind}</span>}
    </>
  );
  if (!onClick) return chips;
  return (
    <button type="button" class="tags" title="Change the tags" aria-label={`Tags: ${[size && SIZE_NAMES[size], kind].filter(Boolean).join(', ') || 'none'}. Change`} onClick={onClick}>
      {chips}
      {!size && !kind && <span class="tag none">+ tag</span>}
    </button>
  );
}

/** A box that floats at a place on the screen until something else is clicked. */
export function Popup({ x, y, label, onClose, children }: { x: number; y: number; label: string; onClose(): void; children: ComponentChildren }) {
  const box = useRef<HTMLDivElement>(null);
  // Before it is drawn, or it would show in the corner first, and take the focus from whoever is quick to type.
  useLayoutEffect(() => {
    const element = box.current!;
    const { width, height } = element.getBoundingClientRect();
    element.style.left = `${Math.max(8, Math.min(x, innerWidth - width - 8))}px`;
    element.style.top = `${Math.max(8, Math.min(y, innerHeight - height - 8))}px`;
    const before = document.activeElement as HTMLElement | null;
    (element.querySelector<HTMLElement>('[aria-pressed=true]') ?? element.querySelector<HTMLElement>('input, button') ?? element).focus();
    const away = (event: Event) => !element.contains(event.target as Node) && onClose();
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
      before?.focus();
    };
    document.addEventListener('pointerdown', away, true);
    element.addEventListener('keydown', escape);
    return () => document.removeEventListener('pointerdown', away, true);
  }, []);
  return (
    <div ref={box} class="popup" role="dialog" aria-label={label} tabIndex={-1}>
      {children}
    </div>
  );
}

export interface TagMenuAt {
  x: number;
  y: number;
  title: string;
  now: Tags;
  apply(tags: Tags): void;
}

export function TagMenu({ app, menu, onClose }: { app: App; menu: TagMenuAt; onClose(): void }) {
  const { now, apply } = menu;
  const input = useRef<HTMLInputElement>(null);
  const [isEditing, setIsEditing] = useState(false);
  const pick = (tags: Tags) => {
    apply(tags);
    onClose();
  };
  return (
    <Popup x={menu.x} y={menu.y} label={`Tags for ${menu.title}`} onClose={onClose}>
      <p class="popup-title">
        Tags for <b>{menu.title}</b>
      </p>
      <p class="label">How big (pick one)</p>
      <div class="choices">
        {SIZES.map((size) => (
          <button type="button" class={`tag ${size}`} aria-pressed={now.size === size} onClick={() => pick({ size })}>
            {SIZE_NAMES[size]}
          </button>
        ))}
        {now.size && (
          <button type="button" class="quiet" onClick={() => pick({ size: undefined })}>
            Let the app guess
          </button>
        )}
      </div>
      <p class="label">What kind (one, or none)</p>
      <div class="choices">
        {app.night.kinds.map((kind) =>
          isEditing ? (
            <button type="button" class="tag" key={kind} title={`Take “${kind}” off the list and off every song`} aria-label={`Remove the kind ${kind}`} onClick={(event) => {
              // The button is about to go, and the keys with it.
              event.currentTarget.closest<HTMLElement>('[role=dialog]')?.focus();
              app.edit(`removing the kind “${kind}”`, (night) => dropKind(night, kind));
            }}>
              {kind} ✕
            </button>
          ) : (
            <button type="button" class="tag" key={kind} aria-pressed={now.kind === kind} onClick={() => pick({ kind: now.kind === kind ? undefined : kind })}>
              {kind}
            </button>
          ),
        )}
        <button type="button" class="link soft" onClick={() => setIsEditing(!isEditing)}>{isEditing ? 'done' : 'edit the list'}</button>
      </div>
      <form
        class="new-kind"
        onSubmit={(event) => {
          event.preventDefault();
          const kind = input.current!.value.trim();
          if (!kind) return;
          app.edit(`adding the kind “${kind}”`, (night) => addKind(night, kind));
          pick({ kind: app.night.kinds.find((known) => known.toLowerCase() === kind.toLowerCase()) });
        }}
      >
        <input ref={input} placeholder="A kind of your own" aria-label="A kind of your own" maxLength={30} />
        <button type="submit">Add</button>
      </form>
    </Popup>
  );
}

/** Which of a list are selected after a click, going by the keys held down. */
export function clicked(all: string[], selected: ReadonlySet<string>, anchor: string | undefined, id: string, event: MouseEvent | KeyboardEvent): Set<string> {
  if (event.shiftKey && anchor !== undefined && all.includes(anchor)) {
    const [from, to] = [all.indexOf(anchor), all.indexOf(id)].sort((a, b) => a - b);
    return new Set([...(event.metaKey || event.ctrlKey ? selected : []), ...all.slice(from, to + 1)]);
  }
  if (event.metaKey || event.ctrlKey) {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    return next;
  }
  return new Set(selected.size === 1 && selected.has(id) ? [] : [id]);
}

/** What is being dragged. The browser only tells a drop what it carries once it has landed. */
export type Drag = { from: 'catalog'; ids: string[] } | { from: 'queue'; keys: string[] };
let dragged: Drag | undefined;
export const dragging = (): Drag | undefined => dragged;

export function startDrag(event: DragEvent, drag: Drag, label: string): void {
  dragged = drag;
  const { dataTransfer } = event;
  if (!dataTransfer) return;
  dataTransfer.effectAllowed = 'move';
  dataTransfer.setData('text/plain', label);
  const ghost = document.createElement('div');
  ghost.className = 'ghost';
  ghost.textContent = label;
  document.body.append(ghost);
  dataTransfer.setDragImage(ghost, 14, 14);
  setTimeout(() => ghost.remove());
}
export const endDrag = (): void => void (dragged = undefined);
