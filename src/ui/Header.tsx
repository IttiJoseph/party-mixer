import { useRef, useState } from 'preact/hooks';
import type { App } from '../app';
import { Popup } from './bits';
import { count, timeOfDay } from './words';

export function Header({ app, seconds }: { app: App; seconds: number }) {
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const name = useRef<HTMLInputElement>(null);
  const { undoable, lineUps, night } = app;
  const today = new Date().toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <header>
      <h1>Party Mixer</h1>
      {seconds > 0 && (
        <span class="soft runs-out">
          {app.isOn ? 'music runs out about' : 'if you start now, it runs until about'} <b>{timeOfDay(Date.now() + seconds * 1000)}</b>
        </span>
      )}
      <button type="button" disabled={!undoable} title={undoable && `Undo ${undoable}`} onClick={() => app.undo()}>↶ Undo</button>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={(event) => {
          const { left, bottom } = event.currentTarget.getBoundingClientRect();
          setMenu({ x: left, y: bottom + 6 });
        }}
      >
        Line-ups
      </button>
      {menu && (
        <Popup {...menu} label="Line-ups" onClose={() => setMenu(undefined)}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              app.saveLineUp(name.current!.value.trim() || today);
              setMenu(undefined);
            }}
          >
            <p class="label">Save what’s up next</p>
            <div class="new-kind">
              <input ref={name} defaultValue={today} aria-label="Name of this line-up" maxLength={60} />
              <button type="submit" class="main" disabled={night.queue.length === 0}>Save line-up</button>
            </div>
          </form>
          {lineUps.length > 0 && <p class="label">Load one instead of what’s up next</p>}
          {lineUps.map((lineUp) => (
            <div class="lineup" key={lineUp.id}>
              <button
                type="button"
                onClick={() => {
                  app.loadLineUp(lineUp);
                  setMenu(undefined);
                }}
              >
                {lineUp.name} <span class="soft">{count(lineUp.queue.length, 'song')}</span>
              </button>
              <button type="button" class="small bare" aria-label={`Delete the line-up ${lineUp.name}`} title="Delete" onClick={() => confirm(`Delete the line-up “${lineUp.name}”?`) && app.deleteLineUp(lineUp.id)}>✕</button>
            </div>
          ))}
        </Popup>
      )}
    </header>
  );
}
