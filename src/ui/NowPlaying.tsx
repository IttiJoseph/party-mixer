/** The dark card with the song that is on. */
import { useEffect, useReducer } from 'preact/hooks';
import type { App } from '../app';
import { BEFORE_NEXT } from '../player/player';
import type { Step } from '../player/outline';
import { TagChips } from './bits';
import { STYLES, clock } from './words';

/** How many seconds the arrows move by. */
export const JUMP = 5;

export function NowPlaying({ app, steps }: { app: App; steps: Step[] }) {
  const [, redraw] = useReducer((n: number, _: void) => n + 1, 0);
  useEffect(() => {
    if (!app.isOn) return;
    const timer = setInterval(() => redraw(), 500);
    return () => clearInterval(timer);
  }, [app.isOn]);

  const row = app.playing;
  const queued = app.night.queue.length > 0;
  if (!row) {
    return (
      <section class="now" aria-label="Now playing">
        <div class="now-line">
          <span class="now-title">Ready when you are</span>
          <button type="button" class="play" disabled={!queued} onClick={() => app.play()}>▶ Start the music</button>
        </div>
        {!queued && <p>Line up a few songs first.</p>}
      </section>
    );
  }
  const { size, guessed } = app.sizeOf(row);
  const [step, after] = steps;
  const join = after?.join;
  const end = step.row.start + step.seconds;
  const played = Math.max(0, app.position - row.start);
  const left = app.live.player?.on ? app.live.player.left : Math.max(0, end - app.position);
  const share = Math.min(1, played / Math.max(1, played + left));
  const next = app.coming ?? app.night.queue[0];
  const skipping = app.live.player?.isSkipping;
  return (
    <section class="now" aria-label="Now playing">
      <div class="now-line small">
        <span class="lit">{app.isOn ? '● NOW PLAYING' : '❚❚ PAUSED'}</span>
        <span>
          {app.coming
            ? `changing over to ${app.coming.title}`
            : skipping
              ? 'moving on in a moment…'
              : !next
                ? 'nothing after this one'
                : join === 'recorded'
                  ? `the set goes on in ${clock(left)}`
                  : `next change-over in ${clock(left)}`}
        </span>
      </div>
      <div class="now-line">
        <span class="now-title" title={row.title}>{row.title}</span>
        <TagChips size={size} guessed={guessed} kind={row.kind} />
      </div>
      <div class="now-line">
        <button type="button" class="small" disabled={Boolean(app.coming)} aria-label="Back 5 seconds" title="Back 5 seconds, or press ←" onClick={() => app.jump(-JUMP)}>◀ {JUMP}s</button>
        <div class="track" role="progressbar" aria-label="How far through" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(100 * share)}>
          <div style={{ width: `${100 * share}%` }} />
        </div>
        <button type="button" class="small" disabled={Boolean(app.coming) || left <= BEFORE_NEXT} aria-label="Ahead 5 seconds" title="Ahead 5 seconds, or press →" onClick={() => app.jump(JUMP)}>{JUMP}s ▶</button>
      </div>
      <div class="now-line">
        <span class="times">
          {clock(played)} played · {clock(left)} left
          {app.coming && typeof join === 'object' ? ` · ${STYLES[join.style].name.toLowerCase()}` : ''}
        </span>
        {app.isOn ? (
          <button type="button" onClick={() => app.pause()}>❚❚ Pause</button>
        ) : (
          <button type="button" class="play" onClick={() => app.play()}>▶ Carry on</button>
        )}
        <button type="button" disabled={!app.isOn || !queued || Boolean(app.coming) || skipping} onClick={() => app.live.player?.skip()}>Skip to next ⤳</button>
      </div>
    </section>
  );
}
