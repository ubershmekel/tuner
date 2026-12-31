import { expect, it } from 'vitest';
import type { EngineReading } from '../src/engine';
import { play } from './play';

const RATE = 48000;
const EVERY = 0.65;
const RETUNED_AT = 3 * EVERY;

/** A2 plucked every 0.65 s, 3 cents sharp at first each time, and retuned just before the fourth pluck. */
function pluckedAndRetuned(cents: number): EngineReading[] {
  let phase = 0;
  const samples = Float32Array.from({ length: 5 * RATE }, (_, i) => {
    const t = i / RATE;
    const pluck = Math.floor(t / EVERY);
    const since = t - pluck * EVERY;
    const bend = 3 * Math.exp(-since / 0.2) + (pluck >= 3 ? cents : 0);
    phase += (2 * Math.PI * 110 * 2 ** (bend / 1200)) / RATE;
    const wave = Math.sin(phase) + 0.6 * Math.sin(2 * phase) + 0.3 * Math.sin(3 * phase);
    return 0.2 * Math.min(1, since / 0.004) * Math.exp(-2 * since) * wave;
  });
  return play(samples, RATE);
}

// The steadiness must not come from ignoring the tuning peg.
it.each([
  [3, 0.6],
  [-3, 0.65],
  [10, 0.3],
  [-10, 0.4],
])('shows a string retuned by %s cents between plucks within %s s', (cents, seconds) => {
  const after = pluckedAndRetuned(cents).filter((r) => r.raw.time > RETUNED_AT + seconds);
  // Overshoot is the pluck's own bend, so only count falling short.
  const short = after.map((r) => (cents - r.pitch!.cents) * Math.sign(cents));
  expect(Math.max(...short)).toBeLessThan(cents > 0 ? 1 : 1.5);
});
