import { median, PitchDetector, READINGS_PER_SECOND, type TrackedPitch } from '../src/engine';

/** A string left ringing while its peg is turned: from the pluck until a finger stops it, and its name. */
export type Ring = [from: number, to: number, name: string];

/**
 * Recordings of whole tunings with a good tuner. Every string starts on one side of its note and is nudged towards it, so
 * the display must go one way, without delay. 1 is up and -1 is down.
 */
export const sessions: Record<string, { way: 1 | -1; rings: Ring[] }> = {
  'guitar-tune-up.wav': {
    way: 1,
    rings: [
      [2.43, 3.93, 'E2'], [4.05, 4.51, 'E2'], [4.7, 5.48, 'E2'], [5.7, 6.63, 'E2'], [6.86, 8.71, 'E2'],
      [10.58, 11.6, 'A2'], [11.83, 12.32, 'A2'], [12.5, 13.16, 'A2'], [13.32, 14.7, 'A2'], [14.88, 18.9, 'A2'],
      [20.8, 21.41, 'D3'], [21.6, 22.7, 'D3'], [22.9, 24.06, 'D3'], [24.25, 25.33, 'D3'], [25.53, 27.01, 'D3'], [27.2, 31.41, 'D3'],
      [33.21, 33.9, 'G3'], [34.06, 34.71, 'G3'], [34.95, 35.83, 'G3'], [36.03, 37.01, 'G3'], [37.18, 37.9, 'G3'], [38.06, 39.86, 'G3'],
      [40.15, 42.06, 'G3'],
      [44.31, 45.55, 'B3'], [45.71, 46.48, 'B3'], [46.68, 47.38, 'B3'], [47.55, 48.33, 'B3'], [48.6, 49.66, 'B3'], [49.83, 50.43, 'B3'],
      [50.58, 52.26, 'B3'], [52.41, 54.56, 'B3'],
      [55.36, 56.21, 'E4'], [56.33, 57.1, 'E4'], [57.25, 57.93, 'E4'], [58.13, 58.8, 'E4'], [58.93, 61.6, 'E4'],
    ],
  },
  'guitar-tune-down.wav': {
    way: -1,
    rings: [
      [2.26, 4.35, 'E2'], [4.51, 5.56, 'E2'], [5.76, 6.73, 'E2'], [6.93, 8.35, 'E2'], [8.55, 11.28, 'E2'], [11.6, 14.11, 'E2'],
      [15.45, 16.63, 'A2'], [16.81, 17.6, 'A2'], [17.75, 18.53, 'A2'], [18.79, 19.93, 'A2'], [20.13, 21.48, 'A2'], [21.68, 24.65, 'A2'],
      [25.76, 26.66, 'D3'], [26.81, 27.86, 'D3'], [28.03, 28.76, 'D3'], [28.93, 30.15, 'D3'], [30.35, 31.16, 'D3'], [31.33, 32.55, 'D3'],
      [34.51, 35.03, 'G3'], [35.25, 35.91, 'G3'], [36.06, 36.46, 'G3'], [36.65, 37.3, 'G3'], [37.48, 38.2, 'G3'], [38.36, 39.36, 'G3'],
      [39.55, 40.58, 'G3'], [40.76, 42.43, 'G3'],
      [43.83, 44.43, 'B3'], [44.58, 45.66, 'B3'], [45.81, 46.61, 'B3'], [46.78, 47.8, 'B3'], [47.98, 48.9, 'B3'], [49.08, 49.91, 'B3'],
      [50.06, 50.85, 'B3'], [51.21, 52.6, 'B3'],
      [53.41, 54.13, 'E4'], [54.31, 54.91, 'E4'], [55.08, 55.7, 'E4'], [55.85, 56.55, 'E4'], [56.66, 57.28, 'E4'], [57.43, 58, 'E4'],
      [58.16, 59.23, 'E4'], [59.43, 60.26, 'E4'], [60.4, 62.5, 'E4'], [62.73, 64.6, 'E4'],
    ],
  },
};

/** The pitch is not judged until this long after a pluck, which bends the string and hides the pitch at first. */
const JUDGED_AFTER = 0.25;
/** Nor in the last moment, when a finger may already be on the string. */
const JUDGED_UNTIL = 0.05;
/** Further from the truth than this, the display has not followed the peg. */
const FOLLOWED_CENTS = 3;
/** Further than this, it is another note. */
const WRONG_CENTS = 60;

