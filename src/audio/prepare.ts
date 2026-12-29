import SignalsmithStretch from '../vendor/signalsmith-stretch.mjs';
import { positionAt, segments } from './curve';
import type { MixPlan } from './plan';

/** Seconds of song copied either side of what is played, for the stretcher to read around it. */
const MARGIN = 0.5;
/**
 * Seconds rendered before the blend starts, then cut off. The stretcher starts
 * cold and takes about 50 ms to reach full level, which would swallow the first
 * beat. This is four times that.
 */
const LEAD_IN = 0.2;
/** The join with the original is measured this long after the glide ends. */
const JOIN_AFTER_GLIDE = 0.5;
const JOIN_WINDOW = 0.4;
const JOIN_SEARCH = 0.015;

/** The library's default time map entry, switched on. */
const TIME_MAP_DEFAULTS = {
  active: true,
  semitones: 0,
  tonalityHz: 8000,
  formantSemitones: 0,
  formantCompensation: false,
  formantBaseHz: 0,
  loopStart: 0,
  loopEnd: 0,
};

export interface Prepared {
  /** Song B from the start of the blend, at the matched tempo and then gliding to natural speed. */
  audio: AudioBuffer;
  /** Seconds to add to the original's position so it lines up with `audio`. */
  joinOffset: number;
}

/** Renders the changing-speed part of the incoming song ahead of time. */
export async function prepareIncoming(song: AudioBuffer, plan: MixPlan): Promise<Prepared> {
  const audio = await stretch(song, plan);
  return { audio, joinOffset: plan.joinsOriginal ? findJoinOffset(audio, song, plan) : 0 };
}

async function stretch(song: AudioBuffer, { startB, curve, renderSeconds }: MixPlan): Promise<AudioBuffer> {
  const { sampleRate } = song;
  const length = Math.round(renderSeconds * sampleRate);
  const lead = Math.round(LEAD_IN * sampleRate);
  const leadSeconds = lead / sampleRate;
  const context = new OfflineAudioContext(2, lead + length, sampleRate);
  const node = await SignalsmithStretch(context, {
    numberOfInputs: 0,
    numberOfOutputs: 1,
    outputChannelCount: [2],
  });

  const from = Math.max(0, Math.floor((startB - leadSeconds * curve.rate - MARGIN) * sampleRate));
  const end = startB + positionAt(curve, renderSeconds) + MARGIN;
  const to = Math.min(song.length, Math.ceil(end * sampleRate));
  // Copies of just the part needed, because the node may take ownership of the memory it is given.
  // A mono song stays one channel here; the node plays it from both.
  const channels = Array.from({ length: song.numberOfChannels }, (_, c) => song.getChannelData(c).slice(from, to));
  await node.addBuffers(channels);

  // The curve starts after the lead-in, and the first piece reaches back to cover it at the same
  // speed. Where that runs back past the start of the song, the node plays silence.
  const songStart = startB - from / sampleRate;
  const [first, ...rest] = segments(curve, songStart);
  const timeMap = [
    { output: 0, input: songStart - leadSeconds * curve.rate, rate: first.rate },
    ...rest.map((segment) => ({ ...segment, output: segment.output + leadSeconds })),
  ];
  await node.setTimeMap(timeMap.map((segment) => ({ ...TIME_MAP_DEFAULTS, ...segment })));

  node.connect(context.destination);
  return dropStart(await context.startRendering(), lead);
}

/** A copy of `audio` without its first `samples` samples. */
function dropStart(audio: AudioBuffer, samples: number): AudioBuffer {
  const { numberOfChannels, sampleRate } = audio;
  const rest = new AudioBuffer({ numberOfChannels, sampleRate, length: audio.length - samples });
  for (let c = 0; c < numberOfChannels; c++) rest.copyToChannel(audio.getChannelData(c).subarray(samples), c);
  return rest;
}

/**
 * The stretched audio runs a few milliseconds off the original even at natural
 * speed. Finds the shift at which the two match best, shortly after the glide.
 */
function findJoinOffset(audio: AudioBuffer, song: AudioBuffer, { startB, curve }: MixPlan): number {
  const { sampleRate } = song;
  const join = curve.hold + curve.glide + JOIN_AFTER_GLIDE;
  const position = startB + positionAt(curve, join);
  const at = Math.round(join * sampleRate);
  const originalAt = Math.round(position * sampleRate);
  const length = Math.round(JOIN_WINDOW * sampleRate);
  const reach = Math.round(JOIN_SEARCH * sampleRate);
  const channels = Array.from({ length: audio.numberOfChannels }, (_, c) => ({
    prepared: audio.getChannelData(c).subarray(at, at + length),
    original: song.getChannelData(c % song.numberOfChannels),
  }));

  let bestShift = 0;
  let bestScore = 0;
  for (let shift = -reach; shift <= reach; shift++) {
    let dot = 0;
    let energy = 0;
    for (const { prepared, original } of channels) {
      for (let i = 0; i < length; i++) {
        const value = original[originalAt + shift + i];
        dot += prepared[i] * value;
        energy += value * value;
      }
    }
    // The prepared audio's own energy is the same for every shift, so it is left out.
    const score = energy > 0 ? dot / Math.sqrt(energy) : 0;
    if (score > bestScore) {
      bestScore = score;
      bestShift = shift;
    }
  }
  // Silence gives no score at any shift, and needs no correction.
  return bestScore > 0 ? (originalAt + bestShift) / sampleRate - position : 0;
}
