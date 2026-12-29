import { expect, test } from 'vitest';
import { StallCounter } from '../../src/audio/stalls';

test('counts a stall when audio falls behind real time', () => {
  const s = new StallCounter();
  s.sample(0, 0); s.sample(250, 0.25); s.sample(500, 0.5);
  s.sample(750, 0.65); s.sample(1000, 0.9);
  expect(s.count).toBe(1);
});
