/** Puts the audio code and some test helpers on `window.h`, for the Playwright tests. */
import { timeAt } from '../../src/audio/curve';
import { planMix, type MixPlan } from '../../src/audio/plan';
import { scheduleMix, type Style, type Track } from '../../src/audio/play';
import { prepareIncoming, type Prepared } from '../../src/audio/prepare';
import { Repeat } from '../../src/audio/repeat';
import { Reader } from '../../src/media/reader';

const CLICK_SECONDS = 0.03;
const CLICK_DECAY = 0.006;
const CLICK_HZ = 1000;
const SEARCH = 0.08;

/** Short decaying tones, one on every beat from `firstBeat` on. */
function clicks(bpm: number, seconds: number, firstBeat: number, sampleRate: number, channels: number): AudioBuffer {
  const buffer = new AudioBuffer({ length: Math.round(seconds * sampleRate), sampleRate, numberOfChannels: channels });
  const data = new Float32Array(buffer.length);
  for (let beat = firstBeat; beat < seconds; beat += 60 / bpm) {
    const start = Math.round(beat * sampleRate);
    for (let i = 0; i < CLICK_SECONDS * sampleRate && start + i < data.length; i++) {
      const t = i / sampleRate;
      data[start + i] = 0.6 * Math.exp(-t / CLICK_DECAY) * Math.sin(2 * Math.PI * CLICK_HZ * t);
    }
  }
  for (let c = 0; c < channels; c++) buffer.copyToChannel(data, c);
  return buffer;
}

/** Start of the loudest 1 ms within 80 ms of `expected`, in seconds. */
function loudest(data: Float32Array, sampleRate: number, expected: number): number {
  const width = Math.round(sampleRate / 1000);
  const from = Math.max(0, Math.round((expected - SEARCH) * sampleRate));
  const to = Math.min(data.length - width, Math.round((expected + SEARCH) * sampleRate));
  let best = from;
  let most = 0;
  for (let start = from; start <= to; start++) {
    let energy = 0;
    for (let i = start; i < start + width; i++) energy += data[i] ** 2;
    if (energy > most) {
      most = energy;
      best = start;
    }
  }
  return best / sampleRate;
}

/** The measured time of the click nearest each expected time. */
function clickTimes(buffer: AudioBuffer, expected: number[]): number[] {
  // The loudest moment is a little after a click starts; an untouched click shows by how much.
  const { sampleRate } = buffer;
  const reference = clicks(60, 0.5, 0.2, sampleRate, 1);
  const lag = loudest(reference.getChannelData(0), sampleRate, 0.2) - 0.2;
  const data = buffer.getChannelData(0);
  return expected.map((time) => loudest(data, sampleRate, time + lag) - lag);
}

/** An unbroken mono tone. */
function tone(hz: number, seconds: number, sampleRate: number): AudioBuffer {
  const buffer = new AudioBuffer({ length: Math.round(seconds * sampleRate), sampleRate, numberOfChannels: 1 });
  buffer.getChannelData(0).forEach((_, i, data) => (data[i] = 0.5 * Math.sin((2 * Math.PI * hz * i) / sampleRate)));
  return buffer;
}

/** The loudest sample between two times, in seconds. */
function peak(buffer: AudioBuffer, from: number, to: number): number {
  const data = buffer.getChannelData(0).subarray(Math.round(from * buffer.sampleRate), Math.round(to * buffer.sampleRate));
  return data.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
}

/** `seconds` of a scheduled mix, rendered at 48 kHz. */
async function renderMix(
  a: Track,
  b: Track,
  plan: MixPlan,
  prepared: Prepared,
  timing: { when: number; leadIn: number },
  seconds: number,
  style?: Style,
): Promise<{ audio: AudioBuffer; mixAt: number; endsAt: number }> {
  const context = new OfflineAudioContext(2, Math.ceil(seconds * 48000), 48000);
  const { mixAt, endsAt } = scheduleMix(context, context.destination, a, b, plan, prepared, timing, style);
  return { audio: await context.startRendering(), mixAt, endsAt };
}

const helpers = { clicks, clickTimes, tone, peak, planMix, prepareIncoming, scheduleMix, renderMix, timeAt, Repeat, Reader };

declare global {
  interface Window {
    h: typeof helpers;
  }
}

window.h = helpers;
