/** Reads the sound of a file, video or not, a stretch at a time. A whole set never has to fit in memory. */
import { ALL_FORMATS, AudioSampleSink, BlobSource, Input } from 'mediabunny';
import { RATE, resampler, type Resampler } from './resample';

/** Decoding starts this long before what is asked for, and that part is thrown away. Compressed sound needs a run-up. */
const RUN_UP = 0.25;
/** Pieces whose times are off by less than this follow straight on. Some files round their times. */
const ROUNDED = 0.002;
/** A file that ends this much sooner than it says, in seconds, isn't all there. */
const MISSING = 2;

export interface Facts {
  duration: number;
  title?: string;
  artist?: string;
}

/** Sound as separate left and right samples, at `RATE`. */
export type Stereo = [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];

/** Sound as decoded, at the file's own rate. `at` is the number of its first sample. */
interface Piece {
  sides: Stereo;
  at: number;
}

const endOf = ({ sides, at }: Piece) => at + sides[0].length;

export class Reader {
  private constructor(
    private readonly input: Input,
    private readonly sink: AudioSampleSink,
    private readonly oldRate: number,
    private readonly rates: Resampler,
    readonly facts: Facts,
  ) {}

  /** Fails if the file holds no sound that the browser can play. */
  static async open(file: Blob): Promise<Reader> {
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    try {
      const track = await input.getPrimaryAudioTrack();
      if (!track || !(await track.canDecode())) throw new Error('No sound that can be played');
      const oldRate = await track.getSampleRate();
      const duration = (await input.getDurationFromMetadata([track])) ?? (await input.computeDuration([track]));
      const tags = await input.getMetadataTags().catch(() => undefined);
      const facts = { duration, title: tags?.title, artist: tags?.artist };
      return new Reader(input, new AudioSampleSink(track), oldRate, resampler(oldRate), facts);
    } catch (error) {
      input.dispose();
      throw error;
    }
  }

  close(): void {
    this.input.dispose();
  }

  /** The sound from sample `from` up to sample `to`. Silent where the song has none. */
  async read(from: number, to: number): Promise<Stereo> {
    for await (const sound of this.stream(from, to - from)) return sound;
    throw new Error('Nothing read');
  }

  /**
   * The sound from sample `from` on, `size` samples at a time, without end: silence follows the song.
   * It is all decoded in one go. Some files hold noise that comes out a little different each time it
   * is decoded, so pieces from separate goes wouldn't join up exactly.
   * Fails where a file breaks off before its time, such as half a download.
   */
  async *stream(from: number, size: number): AsyncGenerator<Stereo, void> {
    const pieces = this.decode(this.rates.needs(from, from + size)[0] / this.oldRate - RUN_UP);
    let kept: Piece[] = [];
    let more = true;
    let reached = 0;
    const { duration } = this.facts;
    try {
      for (let start = from; ; start += size) {
        const [first, last] = this.rates.needs(start, start + size);
        kept = kept.filter((piece) => endOf(piece) > first);
        while (more && (kept.length === 0 || endOf(kept[kept.length - 1]) < last)) {
          const { value, done } = await pieces.next();
          if (done) more = false;
          else {
            reached = endOf(value);
            if (reached > first) kept.push(value);
          }
        }
        if (!more && last > reached + ROUNDED * this.oldRate && duration - reached / this.oldRate > MISSING && first / this.oldRate < duration) throw new Error('The file breaks off here');
        const side = (which: 0 | 1) => {
          const old = new Float32Array(last - first);
          for (const { sides, at } of kept) {
            if (at >= last) break;
            const skip = Math.max(0, first - at);
            old.set(sides[which].subarray(skip, Math.max(skip, last - at)), at + skip - first);
          }
          return this.rates.run(old, first, start, start + size);
        };
        yield [side(0), side(1)];
      }
    } finally {
      await pieces.return();
    }
  }

  /**
   * Goes through the whole file once, `seconds` at a time, keeping only one piece in memory. The two
   * sides are mixed into one, and the file's own rate is kept.
   */
  async *scan(seconds: number): AsyncGenerator<{ mono: Float32Array; rate: number }, void> {
    const rate = this.oldRate;
    const length = Math.round(seconds * rate);
    const total = Math.round(this.facts.duration * rate);
    let mono = new Float32Array(Math.min(length, total));
    let start = 0;
    for await (const { sides, at } of this.decode(0)) {
      for (let i = Math.max(0, -at); i < sides[0].length && at + i < total; i++) {
        while (at + i >= start + length) {
          yield { mono, rate };
          start += length;
          mono = new Float32Array(Math.min(length, total - start));
        }
        mono[at + i - start] = (sides[0][i] + sides[1][i]) / 2;
      }
    }
    if (mono.length > 0) yield { mono, rate };
  }

  /** Everything from a time in seconds to the end, in the file's own small pieces. */
  private async *decode(from: number): AsyncGenerator<Piece, void> {
    let next: number | undefined;
    for await (const sample of this.sink.samples(from)) {
      const { numberOfFrames, numberOfChannels, timestamp } = sample;
      const channel = (planeIndex: number) => {
        const data = new Float32Array(numberOfFrames);
        sample.copyTo(data, { planeIndex, format: 'f32-planar' });
        return data;
      };
      const left = channel(0);
      const sides: Stereo = [left, numberOfChannels > 1 ? channel(1) : left];
      sample.close();
      const said = Math.round(timestamp * this.oldRate);
      const at = next !== undefined && Math.abs(said - next) <= ROUNDED * this.oldRate ? next : said;
      next = at + numberOfFrames;
      yield { sides, at };
    }
  }
}

export const samplesAt = (seconds: number): number => Math.round(seconds * RATE);
