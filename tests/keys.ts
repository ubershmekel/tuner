import { describe, expect, it } from 'vitest';
import type { EngineModeSettings } from '../src/engine';
import { play } from './play';
import { nameOf } from './played-notes';

export const KEYS = Array.from({ length: 88 }, (_, i) => 21 + i);
const keyHz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** The B in f = n f0 √(1 + B n²) for a piano: about 0.0002 in the bass, rising to over 0.01 at the top. */
export const pianoStretch = (midi: number): number => 2e-4 * 2 ** (Math.max(0, midi - 48) / 10);

export interface Key {
  midi: number;
  /** How far out of tune, in cents. */
  off?: number;
  /** Levels of the overtones, the fundamental first. */
  amps?: number[];
  stretch?: number;
  seconds?: number;
  rate?: number;
}

const AMPS = [1, 0.8, 0.6, 0.45, 0.35, 0.25, 0.2, 0.15];

/** A struck note over faint noise, whose first overtone (the fundamental, even if silent) is exactly `off` cents from the key. */
export function key({ midi, off = 0, amps = AMPS, stretch = 0, seconds = 0.9, rate = 44100 }: Key): Float32Array {
  const f1 = keyHz(midi) * 2 ** (off / 1200);
  let seed = 11 + midi;
  const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1;
  const lead = 0.2;
  const parts = amps
    .map((amp, i) => ({ amp, n: i + 1, hz: (i + 1) * f1 * Math.sqrt((1 + stretch * (i + 1) ** 2) / (1 + stretch)) }))
    .filter((p) => p.amp > 0 && p.hz < rate * 0.45);
  return Float32Array.from({ length: (lead + seconds) * rate }, (_, i) => {
    const s = i / rate - lead;
    const hiss = 0.0002 * rand();
    if (s < 0) return hiss;
    const wave = parts.reduce((sum, p) => sum + p.amp * Math.sin(2 * Math.PI * p.hz * s + p.n ** 2), 0);
    return hiss + 0.08 * Math.min(1, s / 0.004) * Math.exp(-1.2 * s) * wave;
  });
}

export const withoutFundamental = [0, ...AMPS.slice(1)];

/** Plays every key and checks the note it ends on, and that it is within 1 cent of the known fundamental. */
export function checkKeys(name: string, of: (midi: number) => Key, settings?: EngineModeSettings, exempt: (midi: number) => boolean = () => false): void {
  describe(name, () => {
    const results = KEYS.map((midi) => {
      const k = of(midi);
      const last = play(key(k), k.rate ?? 44100, settings).at(-1)!.pitch;
      return { midi, shown: last ? nameOf(last.note) : 'nothing', error: last ? (last.note - midi) * 100 + last.cents - (k.off ?? 0) : NaN };
    });
    const worst = results.filter((r) => !exempt(r.midi)).reduce((a, b) => (Math.abs(b.error) > Math.abs(a.error) ? b : a));
    console.log(`${name}: worst ${worst.error.toFixed(2)} cents at ${nameOf(worst.midi)}`);

    it('names every key from A0 to C8', () => {
      expect(results.filter((r) => r.shown !== nameOf(r.midi)).map((r) => `${nameOf(r.midi)} as ${r.shown}`)).toEqual([]);
    });
    it('is within 1 cent of the fundamental', () => {
      const bad = results.filter((r) => !exempt(r.midi) && !(Math.abs(r.error) < 1));
      expect(bad.map((r) => `${nameOf(r.midi)} ${r.error.toFixed(2)}`)).toEqual([]);
    });
  });
}
