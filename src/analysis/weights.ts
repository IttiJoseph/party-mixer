import type { BarNets } from './bars';
import type { PhraseNets } from './phrases';
import learned from './weights.json';

/** What the bar and phrase finders learned from marked songs. Made by `tools/jump-points/train.ts`. */
export const { bars: BAR_NETS, phrases: PHRASE_NETS }: { bars: BarNets; phrases: PhraseNets } = learned;
