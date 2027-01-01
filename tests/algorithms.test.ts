import { describe, expect, it } from 'vitest';
import { followSettings, originalSettings, PitchEngine, tuneSettings, type EngineModeSettings, type TrackedPitch } from '../src/engine';
import { algorithmOf, algorithms, standardKnobs, type AlgorithmId } from '../src/ui/algorithms';
import { tone } from './tone';

const RATE = 48000;
const ids = Object.keys(algorithms) as AlgorithmId[];
const samples = Float32Array.from(tone(220, RATE, 2 * RATE, [0.1, 0.2, 0.05], 0));

/** A 220 Hz string, with the engine changed halfway. Gives what is shown from then on. */
function after(start: EngineModeSettings, next: EngineModeSettings, a4 = 440): TrackedPitch[] {
  const engine = new PitchEngine(RATE, start);
  const out: TrackedPitch[] = [];
  for (let i = 0; i < samples.length; i += 512) {
    if (i === 512 * 94) engine.configure(next, a4);
    engine.push(samples.subarray(i, i + 512));
    for (let r = engine.next(); r; r = engine.next()) if (i >= 512 * 94 && r.pitch) out.push(r.pitch);
  }
  return out;
}

const settings: Record<string, EngineModeSettings> = { ...Object.fromEntries(ids.map((id) => [id, algorithmOf(id).settings(standardKnobs, 50)])), Follow: followSettings };
const pairs = Object.keys(settings).flatMap((a) => Object.keys(settings).filter((b) => b !== a).map((b) => [a, b] as const));

describe.each(pairs)('changing from %s to %s while a string rings', (from, to) => {
  it('keeps the note, and has a reading again within 0.1 s', () => {
    const shown = after(settings[from]!, settings[to]!);
    expect(new Set(shown.map((p) => p.note))).toEqual(new Set([57]));
    const good = shown.filter((p) => p.settled && p.live);
    expect(shown.length - good.length).toBeLessThanOrEqual(6);
    for (const p of good) expect(Math.abs(p.cents)).toBeLessThan(1);
  });
});

it.each(ids)('%s goes on with a new A4 reference', (id) => {
  const off = 1200 * Math.log2(440 / 441);
  expect(Math.abs(after(settings[id]!, settings[id]!, 441).at(-1)!.cents - off)).toBeLessThan(1);
});

it('uses the designed times until they are changed', () => {
  expect(settings['rules']).toEqual(tuneSettings);
  expect(settings['original']).toEqual(originalSettings);
});

it.each(ids)('%s still shows the note with every time at zero or at its longest', (id) => {
  for (const values of [{ guard: 0, median: 0, ease: 0 }, { guard: 0.4, median: 0.4, ease: 0.4 }]) {
    const last = after(settings[id]!, algorithmOf(id).settings(values, 50)).at(-1)!;
    expect(last).toMatchObject({ note: 57, live: true });
    expect(Math.abs(last.cents)).toBeLessThan(1);
  }
});
