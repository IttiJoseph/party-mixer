/** The main screen: what's up next on the left, everything there is to choose from on the right. */
import { useEffect, useReducer, useRef, useState } from 'preact/hooks';
import type { App } from '../app';
import type { Entry } from '../night/night';
import { Catalog } from './Catalog';
import { Header } from './Header';
import { JoinBox } from './JoinBox';
import { JUMP, NowPlaying } from './NowPlaying';
import { Queue } from './Queue';
import { SetView } from './SetView';
import { Shape } from './Shape';
import { Swap } from './Swap';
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
  const [set, setSet] = useState<Entry>();
  /** The keys of the two songs whose change-over is open. */
  const [pair, setPair] = useState<[string, string]>();
  /** The key of the song being swapped. */
  const [swapping, setSwapping] = useState<string>();
  const isSetOpen = useRef(false);
  isSetOpen.current = set !== undefined;

  useEffect(() => {
    const keyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'z' && !event.shiftKey && !isSetOpen.current && !(event.target as Element).closest('input, textarea')) {
        event.preventDefault();
        app.undo();
      }
      const by = { ArrowLeft: -JUMP, ArrowRight: JUMP }[event.key];
      if (!by || !app.playing || isSetOpen.current || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      // In a text box the arrows move along the text, and a box that is open has its own use for them.
      if ((event.target as Element).closest('input, textarea') || document.querySelector('[role=dialog]')) return;
      event.preventDefault();
      // One press is one move: holding the key down would race through the song.
      if (!event.repeat) void app.jump(by);
    };
    document.addEventListener('keydown', keyDown);
    return () => document.removeEventListener('keydown', keyDown);
  }, []);

  const steps = app.steps();
  // It closes by itself once the two are no longer next to each other.
  const at = pair ? steps.findIndex(({ row }) => row.key === pair[1]) : -1;
  const isNext = at > 0 && steps[at - 1].row.key === pair![0] && steps[at].row !== app.coming && steps[at].join !== 'recorded';
  const swapped = app.night.queue.find(({ key }) => key === swapping);
  // And it stays closed, should they come together again.
  useEffect(() => {
    if (pair && !isNext) setPair(undefined);
    if (swapping && !swapped) setSwapping(undefined);
  });

  if (app.isStuck) {
    return (
      <main class="welcome">
        <h1>Party Mixer</h1>
        <p>What you saved couldn’t be opened just now. Nothing has been changed or lost.</p>
        <button type="button" class="main big" onClick={() => location.reload()}>Try again</button>
      </main>
    );
  }
  if (!app.isLoaded) return null;
  const { library } = app;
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
  if (set) {
    return (
      <>
        <Locked app={app} />
        <SetView key={set.id} app={app} entry={set} openTags={setTags} close={() => setSet(undefined)} />
        {tags && <TagMenu app={app} menu={tags} onClose={() => setTags(undefined)} />}
      </>
    );
  }
  const clicked = selected.size === 1 ? app.night.queue.find(({ key }) => selected.has(key)) : undefined;
  const showRow = (key: string) => {
    select(new Set([key]));
    document.querySelector(`[data-row="${key}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  return (
    <>
      <Header app={app} seconds={seconds} />
      <Locked app={app} />
      <main class="split">
        <div class="left">
          <NowPlaying app={app} steps={steps} />
          <Queue app={app} steps={steps} selected={selected} select={select} openTags={setTags} openJoin={(a, b) => setPair([a.key, b.key])} swap={(row) => setSwapping(row.key)} swapping={swapped?.key}>
            <Shape app={app} steps={steps} seconds={seconds} pick={showRow} swapping={swapped?.key} />
          </Queue>
        </div>
        {swapped && <Swap key={swapped.key} app={app} row={swapped} close={() => setSwapping(undefined)} />}
        <Catalog hidden={swapped !== undefined} app={app} after={clicked ?? app.coming ?? app.playing} openTags={setTags} openSet={(id) => setSet(app.catalog.find((entry) => entry.id === id))} />
      </main>
      <p class="message" role="status">
        {app.message || (library.left > 0 ? `Listening to ${count(library.left, 'file')} to find their beats. You can carry on.` : '')}
      </p>
      {tags && <TagMenu app={app} menu={tags} onClose={() => setTags(undefined)} />}
      {isNext && <JoinBox key={pair!.join()} app={app} a={steps[at - 1].row} b={steps[at].row} close={() => setPair(undefined)} />}
    </>
  );
}

function Locked({ app }: { app: App }) {
  if (!app.library.locked) return null;
  return (
    <div class="banner">
      <span>Welcome back. The browser needs a click before it opens your music folders again.</span>
      <button type="button" class="main" onClick={() => app.unlock()}>Open my music</button>
    </div>
  );
}
