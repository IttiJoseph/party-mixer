/** Teaches the small networks of `src/analysis/net.ts`. */
import { last, netSize, run, shares, type Net } from '../../src/analysis/net';

/** A choice between options, some of them right, or none. With one option it is a yes or no question. */
export interface Choice {
  options: Float32Array[];
  right: boolean[];
  weight: number;
}

/** Repeatable numbers from 0 to 1. */
function random(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
}

export function learn(choices: Choice[], hidden: number, rounds: number, decay: number): Net {
  const n = choices[0].options[0].length;
  const next = random(7);
  const weights = new Float64Array(netSize(n, hidden));
  for (let i = 0; i < hidden * (n + 1); i++) weights[i] = (next() - 0.5) * 0.15;
  const net: Net = { hidden, weights };
  const slope = new Float64Array(weights.length);
  const drift = new Float64Array(weights.length);
  const spread = new Float64Array(weights.length);
  const own = hidden * (n + 1);
  const order = choices.map((_, i) => i);
  const batch = 32;
  let step = 0;
  for (let round = 0; round < rounds; round++) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const rate = 0.004 * (1 - (0.9 * round) / rounds);
    for (let from = 0; from < order.length; from += batch) {
      const part = order.slice(from, from + batch);
      slope.fill(0);
      for (const index of part) {
        const { options, right, weight } = choices[index];
        const parts = shares([...options.map((option) => run(net, option)), last(net)]);
        const good = right.reduce((sum, ok, i) => (ok ? sum + parts[i] : sum), 0);
        const any = right.includes(true);
        parts.forEach((share, i) => {
          const goal = i < options.length ? (right[i] ? share / Math.max(good, 1e-9) : 0) : any ? 0 : 1;
          const error = (share - goal) * weight;
          if (Math.abs(error) < 1e-6) return;
          if (i === options.length) return void (slope[weights.length - 1] += error);
          const inputs = options[i];
          for (let k = 0; k < n; k++) slope[own + hidden + k] += error * inputs[k];
          for (let h = 0; h < hidden; h++) {
            const at = h * (n + 1);
            let inner = weights[at + n];
            for (let k = 0; k < n; k++) inner += weights[at + k] * inputs[k];
            const bent = Math.tanh(inner);
            slope[own + h] += error * bent;
            const back = error * weights[own + h] * (1 - bent * bent);
            for (let k = 0; k < n; k++) slope[at + k] += back * inputs[k];
            slope[at + n] += back;
          }
        });
      }
      // Adam.
      step++;
      for (let i = 0; i < weights.length; i++) {
        const now = slope[i] / part.length + decay * weights[i];
        drift[i] = 0.9 * drift[i] + 0.1 * now;
        spread[i] = 0.999 * spread[i] + 0.001 * now * now;
        weights[i] -= (rate * drift[i]) / (1 - 0.9 ** step) / (Math.sqrt(spread[i] / (1 - 0.999 ** step)) + 1e-8);
      }
    }
  }
  return net;
}
