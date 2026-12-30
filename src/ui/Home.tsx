/** The main screen: what's up next on the left, everything there is to choose from on the right. */
import { useEffect, useReducer, useState } from 'preact/hooks';
import type { App } from '../app';
import { Catalog } from './Catalog';
import { Header } from './Header';
import { NowPlaying } from './NowPlaying';
import { Queue } from './Queue';
import { Shape } from './Shape';
import { TagMenu, type TagMenuAt } from './bits';
import { count } from './words';

/** Redraws whenever anything in the app changes, and now and then for the clock. */
export function useApp(app: App): void {
  const [, redraw] = useReducer((n: number, _: void) => n + 1, 0);
  useEffect(() => {
    let waiting = false;
    const soon = () => {
      if (waiting) return;
      waiting = true;
      // Not a frame of the screen, because there are none while the page is out of sight.
      setTimeout(() => {
        waiting = false;
        redraw();
      });
    };
    const stop = app.onChange(soon);
    const timer = setInterval(soon, 20_000);
    soon();
    return () => {
      stop();
      clearInterval(timer);
    };
  }, []);
}

export function Home({ app }: { app: App }) {
  useApp(app);
  const [selected, select] = useState<ReadonlySet<string>>(new Set());
  const [tags, setTags] = useState<TagMenuAt>();

  useEffect(() => {
    const keyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'z' && !event.shiftKey && !(event.target as Element).closest('input, textarea')) {
        event.preventDefault();
        app.undo();
      }
    };
    document.addEventListener('keydown', keyDown);
    return () => document.removeEventListener('keydown', keyDown);
  }, []);

  if (!app.isLoaded) return null;
  const { library } = app;
  const steps = app.steps();
  const seconds = app.secondsLeft(steps);

  if (library.files.size === 0 && library.folders.length === 0) {
    return (
      <main class="welcome">
        <h1>Party Mixer</h1>
        <p>Plays your own songs and parts of sets, one after another, without a break. Choose the folders your music is in, one at a time. Nothing is copied or uploaded.</p>
        <div class="actions">
          <button type="button" class="main big" onClick={() => app.addFolder()}>Choose a music folder</button>
          <button type="button" class="big" onClick={() => app.addFiles()}>Choose files</button>
        </div>
        {app.message && <p class="message" role="status">{app.message}</p>}
      </main>
    );
  }
  const showRow = (key: string) => {
    select(new Set([key]));
    document.querySelector(`[data-row="${key}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  return (
    <>
      <Header app={app} seconds={seconds} />
      {library.locked && (
        <div class="banner">
          <span>Welcome back. The browser needs a click before it opens your music folders again.</span>
          <button type="button" class="main" onClick={() => app.unlock()}>Open my music</button>
        </div>
      )}
      <main class="split">
        <div class="left">
          <NowPlaying app={app} steps={steps} />
          <Queue app={app} steps={steps} selected={selected} select={select} openTags={setTags} openJoin={() => {}} swap={() => {}}>
            <Shape app={app} steps={steps} seconds={seconds} pick={showRow} />
          </Queue>
        </div>
        <Catalog app={app} openTags={setTags} openSet={() => {}} />
      </main>
      <p class="message" role="status">
        {app.message || (library.left > 0 ? `Listening to ${count(library.left, 'file')} to find their beats. You can carry on.` : '')}
      </p>
      {tags && <TagMenu app={app} menu={tags} onClose={() => setTags(undefined)} />}
    </>
  );
}
