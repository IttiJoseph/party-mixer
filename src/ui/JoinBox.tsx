/** The change-over between two songs: where they meet, how, and what it sounds like. */
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks';
import type { App } from '../app';
import type { Style } from '../audio/play';
import { barLength } from '../audio/tempo';
import type { Spot } from '../media/look';
import { choose, choiceFor, type Choice, type Length, type Row } from '../night/night';
import { meetingSpots } from '../player/join';
import { drawWave, scaleFor } from './wave';
import { STYLES, WHY, clock, count } from './words';

const LENGTHS: Record<Length, string> = { short: 'Short', medium: 'Medium', long: 'Long' };
/** Seconds shown before the two songs meet, and after the first is gone. */
const AROUND = 14;
/** The same when looking closely at the beats. */
const CLOSE = 1.6;
/** One press slides the sound this far, in seconds. */
const NUDGE = 0.01;
/** A song is heard for at least this long before it leaves, in seconds. */
const HEARD = 4;
/** Closer than this to where they meet now, in seconds, a place is the one that is used. */
const HERE = 0.3;
const ON_BEAT: Style[] = ['blend', 'bass', 'sweep'];

export function JoinBox({ app, a, b, close }: { app: App; a: Row; b: Row; close(): void }) {
  const [isClose, setIsClose] = useState(false);
  /** A song being dragged, and how far so far. */
  const [slide, setSlide] = useState<{ song: 0 | 1; by: number }>();
  const [, redraw] = useReducer((n: number, _: void) => n + 1, 0);
  const box = useRef<HTMLDivElement>(null);
  const { preview, night } = app;

  // Before it is drawn, so that the first key pressed already goes here.
  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current!.focus();
    return () => {
      preview.stop();
      before?.focus();
    };
  }, []);
  useEffect(() => {
    if (!preview.isOn) return;
    const timer = setInterval(() => redraw(), 60);
    return () => clearInterval(timer);
  }, [preview.isOn]);

  // A button that has just gone, or can't be pressed any more, would keep the keys to itself.
  useEffect(() => {
    const { activeElement } = document;
    if (activeElement === document.body || activeElement?.matches(':disabled')) box.current?.focus();
  });

  const join = app.joinOf(a, b);
  const choice = choiceFor(night, a, b);
  const onBars = join !== 'recorded' && join.onBars;
  const [lookA, lookB] = [app.library.looks.get(a.file), app.library.looks.get(b.file)];
  const found = [
    useMemo(() => meetingSpots({ song: a, look: lookA }, onBars, choice.shift?.[0]), [a, lookA, onBars, choice.shift?.[0]]),
    useMemo(() => meetingSpots({ song: b, look: lookB }, onBars, choice.shift?.[1]), [b, lookB, onBars, choice.shift?.[1]]),
  ];
  if (join === 'recorded') return null;
  const { style, plan, fits, grids } = join;
  const songs = [a, b] as const;
  const looks = [lookA, lookB];
  // The first song can't leave before it has come in, nor at a moment that has already been played.
  const comesIn = app.steps().find(({ row }) => row.key === a.key)?.join;
  const heardFrom = typeof comesIn === 'object' ? comesIn.start : a.start;
  const soonest = HEARD + Math.max(heardFrom, app.playing?.key === a.key ? app.position : 0);
  const places = [found[0].filter(({ time }) => time >= soonest), found[1]];
  const rate = plan.curve.rate;
  const busy = app.isOn ? 'Pause the music first to listen here.' : undefined;

  const change = (made: Choice) => {
    preview.stop();
    app.edit(`changing how ${a.title} goes into ${b.title}`, (now) => choose(now, a, b, made));
  };
  /** Moves the point where one song meets the other, in its file. */
  const moveTo = (song: 0 | 1, time: number) => {
    const { start, end } = songs[song];
    const near = Math.min(end - 1, Math.max(start, time));
    change({ ...choice, ...(song === 0 ? { leave: near } : { start: near }) });
  };
  const points = [join.leave, join.start] as const;
  const nextPlace = (song: 0 | 1, later: boolean) =>
    later ? places[song].find(({ time }) => time > points[song] + HERE) : places[song].findLast(({ time }) => time < points[song] - HERE);
  const slideSound = (song: 0 | 1, by: number) => {
    const shift: [number, number] = [...(choice.shift ?? [0, 0])];
    shift[song] += by;
    // The points stay on the bars they were on, which move along.
    change({ ...choice, leave: join.leave - (song === 0 ? by : 0), start: join.start - (song === 1 ? by : 0), shift });
  };

  const listen = () => {
    if (preview.isOn || preview.isLoading) return preview.stop();
    const [one, two] = songs.map(({ file }) => app.heard(file));
    preview.playJoin(one, two, join).catch((error: unknown) => {
      console.error(error);
      app.say('One of these can’t be played.');
    });
  };

  const before = isClose ? CLOSE : AROUND;
  const after = isClose ? CLOSE : plan.overlap + AROUND;
  const long = before + after;
  const beat = grids[0] && barLength(grids[0]) / 4;
  const canLineUp = style !== 'fade' && fits !== undefined;

  /** Dots to click, one at each place worth jumping to between two moments. */
  const dots = (song: 0 | 1, from: number, to: number) =>
    places[song].filter(({ time }) => time >= from && time <= to).map(({ time, sure }: Spot) => {
      const isHere = Math.abs(time - points[song]) <= HERE;
      return (
        <button
          type="button"
          key={time}
          class={`spot${sure ? ' sure' : ''}`}
          style={{ left: `${(100 * (time - from)) / (to - from)}%` }}
          aria-pressed={isHere}
          aria-label={`${song === 0 ? 'Leave' : 'Come in'} at ${clock(time)}`}
          title={`${clock(time)} · ${sure ? 'a new part starts here' : time <= songs[song].start + 1 ? 'the beginning' : 'the music seems to change here'}`}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => (event.stopPropagation(), !isHere && moveTo(song, time))}
        />
      );
    });

  /** The whole song, to jump around in. */
  function overview(song: 0 | 1) {
    const { start, end, title } = songs[song];
    const [first, last] = song === 0 ? [heardFrom, points[0] + plan.overlap] : [points[1], end];
    const share = (time: number) => (100 * (time - start)) / (end - start);
    const left = Math.max(0, share(points[song]));
    return (
      <div
        class="whole"
        role="group"
        aria-label={`Places to jump to in ${title}`}
        onClick={(event) => {
          const { left: x, width } = event.currentTarget.getBoundingClientRect();
          moveTo(song, Math.max(song === 0 ? soonest : start, start + ((event.clientX - x) / width) * (end - start)));
        }}
      >
        <JoinWave levels={looks[song]?.levels} from={start} to={end} heard={[first, last]} />
        <div class="picked" style={{ left: `${left}%`, width: `${Math.min(100 - left, (100 * plan.overlap * (song === 1 ? rate : 1)) / (end - start))}%` }} />
        {dots(song, start, end)}
      </div>
    );
  }

  function lane(song: 0 | 1) {
    const speed = song === 1 ? rate : 1;
    const by = slide?.song === song ? slide.by : 0;
    const from = points[song] - (before + by) * speed;
    const to = points[song] + (after - by) * speed;
    const heardAt = preview.positions[song];
    const [first, last] = song === 0 ? [songs[0].start, points[0] + plan.overlap] : [points[1] - by * speed, songs[1].end];
    return (
      <div
        class={`lane join-lane${isClose ? ' close' : ''}`}
        role="group"
        aria-label={songs[song].title}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          const element = event.currentTarget as HTMLElement;
          element.setPointerCapture(event.pointerId);
          const [x, width] = [event.clientX, element.getBoundingClientRect().width];
          const move = (moved: PointerEvent) => setSlide({ song, by: ((moved.clientX - x) / width) * long });
          const up = (moved: PointerEvent) => {
            element.removeEventListener('pointermove', move);
            element.removeEventListener('pointerup', up);
            element.removeEventListener('pointercancel', up);
            setSlide(undefined);
            const far = ((moved.clientX - x) / width) * long;
            if (moved.type === 'pointercancel' || Math.abs(moved.clientX - x) < 3) return;
            if (isClose) slideSound(song, far);
            else moveTo(song, points[song] - far * speed);
          };
          element.addEventListener('pointermove', move);
          element.addEventListener('pointerup', up);
          element.addEventListener('pointercancel', up);
        }}
      >
        <JoinWave levels={looks[song]?.levels} from={from} to={to} heard={[first, last]} />
        <div class="picked" style={{ left: `${(100 * before) / long}%`, width: `${(100 * Math.min(after, plan.overlap)) / long}%` }} />
        {!isClose && dots(song, from, to)}
        {isClose && beat !== undefined && Array.from({ length: 2 * Math.floor(CLOSE / beat) + 1 }, (_, i) => (i - Math.floor(CLOSE / beat)) * beat).map((t) => (
          <i key={t} class={`beat${Math.abs(t) < 0.001 ? ' first' : ''}`} style={{ left: `${(100 * (before + t)) / long}%` }} />
        ))}
        {heardAt !== undefined && heardAt >= from && heardAt <= to && <i class="playhead" style={{ left: `${(100 * (heardAt - from)) / (to - from)}%` }} />}
      </div>
    );
  }

  const jump = (song: 0 | 1, later: boolean) => {
    const place = nextPlace(song, later);
    const at = place ? ` ${clock(place.time)}` : '';
    return (
      <button
        type="button"
        class="jump"
        disabled={!place}
        aria-label={`Move ${song === 0 ? 'where it leaves' : 'where it comes in'} ${later ? 'later' : 'earlier'}${at && `, to${at}`}`}
        title={place ? 'Jump to the next dot this way' : 'No more dots this way'}
        onClick={() => moveTo(song, place!.time)}
      >
        {later ? `later${at} ▶` : `◀ earlier${at}`}
      </button>
    );
  };

  const line = (song: 0 | 1) => (
    <div class="line">
      <span>
        <b title={songs[song].title}>{songs[song].title}</b> {song === 0 ? 'starts to leave' : 'comes in'} at {clock(points[song])}. <span class={`why why-${join.why[song]}`}>{WHY[join.why[song]]}</span>
      </span>
      {isClose ? (
        <>
          <button type="button" aria-label={`Slide ${songs[song].title} a touch earlier`} onClick={() => slideSound(song, -NUDGE)}>◀ a touch earlier</button>
          <button type="button" aria-label={`Slide ${songs[song].title} a touch later`} onClick={() => slideSound(song, NUDGE)}>a touch later ▶</button>
        </>
      ) : (
        <>
          {jump(song, false)}
          {jump(song, true)}
        </>
      )}
    </div>
  );

  const tempo =
    fits === undefined
      ? 'Not sure where the beats are in these two, so a crossfade is the safe choice.'
      : fits
        ? 'Their speeds fit.'
        : ON_BEAT.includes(style)
          ? 'Their speeds are too far apart to keep the beats together, so this may sound messy.'
          : 'Their speeds are too far apart to play the beats together.';

  return (
    <div class="shade" onPointerDown={(event) => event.target === event.currentTarget && close()}>
      <div
        ref={box}
        class="box join-box"
        role="dialog"
        aria-label="Change-over"
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === 'Escape') close();
          else if (event.key === ' ' && !(event.target as Element).closest('button') && !busy) listen();
          else return;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        <div class="heading">
          <h2><span title={a.title}>{a.title}</span> ⤵ <span title={b.title}>{b.title}</span></h2>
          <button type="button" class="bare" onClick={close}>✕ Close</button>
        </div>
        {line(0)}
        {!isClose && overview(0)}
        <div class="lanes">
          {lane(0)}
          {lane(1)}
        </div>
        {!isClose && overview(1)}
        {line(1)}
        <p class="soft">
          {isClose
            ? 'Slide either song until its bumps sit on the lines, then listen. The blue line is where they meet.'
            : <>Click a dot to jump. <i class="spot sure" /> A new part starts. <i class="spot" /> The music seems to change, have a listen. Or drag the big waves. Both play in the yellow.</>}
        </p>
        <div class="line">
          <span class="soft">{style === 'cut' ? 'Switches at once' : `about ${count(Math.round(plan.overlap), 'second')} together`} · {tempo}</span>
          {canLineUp && <button type="button" aria-pressed={isClose} onClick={() => setIsClose(!isClose)}>{isClose ? 'Beats are lined up' : 'Line up the beats'}</button>}
          <button type="button" class="main" disabled={Boolean(busy)} title={busy} onClick={listen}>{preview.isOn ? '■ Stop' : preview.isLoading ? 'Getting ready…' : '▶ Listen'}</button>
        </div>
        {busy && <p class="soft">You can listen here while the party music is paused. What you change is used all the same.</p>}
        <div class="styles" role="group" aria-label="How they change over">
          <button type="button" aria-pressed={!choice.style} title="The app picks what is safest for these two" onClick={() => change({ ...choice, style: undefined })}>
            <span class="star" aria-hidden="true">✦</span>
            <span>Auto</span>
          </button>
          {(Object.keys(STYLES) as Style[]).map((name) => (
            <button type="button" key={name} aria-pressed={choice.style === name} class={!choice.style && style === name ? 'picked-by-app' : ''} title={STYLES[name].about} onClick={() => change({ ...choice, style: name })}>
              <svg viewBox="0 0 48 24" width="48" height="24" aria-hidden="true"><path d={STYLES[name].icon} /></svg>
              <span>{STYLES[name].name}</span>
            </button>
          ))}
        </div>
        <p class="soft">{choice.style ? '' : `Auto picked: ${STYLES[style].name.toLowerCase()}. `}{STYLES[style].about}</p>
        <div class="actions">
          {style !== 'cut' && (
            <div class="choices" role="group" aria-label="How long">
              <span class="label">How long?</span>
              {(Object.keys(LENGTHS) as Length[]).map((name) => (
                <button type="button" key={name} aria-pressed={(choice.length ?? 'medium') === name} onClick={() => change({ ...choice, length: name })}>{LENGTHS[name]}</button>
              ))}
            </div>
          )}
          <span />
          {Object.keys(choice).length > 0 && <button type="button" class="quiet" onClick={() => (box.current!.focus(), change({}))}>Back to automatic</button>}
          <button type="button" onClick={close}>Done</button>
        </div>
      </div>
    </div>
  );
}

function JoinWave({ levels, from, to, heard }: { levels?: Uint8Array; from: number; to: number; heard: [number, number] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scale = useRef<{ of?: Uint8Array; by: number }>({ by: 1 });
  useEffect(() => {
    if (!levels) return;
    if (scale.current.of !== levels) scale.current = { of: levels, by: scaleFor(levels) };
    drawWave(canvas.current!, levels, from, to, (time) => (time >= heard[0] && time < heard[1] ? '#1f3a33' : '#c3cac5'), scale.current.by);
  }, [levels, from, to, heard[0], heard[1]]);
  return <canvas ref={canvas} aria-hidden="true" />;
}
