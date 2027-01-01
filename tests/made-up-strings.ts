import type { Ring } from './tuning-sessions';

interface Instrument {
  strings: [name: string, midi: number][];
  /** Level of each overtone, the fundamental first. */
  overtones: number[];
  /** How quickly the sound dies, per second. Each higher overtone goes faster. */
  decay: number;
  /** B in f = n f0 √(1 + B n²). */
  stretch: number;
  /** Cents sharp at the pluck, gone in about a third of a second. */
  bend: number;
}

/** Instruments there is no recording of a tuning for. The true pitch is known exactly, but real strings are less tidy. */
export const instruments: Record<string, Instrument> = {
  bass: { strings: [['E1', 28], ['A1', 33], ['D2', 38], ['G2', 43]], overtones: [0.5, 1, 0.6, 0.5, 0.3, 0.2, 0.1], decay: 0.7, stretch: 1e-4, bend: 4 },
  ukulele: { strings: [['G4', 67], ['C4', 60], ['E4', 64], ['A4', 69]], overtones: [1, 0.35, 0.15, 0.06], decay: 3, stretch: 5e-5, bend: 3 },
  piano: { strings: [['C2', 36], ['A3', 57], ['C5', 72]], overtones: [0.8, 1, 0.6, 0.4, 0.3, 0.15], decay: 1, stretch: 4e-4, bend: 0.5 },
};

const PLUCKS = 6;
const EVERY = 1.1;

/** Every string plucked six times and nudged towards its note after each pluck, as in the owner's recordings. */
export function tuneStrings({ strings, overtones, decay, stretch, bend }: Instrument, way: 1 | -1, rate: number) {
  const each = PLUCKS * EVERY;
  const samples = new Float32Array(Math.ceil((strings.length * each + 0.5) * rate));
  let seed = 77;
  const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1;
  const rings: Ring[] = [];
  const truths: ((time: number) => number)[] = [];
  for (const [s, [name, midi]] of strings.entries()) {
    const start = 0.3 + s * each;
    const off = 25 + 5 * s;
    /** The peg closes half of what is left after each pluck, over 0.4 s. */
    const pitchAt = (t: number): number => {
      let left = off;
      for (let p = 0; p < PLUCKS; p++) left *= 1 - 0.5 * Math.min(1, Math.max(0, (t - start - p * EVERY - 0.35) / 0.4));
      return midi - (way * left) / 100;
    };
    const phases = overtones.map(() => 0);
    for (let p = 0; p < PLUCKS; p++) {
      const from = start + p * EVERY;
      rings.push([from, from + EVERY - 0.08, name]);
      truths.push(pitchAt);
      for (let i = Math.round(from * rate); i < (from + EVERY) * rate; i++) {
        const since = i / rate - from;
        const f0 = 440 * 2 ** ((pitchAt(i / rate) + (bend * Math.exp(-since / 0.1)) / 100 - 69) / 12);
        // A finger stops the string just before the next pluck.
        const stopped = Math.min(1, Math.max(0, (EVERY - since) / 0.07));
        let wave = 0;
        for (const [k, level] of overtones.entries()) {
          const n = k + 1;
          phases[k]! += (2 * Math.PI * n * f0 * Math.sqrt((1 + stretch * n * n) / (1 + stretch))) / rate;
          wave += level * Math.exp(-decay * (1 + 0.3 * k) * since) * Math.sin(phases[k]!);
        }
        samples[i] = 0.1 * Math.min(1, since / 0.004) * stopped * wave;
      }
    }
  }
  for (let i = 0; i < samples.length; i++) samples[i]! += 0.0004 * rand();
  return { samples, rings, truths, way };
}
