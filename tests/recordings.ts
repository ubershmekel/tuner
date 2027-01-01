/**
 * Every recording in raw-local, and which notes are played when. `npm run score` plays each of them several ways.
 * To add one, convert it with `ffmpeg -i x.mp4 -ac 1 -c:a pcm_s16le x.wav` and list it here.
 * All times are seconds into the recording.
 */
export interface Recording {
  file: string;
  about: string;
  /** Start, end and name of each note, and until when it should stay undimmed. Empty if it cannot be scored yet. */
  notes: [from: number, to: number, name: string, liveUntil?: number][];
  /** Pegs were turned while strings rang, so movement is not a fault. */
  turning?: boolean;
  /** Spans in which nothing may be shown as live. */
  quiet?: [number, number][];
  /** Scored apart, and never tuned to. Recordings made from now on are best kept this way. */
  heldOut?: boolean;
}

export const folder = 'raw-local';

export const recordings: Recording[] = [
  {
    file: 'piano-fixture.wav',
    about: 'piano from A0 to F6',
    notes: [
      [1.23, 4.2, 'E3'], [4.57, 6.4, 'E4'], [6.68, 8.4, 'A4'], [8.63, 10.8, 'G♯4'], [11.6, 13.3, 'E4'],
      [15.22, 17.3, 'E4'], [18.13, 20.3, 'C2'], [20.5, 21.6, 'A1'], [21.82, 24.4, 'E1'], [24.6, 26.5, 'C1'],
      [26.73, 29.6, 'A0'], [29.8, 32.2, 'B0'], [32.43, 34.1, 'C1'], [35.3, 36.5, 'C1'], [38.02, 38.9, 'F6'],
      [39.08, 40.6, 'E6'], [41.17, 43.7, 'C6'], [44.35, 46.5, 'E5'], [47.47, 50.4, 'E4'],
    ],
  },
  {
    file: 'guitar-fixture-hard-plucks.wav',
    about: 'strings plucked hard, with finger noise between them',
    notes: [
      [0.28, 2.1, 'E2'], [2.23, 4, 'E2'], [4.16, 6.3, 'E2'], [6.78, 8.6, 'A2'], [8.91, 11, 'A2'],
      [11.28, 13, 'A2'], [13.54, 15.3, 'D3'], [15.51, 17.2, 'D3'], [17.44, 19.4, 'D3'], [20.19, 21.7, 'G3'],
      [21.94, 23.4, 'G3'], [24.14, 25.6, 'G3'], [25.81, 27.3, 'G3'], [27.49, 29, 'G3'], [29.56, 30.9, 'B3'],
      [31.59, 32.7, 'B3'], [33.61, 34.8, 'B3'], [35.36, 37, 'B3'], [37.39, 38.8, 'B3'], [39.43, 40.7, 'E4'],
      [40.99, 42.2, 'E4'], [42.46, 44.2, 'E4'], [44.89, 46.3, 'E4'],
    ],
  },
  {
    file: 'guitar-fixture.wav',
    about: 'tuning: strings plucked and retuned',
    turning: true,
    notes: [
      [1.43, 4.3, 'A2'], [5.93, 7, 'D3'], [9.56, 10.9, 'D3'], [11.19, 12.7, 'G3'], [12.89, 14.2, 'G3'],
      [15.46, 16.4, 'B3'], [21.33, 22.7, 'B3'], [23.19, 24, 'E4'], [27.43, 28.4, 'E4'], [28.94, 30.9, 'E2'],
      [31.73, 32.9, 'A2'],
    ],
  },
  {
    file: 'guitar-5plucks.wav',
    about: 'each string plucked five times',
    notes: [
      [0.168, 0.885, 'E2'], [0.885, 1.618, 'E2'], [1.618, 2.318, 'E2'], [2.318, 3.002, 'E2'], [3.002, 4.102, 'E2'],
      [8.102, 8.735, 'A2'], [8.735, 9.385, 'A2'], [9.385, 10.018, 'A2'], [10.018, 10.702, 'A2'], [10.702, 11.802, 'A2'],
      [14.668, 15.385, 'D3'], [15.385, 16.018, 'D3'], [16.018, 16.635, 'D3'], [16.635, 17.285, 'D3'], [17.285, 18.385, 'D3'],
      [20.552, 21.235, 'G3'], [21.235, 21.902, 'G3'], [21.902, 22.585, 'G3'], [22.585, 23.202, 'G3'], [23.202, 24.302, 'G3'],
      [26.118, 26.785, 'B3'], [26.785, 27.485, 'B3'], [27.485, 28.118, 'B3'], [28.118, 28.785, 'B3'], [28.785, 29.885, 'B3'],
      [32.385, 33.052, 'E4'], [33.052, 33.685, 'E4'], [33.685, 34.418, 'E4'], [34.418, 35.018, 'E4'], [35.018, 36.118, 'E4'],
    ],
  },
  {
    file: 'guitar-notes-long.wav',
    about: 'each string left to ring until inaudible',
    // Undimmed until the clearest partial is about 10 dB over the noise.
    notes: [
      [1.77, 11.5, 'E2', 9.77], [13.62, 23, 'A2', 22.12], [23.14, 30.9, 'D3', 30.14], [33.22, 39.3, 'G3', 37.72], [39.38, 45, 'B3', 42.88], [45.12, 48.4, 'E4', 47.62],
    ],
    quiet: [[0, 1.7], [49.2, Infinity]],
  },
  {
    file: 'horns-test-video.wav',
    about: 'blown horns that bend a lot, checked in follow.test.ts and held-sounds.test.ts',
    notes: [],
  },
];

export const notesOf = (file: string): Recording['notes'] => recordings.find((r) => r.file === file)!.notes;

/** Short pieces of the recordings above. `npm run cut-clips` writes them to cutFolder. */
export const cutFolder = 'flac';
export const cuts: [file: string, source: string, from: number, to: number][] = [
  ['pluck-E2.flac', 'guitar-5plucks.wav', 0, 4.5],
  ['pluck-A2.flac', 'guitar-5plucks.wav', 7.6, 12.2],
  ['pluck-D3.flac', 'guitar-5plucks.wav', 14.2, 18.8],
  ['pluck-G3.flac', 'guitar-5plucks.wav', 20.2, 24.7],
  ['pluck-B3.flac', 'guitar-5plucks.wav', 25.8, 30.3],
  ['pluck-E4.flac', 'guitar-5plucks.wav', 31.9, 36.5],
  ['fade-E2.flac', 'guitar-notes-long.wav', 0, 9.8],
  ['fade-A2.flac', 'guitar-notes-long.wav', 13.1, 22.2],
  ['fade-D3.flac', 'guitar-notes-long.wav', 22.7, 30.2],
  ['fade-G3.flac', 'guitar-notes-long.wav', 32.7, 37.8],
  ['fade-B3.flac', 'guitar-notes-long.wav', 38.9, 42.9],
  ['fade-E4.flac', 'guitar-notes-long.wav', 44.6, 47.7],
  ['tune-D3.flac', 'guitar-fixture.wav', 4.6, 10.95],
  ['tune-B3.flac', 'guitar-fixture.wav', 15.4, 22.4],
  ['tune-E4.flac', 'guitar-fixture.wav', 23.1, 28.4],
  ['change-E2-A2.flac', 'guitar-fixture.wav', 28.85, 33],
];

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const midiOf = (name: string): number => NAMES.indexOf(name.slice(0, -1)) + 12 * (Number(name.at(-1)) + 1);
export const nameOf = (midi: number): string => `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
