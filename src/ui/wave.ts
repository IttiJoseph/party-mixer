/** Draws how loud a stretch of a file is, moment by moment. */
import { READINGS } from '../analysis/shape';

const TALLEST = 0.94;

/** Gives the canvas as many dots as the screen has there. */
export function fit(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const { width, height } = canvas.getBoundingClientRect();
  const [w, h] = [Math.round(width * devicePixelRatio), Math.round(height * devicePixelRatio)];
  if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
  return canvas.getContext('2d')!;
}

/** The stretch from `from` to `to`, in seconds. `colour` says what colour each moment has. */
export function drawWave(canvas: HTMLCanvasElement, levels: Uint8Array, from: number, to: number, colour: (time: number) => string, scale = 1): void {
  const ctx = fit(canvas);
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  const step = Math.max(1, Math.round(devicePixelRatio));
  const each = ((to - from) / width) * step;
  for (let x = 0, time = from; x < width; x += step, time += each) {
    const [first, last] = [Math.floor(time * READINGS), Math.max(Math.floor(time * READINGS) + 1, Math.floor((time + each) * READINGS))];
    let sum = 0;
    let most = 0;
    for (let i = first; i < last; i++) {
      const level = levels[i] ?? 0;
      sum += level;
      if (level > most) most = level;
    }
    if (most === 0) continue;
    // Between the average and the peak: the peaks alone make a loud set one solid block.
    const tall = Math.min(1, (((sum / (last - first) + most) / 2) * scale) / 255) * TALLEST * height;
    ctx.fillStyle = colour(time);
    ctx.fillRect(x, (height - tall) / 2, step, Math.max(1, tall));
  }
}

/** How much bigger to draw so that the loudest part nearly fills the height. */
export function scaleFor(levels: Uint8Array): number {
  const step = Math.max(1, Math.floor(levels.length / 5000));
  const some = Array.from({ length: Math.ceil(levels.length / step) }, (_, i) => levels[i * step]).sort((a, b) => a - b);
  return 255 / Math.max(40, some[Math.floor(some.length * 0.98)] ?? 255);
}
