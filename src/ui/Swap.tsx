/** Something else in place of a song up next: calmer, much the same, or bigger. */
import { useState } from 'preact/hooks';
import type { App } from '../app';
import { lengthOf, replace, type Row } from '../night/night';
import { compare, fitsBetween, type Direction } from '../night/suggest';
import { isSet } from './Catalog';
import { TagChips } from './bits';
import { clock } from './words';

const WAYS: [Direction, string, string][] = [
  ['calmer', '▼ Calmer', 'calmer'],
  ['same', '= Same', 'about the same'],
  ['bigger', '▲ Bigger', 'bigger'],
];
const MOST = 30;

export function Swap({ app, row, close }: { app: App; row: Row; close(): void }) {
  const [way, setWay] = useState<Direction>('same');
  const { queue } = app.night;
  const at = queue.findIndex(({ key }) => key === row.key);
  const [before, after] = [at > 0 ? queue[at - 1] : (app.coming ?? app.playing), queue[at + 1]];
  const own = app.traitsOf([row]);
  const [first, last] = [before && app.traitsOf([before]), after && app.traitsOf([after])];
  const taken = new Set([...queue, app.playing, app.coming].map((song) => song && `${song.file}@${song.start}`));

  const all = app.catalog
    .filter((entry) => !isSet(entry) && entry.songs[0].file !== row.file && !app.problemOf(entry.songs[0]))
    .map((entry) => {
      const traits = app.traitsOf(entry.songs);
      const isTaken = taken.has(`${entry.songs[0].file}@${entry.songs[0].start}`);
      const { score, why } = fitsBetween(first, last, traits);
      return { entry, how: compare(own, traits), score: score - (isTaken ? 5 : 0), why: isTaken ? ['already in tonight’s line-up'] : why };
    })
    .sort((a, b) => b.score - a.score);
  const list = all.filter(({ how }) => how === way);

  return (
    <section class="catalog swap" aria-label="Swap" onKeyDown={(event) => event.key === 'Escape' && close()}>
      <div class="heading">
        <h2>Replace “{row.title}” with…</h2>
        <button type="button" onClick={close}>✕ Keep it</button>
      </div>
      <div class="ways" role="group" aria-label="How it should compare">
        {WAYS.map(([name, label]) => (
          <button type="button" key={name} aria-pressed={way === name} onClick={() => setWay(name)}>
            {label} <span class="number">{all.filter(({ how }) => how === name).length}</span>
          </button>
        ))}
      </div>
      <div class="scroll">
        <div class="rows">
          {list.slice(0, MOST).map(({ entry, why }) => {
            const { size, guessed, kind } = app.look(entry);
            return (
              <div class="song offer" key={entry.id} data-offer={entry.id}>
                <span class="title" title={entry.title}>
                  {entry.title}
                  <span class="why">{why.join(' · ')}</span>
                </span>
                <TagChips size={size} guessed={guessed} kind={kind} />
                <span class="length">{clock(entry.songs.reduce((sum, song) => sum + lengthOf(song), 0))}</span>
                <button
                  type="button"
                  onClick={() => {
                    app.edit(`swapping ${row.title} for ${entry.title}`, (night) => replace(night, [row.key], [entry]));
                    app.say(`Swapped in “${entry.title}”. The change-overs around it are redone.`);
                    close();
                  }}
                >
                  Use this
                </button>
              </div>
            );
          })}
          {list.length === 0 && <p class="empty">Nothing in your catalog is {WAYS.find(([name]) => name === way)![2]} for certain.</p>}
        </div>
      </div>
      <p class="soft foot">After you pick, both change-overs redo themselves. The music never stops.</p>
    </section>
  );
}
