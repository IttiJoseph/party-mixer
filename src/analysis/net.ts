/**
 * A very small neural network with one output: a weighted sum of the inputs,
 * plus `hidden` curved combinations of them. `weights` holds each combination's
 * input weights and offset, then the combinations' own weights, then the plain
 * input weights, then one last number whose use is up to the caller.
 */
export interface Net {
  hidden: number;
  weights: ArrayLike<number>;
}

export function netSize(inputs: number, hidden: number): number {
  return hidden * (inputs + 1) + hidden + inputs + 1;
}

export function run({ hidden, weights }: Net, inputs: ArrayLike<number>): number {
  const n = inputs.length;
  const own = hidden * (n + 1);
  let sum = 0;
  for (let k = 0; k < n; k++) sum += weights[own + hidden + k] * inputs[k];
  for (let h = 0; h < hidden; h++) {
    const from = h * (n + 1);
    let inner = weights[from + n];
    for (let k = 0; k < n; k++) inner += weights[from + k] * inputs[k];
    sum += weights[own + h] * Math.tanh(inner);
  }
  return sum;
}

/** The number at the end of a net's weights. */
export const last = ({ weights }: Net): number => weights[weights.length - 1];

export const chance = (score: number): number => 1 / (1 + Math.exp(-score));

/** Turns scores into shares that add up to 1. */
export function shares(scores: number[]): number[] {
  const top = Math.max(...scores);
  const sizes = scores.map((score) => Math.exp(score - top));
  const sum = sizes.reduce((a, b) => a + b, 0);
  return sizes.map((size) => size / sum);
}
