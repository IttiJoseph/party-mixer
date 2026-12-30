/** How things are put to the host. No speeds in numbers, keys or bars. */
import type { Style } from '../audio/play';
import type { Size } from '../night/night';
import type { Join, Why } from '../player/join';

export const SIZE_NAMES: Record<Size, string> = { mellow: 'Mellow', groove: 'Groove', hype: 'Hype' };

export const STYLES: Record<Style, { name: string; about: string; icon: string }> = {
  blend: { name: 'Smooth blend', about: 'One song fades out while the other fades in, beats together.', icon: 'M2 4C20 4 28 20 46 20M2 20C20 20 28 4 46 4' },
  fade: { name: 'Crossfade', about: 'One song fades into the other, each at its own speed. Always safe.', icon: 'M2 4L46 20M2 20L46 4' },
  bass: { name: 'Bass swap', about: 'Both songs play, then the bass switches from one to the other.', icon: 'M2 5H24V19H46M2 19H24V5H46' },
  echo: { name: 'Echo out', about: 'The first song stops and trails off in echoes while the second comes in.', icon: 'M4 20V4M12 20V8M20 20V12M28 20V16M26 20L34 4H46' },
  sweep: { name: 'Filter sweep', about: 'The first song thins out while the second opens up.', icon: 'M2 6H16Q30 6 38 20M10 20Q18 6 32 6H46' },
  cut: { name: 'Quick cut', about: 'Switches straight over, right on the beat.', icon: 'M2 5H23V20M25 20V5H46' },
};

export const WHY: Record<Why, string> = {
  phrase: 'A new part starts here.',
  bar: 'This lands on the beat, though not where a new part starts.',
  unsure: 'Not sure this will sound clean, have a listen.',
  yours: 'You lined this one up.',
};

/** A change-over in a few words, for its blue pill. */
export const pillText = ({ auto, style }: Join): string => (auto ? `Auto: ${STYLES[style].name.toLowerCase()}` : STYLES[style].name);

export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const [hours, minutes, rest] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60];
  const two = (n: number) => String(n).padStart(2, '0');
  return hours ? `${hours}:${two(minutes)}:${two(rest)}` : `${minutes}:${two(rest)}`;
}

export function howLong(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${Math.max(1, minutes)} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export const timeOfDay = (ms: number): string =>
  new Date(ms).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' }).toLowerCase();

export const count = (n: number, thing: string): string => `${n} ${thing}${n === 1 ? '' : 's'}`;
