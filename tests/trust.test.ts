import { expect, it } from 'vitest';
import { Trust } from '../src/engine/needles/trust';
import { jumpsIn } from '../score/jumps';

/** The needle once took the median of all overtones, so a fading string jumped as soon as most of them were noise. */
it('follows the one steady overtone when the others turn to noise', () => {
  const trust = new Trust();
  const noise = [-62, 13, -60, 72, 30, -45, 58, -20];
  const shown = Array.from({ length: 90 }, (_, i) => {
    const wild = (k: number) => (i < 30 ? 0 : noise[(i * (2 * k + 1) + k) % noise.length]!);
    return trust.combine(i / 60, [0, wild(1), wild(2), wild(3)].map((cents, k) => ({ n: k + 1, cents, db: -40 - 3 * k }))).cents;
  });
  expect(Math.max(...shown.map(Math.abs))).toBeLessThan(6);
  expect(Math.abs(shown.at(-1)!)).toBeLessThan(2);
});

it('goes along with a peg that moves every overtone', () => {
  const trust = new Trust();
  for (let i = 0; i < 60; i++) {
    const cents = Math.max(0, i - 30) * 3;
    expect(Math.abs(trust.combine(i / 60, [1, 2, 3].map((n) => ({ n, cents, db: -20 }))).cents - cents)).toBeLessThan(0.1);
  }
});

const readings = (cents: (t: number) => number) =>
  Array.from({ length: 120 }, (_, i) => ({ raw: { time: i / 60 }, pitch: { note: 57, cents: cents(i / 60), live: true, settled: true } }));

it('counts a jump only if the string did not make it', () => {
  const stuckThenJumps = readings((t) => (t < 1 ? -5 : 5));
  expect(jumpsIn(stuckThenJumps, 0, 2, () => 57)).toBeCloseTo(7);
  expect(jumpsIn(stuckThenJumps, 0, 2, (t) => 57 + (t < 1 ? -0.05 : 0.05))).toBe(0);
  expect(jumpsIn(readings((t) => -5 + 10 * Math.min(1, t)), 0, 2, () => 57)).toBe(0);
});
