/** Generated songs, as files to give to a page. */
export const RATE = 22050;

// Playwright takes files as Node's Buffer. Only what is used here is declared, to do without all of
// Node's types.
export interface Buffer extends Uint8Array {
  toString(encoding?: 'base64'): string;
  write(text: string, at: number): number;
  writeUInt32LE(value: number, at: number): number;
  writeUInt16LE(value: number, at: number): number;
  writeInt16LE(value: number, at: number): number;
}
declare const Buffer: { alloc(size: number): Buffer; from(text: string): Buffer };

/** A mono 16-bit WAV file. */
export function wav(samples: Float32Array): Buffer {
  const file = Buffer.alloc(44 + samples.length * 2);
  file.write('RIFF', 0);
  file.writeUInt32LE(file.length - 8, 4);
  file.write('WAVEfmt ', 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(RATE, 24);
  file.writeUInt32LE(RATE * 2, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write('data', 36);
  file.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => file.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return file;
}

/** A short tone on every beat, the first at 0.1 s. */
export function clicks(bpm: number, seconds: number): Float32Array {
  const data = new Float32Array(Math.round(seconds * RATE));
  for (let beat = 0.1; beat < seconds; beat += 60 / bpm) {
    const start = Math.round(beat * RATE);
    for (let i = 0; i < 0.03 * RATE && start + i < data.length; i++) {
      data[start + i] = 0.6 * Math.exp(-i / RATE / 0.006) * Math.sin((2 * Math.PI * 1000 * i) / RATE);
    }
  }
  return data;
}

/** A file that holds no sound. */
export const text = (content: string): Buffer => Buffer.from(content);
