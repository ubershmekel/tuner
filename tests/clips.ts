/**
 * Every recording in raw-local and what the tuner must do with it. clip-checks.ts has the checks.
 * To add one, convert it with `ffmpeg -i x.mp4 -ac 1 -c:a pcm_s16le x.wav` and list it here.
 * Then add a cut below for the part that matters, and run `npm run cut-clips`.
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
  /**
   * Checks that Tune fails on purpose, by the start of their titles. They compare it with the raw detector, or allow less
   * than the hold rule does, and the owner has since asked for a reading that differs from both. docs/TODO.md has the
   * numbers. The limits are kept as they were until the owner decides. A check that starts passing must leave this list.
   */
  conflicts?: string[];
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
    conflicts: ['shows 195.96 Hz', 'shows 328.2 Hz', 'shows 329.73 Hz'],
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
    conflicts: ['E2 settles', 'G3 settles', 'B3 settles', 'E4 settles'],
  },
];

/** Recordings that Tune is not checked against, and why. */
export const waiting: Record<string, string> = {
  'horns-test-video.MOV': 'blown horns, checked in follow.test.ts and measure.test.ts',
  'piano-fixture.wav': 'piano from A0 to F6, checked note by note in steady-piano.test.ts',
  'guitar-fixture-hard-plucks.wav': 'strings plucked hard, with finger noise, checked note by note in steady-guitar.test.ts',
};

/**
 * Short pieces of the recordings above, each testing one thing. `npm run cut-clips` writes them to cutFolder.
 * What each must show comes from its recording, so only the notes are repeated here.
 */
export interface Cut {
  file: string;
  about: string;
  source: string;
  from: number;
  to: number;
  notes: string[];
  steadyFrames: number;
  /** As for the recording, but only what differs in this cut. */
  conflicts?: string[];
}

export const cutFolder = 'flac';

const cut = (file: string, about: string, source: string, from: number, to: number, notes: string[], steadyFrames: number, conflicts?: string[]): Cut =>
  ({ file, about, source, from, to, notes, steadyFrames, conflicts });

export const cuts: Cut[] = [
  cut('pluck-E2.flac', 'plucked five times', 'guitar-5plucks.wav', 0, 4.5, ['E2'], 170),
  cut('pluck-A2.flac', 'plucked five times', 'guitar-5plucks.wav', 7.6, 12.2, ['A2'], 150),
  cut('pluck-D3.flac', 'plucked five times', 'guitar-5plucks.wav', 14.2, 18.8, ['D3'], 155),
  cut('pluck-G3.flac', 'plucked five times', 'guitar-5plucks.wav', 20.2, 24.7, ['G3'], 160),
  cut('pluck-B3.flac', 'plucked five times', 'guitar-5plucks.wav', 25.8, 30.3, ['B3'], 150),
  cut('pluck-E4.flac', 'plucked five times', 'guitar-5plucks.wav', 31.9, 36.5, ['E4'], 160),
  cut('fade-E2.flac', 'a quiet room, then fading', 'guitar-notes-long.wav', 0, 9.8, ['E2'], 430),
  cut('fade-A2.flac', 'fading', 'guitar-notes-long.wav', 13.1, 22.2, ['A2'], 460),
  cut('fade-D3.flac', 'fading', 'guitar-notes-long.wav', 22.7, 30.2, ['D3'], 380),
  cut('fade-G3.flac', 'fading', 'guitar-notes-long.wav', 32.7, 37.8, ['G3'], 240),
  cut('fade-B3.flac', 'fading', 'guitar-notes-long.wav', 38.9, 42.9, ['B3'], 180),
  cut('fade-E4.flac', 'fading', 'guitar-notes-long.wav', 44.6, 47.7, ['E4'], 130),
  cut('tune-D3.flac', 'tuned up', 'guitar-fixture.wav', 4.6, 10.95, ['D3'], 280),
  cut('tune-B3.flac', 'tuned up', 'guitar-fixture.wav', 15.4, 22.4, ['B3'], 300),
  cut('tune-E4.flac', 'tuned up', 'guitar-fixture.wav', 23.1, 28.4, ['E4'], 210),
  cut('change-E2-A2.flac', 'changing string', 'guitar-fixture.wav', 28.85, 33, ['E2', 'A2'], 175, ['shows 82.43 Hz']),
];

/** The checks of the recording that fall inside a cut, with times moved to match it. */
export function clipOf({ file, about, source, from, to, notes, steadyFrames, conflicts = [] }: Cut): Clip {
  const whole = clips.find((c) => c.file === source)!;
  const at = (t: number) => t - from;
  const holds = (a: number, b: number) => a >= from && b <= to;
  return {
    file: `${cutFolder}/${file}`,
    about,
    notes,
    steadyFrames,
    conflicts: [...(whole.conflicts ?? []), ...conflicts],
    medians: whole.medians?.filter(([a, b]) => holds(a, b)).map(([a, b, hz]) => [at(a), at(b), hz]),
    ringing: whole.ringing
      ?.filter(([, pluck, , seconds]) => holds(pluck, pluck + seconds))
      .map(([name, pluck, end, seconds]) => [name, at(pluck), at(Math.min(end, to)), seconds]),
    replucked: whole.replucked
      ?.filter(([, plucks]) => holds(plucks[0]!, plucks.at(-1)!))
      .map(([name, plucks]) => [name, plucks.map(at)]),
    quiet: whole.quiet?.filter(([a, b]) => holds(a, b)).map(([a, b]) => [at(a), at(b)]),
  };
}
