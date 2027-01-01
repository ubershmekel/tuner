import { fftSettings, originalSettings, tuneSettings, type EngineModeSettings } from '../engine';

interface Algorithm {
  name: string;
  hint: string;
  settings: EngineModeSettings;
}

/** The algorithms for Tune that Settings offers, in order. */
export const algorithms = {
  rules: { name: 'Rules', hint: 'Follows each overtone, and ignores what looks like a finger or noise.', settings: tuneSettings },
  original: { name: 'Original', hint: 'The first version: the pitch of the whole wave, lightly smoothed.', settings: originalSettings },
  fft: { name: 'Raw FFT', hint: 'Whatever each FFT says, with no smoothing. It will jitter, and Steadiness does nothing.', settings: fftSettings },
} satisfies Record<string, Algorithm>;

export type AlgorithmId = keyof typeof algorithms;
