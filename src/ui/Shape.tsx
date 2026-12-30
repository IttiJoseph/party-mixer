/** The shape of the night: a bar for each song, short for mellow and tall for hype. */
import type { App } from '../app';
import type { Step } from '../player/outline';
import { SIZE_NAMES, timeOfDay } from './words';

export function Shape({ app, steps, seconds, swapping, pick }: { app: App; steps: Step[]; seconds: number; swapping?: string; pick(key: string): void }) {
  if (steps.length < 2) return null;
  return (
    <figure class="shape">
      <div class="bars">
        {steps.map(({ row }) => {
          const { size } = app.sizeOf(row);
          const now = row === app.playing;
          return (
            <button
              type="button"
              key={row.key}
              class={`${size ?? 'unknown'}${now ? ' now' : ''}${swapping === row.key ? ' swapping' : ''}`}
              title={`${row.title}${size ? `, ${SIZE_NAMES[size].toLowerCase()}` : ''}`}
              aria-label={`${row.title}${size ? `, ${SIZE_NAMES[size]}` : ''}${now ? ', playing now' : ''}`}
              onClick={() => !now && pick(row.key)}
            />
          );
        })}
      </div>
      <figcaption>
        <span>{app.playing ? '▲ now' : ''}</span>
        <span>Shape of the night: short = mellow, tall = hype</span>
        <span>{timeOfDay(Date.now() + seconds * 1000)}</span>
      </figcaption>
    </figure>
  );
}
