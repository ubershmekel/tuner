import { describe, expect, it } from 'vitest';
import { PitchEngine, tuneSettings, type NeedleName, type TrackedPitch } from '../src/engine';
import { algorithms } from '../src/ui/algorithms';
import { tone } from './tone';

const RATE = 48000;
const ids = Object.keys(algorithms) as NeedleName[];

/** A 220 Hz string, with something done to the engine halfway. Gives what is shown from then on. */
function after(start: NeedleName, change: (engine: PitchEngine) => void): TrackedPitch[] {
  const samples = Float32Array.from(tone(220, RATE, 2 * RATE, [0.1, 0.2, 0.05], 0));
  const engine = new PitchEngine(RATE, { ...tuneSettings, needle: start });
  const out: TrackedPitch[] = [];
  for (let i = 0; i < samples.length; i += 512) {
    if (i === 512 * 94) change(engine);
    engine.push(samples.subarray(i, i + 512));
    for (let r = engine.next(); r; r = engine.next()) if (i >= 512 * 94 && r.pitch) out.push(r.pitch);
  }
  return out;
}

describe.each(ids.flatMap((a) => ids.filter((b) => b !== a).map((b) => [a, b] as const)))('changing from %s to %s while a string rings', (from, to) => {
  const shown = after(from, (engine) => engine.configure({ ...tuneSettings, needle: to }, 440));

  it('keeps the note, and has a reading again within 0.1 s', () => {
    expect(new Set(shown.map((p) => p.note))).toEqual(new Set([57]));
    expect(shown.filter((p) => !p.settled).length).toBeLessThanOrEqual(6);
    expect(shown.at(-1)!.settled).toBe(true);
    for (const p of shown.filter((p) => p.settled)) expect(Math.abs(p.cents)).toBeLessThan(1);
  });
});

it.each(ids)('%s goes on with a new A4 reference', (needle) => {
  const shown = after(needle, (engine) => engine.configure({ ...tuneSettings, needle }, 441));
  const off = 1200 * Math.log2(440 / 441);
  expect(Math.abs(shown.at(-1)!.cents - off)).toBeLessThan(1);
});
