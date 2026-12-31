import { expect, it } from 'vitest';
import { PitchTracker, tuneSettings, withSteadiness, type TrackedPitch } from '../src/engine';

/** Feeds [hz, seconds, confidence] steps at 60 readings a second, with a pluck at the start. */
function run(steps: [number, number, number?][], tracker = new PitchTracker(tuneSettings)): TrackedPitch[] {
  const out: TrackedPitch[] = [];
  let i = 0;
  for (const [frequency, seconds, confidence = 1] of steps) {
    for (let n = Math.round(seconds * 60); n > 0; n--, i++) {
      const p = tracker.update({ time: i / 60, frequency, confidence, level: -30, age: 0, onset: i === 0 });
      if (p) out.push(p);
    }
  }
  return out;
}

it('ignores a brief octave slip as a string fades', () => {
  const shown = run([[220, 1], [110, 0.3], [220, 0.5], [440, 0.3], [220, 0.5]]);
  expect(new Set(shown.map((p) => p.note))).toEqual(new Set([57]));
});

it('accepts an octave that lasts', () => {
  expect(run([[220, 1], [440, 0.7]]).at(-1)!.note).toBe(69);
});

it('starts a new note at its own pitch, with no slide from the old one', () => {
  const first = run([[220, 1], [294, 0.5]]).find((p) => p.note === 62)!;
  expect(first.hz).toBeCloseTo(294, 1);
});

it('does not flicker between two notes when the pitch is midway', () => {
  const mid = 440 * 2 ** (0.5 / 12);
  const shown = run(Array.from({ length: 60 }, (_, i): [number, number] => [mid * (i % 2 ? 1.004 : 0.996), 0.05]));
  expect(new Set(shown.map((p) => p.note)).size).toBe(1);
});

it('holds the last good pitch and dims when confidence drops', () => {
  const last = run([[220, 1], [173, 0.5, 0.4]]).at(-1)!;
  expect(last).toMatchObject({ note: 57, live: false });
  expect(last.cents).toBeCloseTo(0, 5);
});

it('follows the A4 reference', () => {
  expect(run([[432, 1]], new PitchTracker(tuneSettings, 432)).at(-1)!.cents).toBeCloseTo(0, 5);
});

it('leaves settings alone at the middle of the Steadiness slider', () => {
  expect(withSteadiness(tuneSettings, 50)).toEqual(tuneSettings);
});
