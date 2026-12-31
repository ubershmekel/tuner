/**
 * Every recording in raw-local and what the tuner must do with it. clips.test.ts runs them all.
 * To add one, convert it with `ffmpeg -i x.mp4 -ac 1 -c:a pcm_s16le x.wav` and list it here.
 * All times are seconds into the recording.
 */
export interface Clip {
  file: string;
  /** What this recording is for. */
  about: string;
  /** Each change of note, in order. No other note may ever be shown. */
  notes: string[];
  /** Fewest frames the steadiness check must cover, so it cannot pass by skipping most of the clip. */
  steadyFrames: number;
  /** Median pitch between two times: from, to, Hz. */
  medians?: [number, number, number][];
  /** Strings left to ring: name, pluck, end, and how many seconds the note must stay live. */
  ringing?: [string, number, number, number][];
  /** The same string plucked repeatedly. The reading must not be nudged. */
  replucked?: [string, number[]][];
  /** Spans in which nothing may be shown as live. */
  quiet?: [number, number][];
}

export const clips: Clip[] = [
  {
    file: 'guitar-fixture.wav',
    about: 'tuning: strings plucked and retuned',
    notes: ['E2', 'A2', 'D3', 'G3', 'B3', 'E4', 'E2', 'A2'],
    steadyFrames: 1200,
    medians: [
      [1.6, 4.2, 110.06],
      [4.8, 5.8, 145.85],
      [9.7, 10.8, 146.85],
      [11.4, 15.2, 195.96],
      [15.7, 16.3, 245.7],
      [21.5, 22.3, 246.9],
      [23.4, 24.0, 328.2],
      [27.6, 28.3, 329.73],
      [29.1, 30.9, 82.43],
    ],
  },
  {
    file: 'guitar-notes-long.wav',
    about: 'fading: each string left to ring until inaudible',
    notes: ['E2', 'A2', 'D3', 'G3', 'B3', 'E4'],
    steadyFrames: 1200,
    // Live until the clearest partial is about 10 dB over the noise.
    ringing: [
      ['E2', 1.77, 11.5, 8],
      ['A2', 13.62, 23, 8.5],
      ['D3', 23.14, 30.9, 7],
      ['G3', 33.22, 39.3, 4.5],
      ['B3', 39.38, 45, 3.5],
      ['E4', 45.12, 48.4, 2.5],
    ],
    quiet: [[0, 1.7], [49.2, Infinity]],
  },
  {
    file: 'guitar-5plucks.wav',
    about: 'plucking: each string plucked five times',
    notes: ['E2', 'A2', 'D3', 'G3', 'B3', 'E4'],
    steadyFrames: 900,
    replucked: [
      ['E2', [0.168, 0.885, 1.618, 2.318, 3.002]],
      ['A2', [8.102, 8.735, 9.385, 10.018, 10.702]],
      ['D3', [14.668, 15.385, 16.018, 16.635, 17.285]],
      ['G3', [20.552, 21.235, 21.902, 22.585, 23.202]],
      ['B3', [26.118, 26.785, 27.485, 28.118, 28.785]],
      ['E4', [32.385, 33.052, 33.685, 34.418, 35.018]],
    ],
  },
];

/** Recordings with nothing to check yet, and why. */
export const waiting: Record<string, string> = {
  'horns-test-video.MOV': 'for Measure and Spectrum, which are not built',
};
