import { expect, it } from 'vitest';
import { centsBetween } from '../src/engine';
import { play as playAll, shownIn } from './play';

const play = (samples: Float32Array, sampleRate: number) => shownIn(playAll(samples, sampleRate));

/** Repeatable noise. */
function noise(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 48271) % 2147483647) / 2147483647) * 2 - 1;
}

const RATE = 48000;
const synth = (seconds: number, at: (t: number) => number) =>
  Float32Array.from({ length: seconds * RATE }, (_, i) => at(i / RATE));
const sine = (hz: number, t: number) => Math.sin(2 * Math.PI * hz * t);

it('keeps the right octave when only the second partial outlasts the noise', () => {
  const rand = noise(7);
  const samples = synth(5, (t) => {
    const hiss = 0.004 * rand();
    if (t < 1) return hiss;
    const s = t - 1;
    return hiss + 0.2 * Math.exp(-4 * s) * sine(196, s) + 0.1 * Math.exp(-0.9 * s) * sine(392, s);
  });
  const shown = play(samples, RATE).filter((p) => p.live);
  expect(new Set(shown.map((p) => p.note))).toEqual(new Set([55]));
  expect(shown.at(-1)!.time).toBeGreaterThan(4.5);
  expect(Math.abs(centsBetween(shown.at(-1)!.hz, 196))).toBeLessThan(2);
});

it('still follows an octave leap at full level, as when singing', () => {
  let phase = 0;
  const samples = synth(3, (t) => {
    phase += (t < 1.5 ? 220 : 440) / RATE;
    return 0.1 * sine(phase, 1) + 0.05 * sine(phase, 2);
  });
  expect(play(samples, RATE).at(-1)!).toMatchObject({ note: 69, live: true });
});

it('freezes the reading when a string is damped, instead of chasing its last wobble', () => {
  const rand = noise(5);
  let phase = 0;
  const samples = synth(3, (t) => {
    const damp = Math.max(0, t - 2);
    phase += (110 * 2 ** (-Math.min(60, damp * 600) / 1200)) / RATE; // the pitch sags as the hand lands
    return 0.002 * rand() + 0.1 * Math.exp(-0.5 * t - 14 * damp) * (sine(phase, 1) + 0.6 * sine(phase, 2));
  });
  const shown = play(samples, RATE).filter((p) => p.time > 1);
  expect(Math.max(...shown.map((p) => Math.abs(p.cents)))).toBeLessThan(4);
  expect(shown.at(-1)!.live).toBe(false);
});

it('shows nothing for noise alone', () => {
  const rand = noise(11);
  let rumble = 0;
  const samples = synth(6, () => {
    rumble += (rand() - rumble) * 0.008;
    return 0.05 * rumble + 0.002 * rand();
  });
  expect(play(samples, RATE).filter((p) => p.live)).toEqual([]);
});