export interface RingResult {
  name: string;
  from: number;
  /** Seconds with the wrong note on the screen, or none, out of `judged`. */
  wrong: number;
  judged: number;
  /** Average distance from the true pitch in cents, while the right note is shown. */
  error: number;
  /** Seconds that the right note was shown more than FOLLOWED_CENTS from the true pitch. */
  behind: number;
  /** The furthest the display went back against the way the peg was turned, in cents, until the next pluck of this string. */
  back: number;
  /** How far the true pitch itself went back. A hard pluck sags by a few cents. */
  trueBack: number;
}

/**
 * The true pitch as a MIDI number, by listening to the sound on both sides of each moment, which a live tuner cannot.
 * NaN where it is not clear. It uses only the plain detector, so Tune is not judged by itself.
 */
export function truePitch(samples: Float32Array, sampleRate: number, [from, to]: Ring): (time: number) => number {
  const detector = new PitchDetector(sampleRate);
  const half = detector.windowSize >> 1;
  const all: number[] = [];
  const first = from + half / sampleRate;
  for (let t = first; t < to - half / sampleRate; t += 1 / READINGS_PER_SECOND) {
    const start = Math.round(t * sampleRate) - half;
    const { frequency, confidence } = detector.detect(samples.subarray(start, start + detector.windowSize));
    all.push(frequency !== null && confidence > 0.8 ? 69 + 12 * Math.log2(frequency / 440) : NaN);
  }
  const typical = median(all.filter((p) => !Number.isNaN(p)));
  return (time) => {
    const i = Math.max(0, Math.min(all.length - 1, Math.round((time - first) * READINGS_PER_SECOND)));
    return median(all.slice(Math.max(0, i - 3), i + 4).filter((p) => Math.abs(p - typical) < 0.5));
  };
}

/** What was displayed at a moment: enough of an EngineReading to judge it. */
export type Displayed = { raw: { time: number }; pitch: Pick<TrackedPitch, 'note' | 'cents' | 'live' | 'settled'> | null };

/** `truths` are from truePitch, one for each ring. */
export function ringResults(readings: Displayed[], truths: ((time: number) => number)[], { way, rings }: { way: 1 | -1; rings: Ring[] }): RingResult[] {
  return rings.map(([from, to, name], i) => {
    const truth = truths[i]!;
    const next = rings[i + 1];
    const until = next?.[2] === name ? next[0] : to;
    const seen = readings.flatMap(({ raw, pitch }) => {
      if (raw.time < from || raw.time >= until) return [];
      return [{ time: raw.time, pitch: pitch?.live && pitch.settled ? pitch.note + pitch.cents / 100 : null }];
    });
    const judged = seen.filter((s) => s.time >= from + JUDGED_AFTER && s.time < to - JUDGED_UNTIL && !Number.isNaN(truth(s.time)));
    const errors = judged.map((s) => (s.pitch === null ? Infinity : 100 * Math.abs(s.pitch - truth(s.time)))).filter((e) => e < WRONG_CENTS);
    const back = furthestBack(seen.flatMap(({ time, pitch }) => (pitch === null || time < from + JUDGED_AFTER ? [] : [pitch * way])));
    return {
      name,
      from,
      wrong: (judged.length - errors.length) / READINGS_PER_SECOND,
      judged: judged.length / READINGS_PER_SECOND,
      error: errors.reduce((sum, e) => sum + e, 0) / Math.max(1, errors.length),
      behind: errors.filter((e) => e > FOLLOWED_CENTS).length / READINGS_PER_SECOND,
      back: Math.min(WRONG_CENTS, back),
      trueBack: furthestBack(judged.map((s) => truth(s.time) * way)),
    };
  });
}

/** The most that a rising pitch falls below its highest point so far, in cents. */
function furthestBack(pitches: number[]): number {
  let highest = -Infinity;
  let back = 0;
  for (const pitch of pitches) {
    highest = Math.max(highest, pitch);
    back = Math.max(back, 100 * (highest - pitch));
  }
  return back;
}
