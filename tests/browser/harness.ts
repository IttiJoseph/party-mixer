/** Puts the audio code and some test helpers on `window.h`, for the Playwright tests. */
import { AudioBufferSource, BufferTarget, Mp4OutputFormat, Output } from 'mediabunny';
import { timeAt } from '../../src/audio/curve';
import { planMix, type MixPlan } from '../../src/audio/plan';
import { scheduleMix, type Style, type Track } from '../../src/audio/play';
import { prepareIncoming, type Prepared } from '../../src/audio/prepare';
import { Repeat } from '../../src/audio/repeat';
import { Reader } from '../../src/media/reader';
import type { Look } from '../../src/media/look';
import type { Sounds } from '../../src/media/media';
import { followsOn, type Choice, type Row, type Song } from '../../src/night/night';
import { planJoin, type Join, type Now } from '../../src/player/join';
import { Player } from '../../src/player/player';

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

/** A file made up on the spot: `sound` gives its loudness at each moment. */
interface MadeFile {
  duration: number;
  /** A steady tone, which shows every gap and jump. */
  hz?: number;
  /** Clicks at this speed, from time 0, which show whether beats are in step. */
  bpm?: number;
  /** Whether the app knows where its bars start. */
  known?: boolean;
  /** The speed the app thinks it has. */
  grid?: number;
  /** How long it takes to get at the sound, in milliseconds. */
  slow?: number;
  /** The same in seconds of music, however fast the night is played. */
  lag?: number;
  /** Reading fails from this moment on. */
  breaks?: number;
}

interface Night {
  files: Record<string, MadeFile>;
  queue: { file: string; start?: number; end?: number; choice?: Choice }[];
  seconds: number;
  /** Milliseconds to wait at each quarter of a second of music, for what is being fetched. */
  pace?: number;
  /** What the host does, and when. */
  acts?: { at: number; skip?: true; jump?: number; insert?: { file: string; start?: number; end?: number }; remove?: number; clear?: true }[];
}

const RATE = 48000;

function soundOf({ duration, hz = 0, bpm, breaks = Infinity }: MadeFile, from: number, to: number): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  if (to / RATE > breaks) throw new Error('This file is broken here');
  const data = new Float32Array(to - from);
  for (let i = 0; i < data.length; i++) {
    const t = (from + i) / RATE;
    if (t < 0 || t >= duration) continue;
    if (bpm) {
      const since = t % (60 / bpm);
      if (since < CLICK_SECONDS) data[i] = 0.6 * Math.exp(-since / CLICK_DECAY) * Math.sin(2 * Math.PI * CLICK_HZ * since);
    } else data[i] = 0.4 * Math.sin(2 * Math.PI * hz * t);
  }
  return [data, data.slice()];
}

