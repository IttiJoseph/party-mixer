/** Types for the parts of the vendored library that this app uses. */

/** One entry of the node's time map: from `output` seconds on, play from `input` at `rate`. */
export interface TimeMapSegment {
  active: boolean;
  output: number;
  input: number;
  rate: number;
  semitones: number;
  tonalityHz: number;
  formantSemitones: number;
  formantCompensation: boolean;
  formantBaseHz: number;
  loopStart: number;
  loopEnd: number;
}

export interface StretchNode extends AudioWorkletNode {
  /** Appends audio, one array per channel. Resolves to the stored length in seconds. */
  addBuffers(channels: Float32Array[]): Promise<number>;
  /** Replaces the whole time map. Added for this app. */
  setTimeMap(segments: TimeMapSegment[]): Promise<number>;
}

export default function SignalsmithStretch(
  context: BaseAudioContext,
  options?: AudioWorkletNodeOptions,
): Promise<StretchNode>;
