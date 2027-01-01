import type { Displayed } from './tuning-sessions';

/** Cents from the note at each moment. The string is plucked at 0.2 s. */
type Turn = (time: number) => number;

const part = (time: number, from: number, seconds: number) => Math.min(1, Math.max(0, (time - from) / seconds));
const clicks = (cents: number, seconds: number, count: number, every: number): Turn => (time) =>
  Array.from({ length: count }, (_, i) => cents * part(time, 0.8 + every * i, seconds)).reduce((a, b) => a + b) - cents * count;

/**
 * How the owner turns a peg while the string rings: ratcheting in quick clicks, or one wide turn. The recordings have few
 * turns this quick, and the score did not notice that every algorithm froze in them and then skipped the middle.
 */
export const quickTurns: Record<string, Turn> = {
  'clicks of 15 cents': clicks(15, 0.06, 5, 0.35),
  'clicks of 25 cents': clicks(25, 0.1, 4, 0.45),
  'clicks of 40 cents': clicks(40, 0.1, 3, 0.55),
  '2.5 notes in 2.5 s': (time) => 250 * part(time, 0.6, 2.5) - 250,
  '2.5 notes in 1 s': (time) => 250 * part(time, 0.8, 1) - 250,
  '60 cents down in 0.5 s': (time) => 60 - 60 * part(time, 0.8, 0.5),
};
export const quickStrings: [name: string, hz: number, midi: number][] = [['E2', 82.41, 40], ['G3', 196, 55]];

/** The sound of it. `rough` is how many cents each overtone jitters by itself, as if a hand rested on the string. */
export function quickTurn(hz: number, turn: Turn, rate: number, rough = 0, { seconds = 3.3, levels = [0.5, 1, 0.6, 0.4, 0.2], decay = 0.8 } = {}): Float32Array {
  const phases = levels.map(() => 0);
  const jitter = levels.map(() => 0);
  let seed = 5;
  const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1;
  return Float32Array.from({ length: seconds * rate }, (_, i) => {
    const time = i / rate;
    if (time < 0.2) return 0;
    if (i % 480 === 0) for (const k of jitter.keys()) jitter[k] = jitter[k]! * 0.8 + rough * rand();
    let wave = 0;
    for (const [k, level] of levels.entries()) {
      phases[k]! += (2 * Math.PI * hz * (k + 1) * 2 ** ((turn(time) + jitter[k]!) / 1200)) / rate;
      wave += level * Math.exp(-decay * (1 + 0.3 * k) * (time - 0.2)) * Math.sin(phases[k]!);
    }
    return 0.1 * Math.min(1, (time - 0.2) / 0.004) * wave + 0.0004 * rand();
  });
}

/** The owner's idea: a sound sliding from 400 to 200 Hz, whose pitch is known exactly at every moment. */
export const sweepFrom = { hz: 400, midi: 69 + 12 * Math.log2(400 / 440) };
export const sweepSounds: Record<string, number[]> = { 'pure sine': [1], overtones: [0.5, 1, 0.6, 0.4, 0.2] };
/** Starts sliding at 0.8 s and takes this long. */
export const sweep = (seconds: number): Turn => (time) => 1200 * Math.log2(1 - 0.5 * part(time, 0.8, seconds));
export const sweepSound = (seconds: number, levels: number[], rate: number): Float32Array =>
  quickTurn(sweepFrom.hz, sweep(seconds), rate, 0, { seconds: seconds + 1.8, levels, decay: 0.1 });

export interface QuickResult {
  /** Cents the display jumped over: whatever it moved by more than SEEN_CENTS from one reading to the next. */
  skipped: number;
  /** Longest time it stood still, in seconds, while more than 4 cents from where the string was. */
  stuck: number;
  /** Average cents from the true pitch. */
  error: number;
  /** Readings without a value to show. */
  blank: number;
}

/** 6 cents 60 times a second is 360 a second, about as quickly as an eye can follow the graph. */
const SEEN_CENTS = 6;

export function quickResult(readings: Displayed[], turn: Turn, midi: number): QuickResult {
  const during = readings.filter((r) => r.raw.time > 0.6);
  const shown = during.flatMap(({ raw, pitch }) => (pitch?.settled ? [{ time: raw.time, cents: 100 * (pitch.note - midi) + pitch.cents }] : []));
  let [skipped, still, stuck, error] = [0, 0, 0, 0];
  for (const [i, { time, cents }] of shown.entries()) {
    const step = Math.abs(cents - (shown[i - 1]?.cents ?? cents));
    // A reading is about 0.05 s old, because that is the middle of the sound it was heard in.
    const off = Math.abs(cents - turn(time - 0.05));
    skipped += Math.max(0, step - SEEN_CENTS);
    still = step < 0.1 && off > 4 ? still + 1 / 60 : 0;
    stuck = Math.max(stuck, still);
    error += off / shown.length;
  }
  return { skipped, stuck, error, blank: during.length - shown.length };
}