/** Plays a made-up night with the app's own player, faster than it would sound. */
async function playNight({ files, queue, seconds, acts = [], pace = 4 }: Night) {
  const context = new OfflineAudioContext(2, seconds * RATE, RATE);
  let isRunning = false;
  const wait = async ({ slow = 0, lag = 0 }: MadeFile) => {
    const from = context.currentTime;
    await new Promise((done) => setTimeout(done, slow));
    while (isRunning && context.currentTime < from + lag) await new Promise((done) => setTimeout(done, 1));
  };
  const sounds: Sounds = {
    read: async (name, from, to) => (await wait(files[name]), soundOf(files[name], from, to)),
    stream: (name, from, size) => {
      let at = from;
      return { next: async () => (await wait(files[name]), (at += size), soundOf(files[name], at - size, at)), close() {} };
    },
  };
  const lookOf = (name: string): Look | undefined => {
    const { duration, grid: said = 120, bpm = said, known } = files[name];
    if (!known) return undefined;
    const grid = { bpm, firstBar: 0 };
    const bars = Math.floor((duration * bpm) / 240);
    const phrases = Array.from({ length: Math.floor(bars / 8) }, (_, i) => ({ bar: 1 + 8 * i, bars: 8, change: 1 }));
    const stretch = { from: 0, to: duration, grid, sure: Array.from({ length: bars }, () => 0.99), phrases, confidence: 1 };
    return { duration, levels: new Uint8Array(Math.ceil(duration * 200)).fill(200), gain: 1, feel: [], stretches: [stretch as never], chapters: [] };
  };
  const looks = new Map(Object.keys(files).map((name) => [name, lookOf(name)]));
  const side = (song: Song) => ({ song, look: looks.get(song.file) });
  let made = 0;
  const rowOf = ({ file, start = 0, end }: { file: string; start?: number; end?: number }): Row => ({
    key: `${file}${++made}`,
    title: file,
    file,
    start,
    end: end ?? files[file].duration,
    whole: start === 0 && end === undefined,
  });
  const choices = new Map<string, Choice>();
  let rows = queue.map((item) => {
    const row = rowOf(item);
    if (item.choice) choices.set(row.key, item.choice);
    return row;
  });
  const usual = new Map<string, Join | 'recorded'>();
  const failed: string[] = [];
  const log: { at: number; row: string; style?: string; leave?: number; start?: number; overlap?: number; curve?: MixPlan['curve'] }[] = [];
  const plan = (a: Song, b: Song, now?: Now) => planJoin(side(a), side(b), choices.get((b as Row).key) ?? {}, now);
  const player: Player = new Player(context, context.destination, sounds, {
    next: () => rows.find(({ file }) => !failed.includes(file)),
    join: (a, b) => {
      const pair = `${(a as Row).key}|${(b as Row).key}`;
      if (!usual.has(pair)) usual.set(pair, followsOn(a, b) ? 'recorded' : plan(a, b));
      return usual.get(pair)!;
    },
    plan,
    duration: (name) => files[name].duration,
    gain: () => 1,
    took: (row) => {
      rows = rows.filter(({ key }) => key !== row.key);
      const { style, leave, start, plan: mix } = coming ?? {};
      log.push({ at: context.currentTime, row: row.title, style, leave, start, overlap: mix?.overlap, curve: mix?.curve });
    },
    failed: (file) => failed.push(file),
    changed: () => {},
  });
  let coming: Partial<Join> | undefined;
  const on: { at: number; row?: string }[] = [];
  /** Where in its file the song that is on is, every quarter of a second. */
  const heard: number[] = [];

  await player.start(rows.shift()!);
  isRunning = true;
  for (let at = 0.25; at < seconds; at += 0.25) {
    void context.suspend(at).then(async () => {
      for (const act of acts.filter((one) => Math.abs(one.at - at) < 0.01)) {
        if (act.skip) player.skip();
        if (act.jump) void player.jump(act.jump);
        if (act.insert) rows = [rowOf(act.insert), ...rows];
        if (act.remove !== undefined) rows = rows.filter((_, i) => i !== act.remove);
        if (act.clear) rows = [];
      }
      const next = player.nextJoin?.join;
      coming = typeof next === 'object' ? next : { style: next as never };
      player.tick();
      if (on.at(-1)?.row !== player.on?.title) on.push({ at, row: player.on?.title });
      if (acts.length > 0) heard.push(player.position);
      // Real time passes for whatever is being fetched, a little of it for each moment of music.
      await new Promise((done) => setTimeout(done, pace));
      await context.resume();
    });
  }
  return { audio: await context.startRendering(), log, on, heard, failed, late: player.late, left: rows.map(({ title }) => title) };
}

/** The longest silence and the sharpest jump between two moments. A clean tone has neither. */
function flaws(buffer: AudioBuffer, from: number, to: number): { silence: number; jump: number; jumpAt: number } {
  const data = buffer.getChannelData(0);
  let [run, silence, jump, jumpAt] = [0, 0, 0, 0];
  for (let i = Math.round(from * RATE) + 2; i < to * RATE; i++) {
    run = Math.abs(data[i]) < 1e-4 ? run + 1 : 0;
    silence = Math.max(silence, run / RATE);
    // How far a sample is from where the two before it were heading.
    const off = Math.abs(data[i] - 2 * data[i - 1] + data[i - 2]);
    if (off > jump) [jump, jumpAt] = [off, i / RATE];
  }
  return { silence, jump, jumpAt };
}

/** A file with a tone in it that says it is `seconds` long, but breaks off halfway, like a download that stopped. */
async function halfFile(seconds: number): Promise<Blob> {
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const source = new AudioBufferSource({ codec: 'aac', bitrate: 128_000 });
  output.addAudioTrack(source);
  await output.start();
  await source.add(tone(100, seconds, RATE));
  await output.finalize();
  const { buffer } = output.target as BufferTarget;
  return new Blob([buffer!.slice(0, buffer!.byteLength / 2)]);
}

const helpers = { halfFile, playNight, flaws, clicks, clickTimes, tone, peak, planMix, prepareIncoming, scheduleMix, renderMix, timeAt, Repeat, Reader };

declare global {
  interface Window {
    h: typeof helpers;
  }
}

window.h = helpers;
