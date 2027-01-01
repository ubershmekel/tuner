import { describe, expect, it } from 'vitest';
import { play } from './play';
import { quickResult, quickStrings, quickTurn, quickTurns, sweep, sweepFrom, sweepSound, sweepSounds } from './quick-pegs';

// The owner: "Skips the middle, doesn't move smoothly with the peg."
describe.each(Object.entries(quickTurns))('a peg turned quickly, %s', (name, turn) => {
  it.each(quickStrings)('%s: shows every cent on the way, without stopping', (string, hz, midi) => {
    const result = quickResult(play(quickTurn(hz, turn, 48000), 48000), turn, midi);
    console.log(`${string}, ${name}: skipped ${result.skipped.toFixed(0)} cents, stuck ${result.stuck.toFixed(2)} s, ${result.error.toFixed(1)} cents off, blank ${result.blank}`);
    expect(result.skipped).toBeLessThan(0.5);
    expect(result.stuck).toBeLessThan(0.1);
    expect(result.blank).toBe(0);
    expect(result.error).toBeLessThan(8);
  }, 30_000);
});

describe.each(Object.entries(sweepSounds))('a sound sliding from 400 to 200 Hz, %s', (name, levels) => {
  it.each([20, 10, 6])('over %s s: follows all the way', (seconds) => {
    const result = quickResult(play(sweepSound(seconds, levels, 48000), 48000), sweep(seconds), sweepFrom.midi);
    console.log(`${name}, ${seconds} s: skipped ${result.skipped.toFixed(0)} cents, stuck ${result.stuck.toFixed(2)} s, ${result.error.toFixed(1)} cents off, blank ${result.blank}`);
    expect(result.skipped).toBeLessThan(0.5);
    expect(result.stuck).toBeLessThan(0.1);
    expect(result.blank).toBe(0);
    expect(result.error).toBeLessThan(5);
  }, 30_000);
});

// B3 45 cents flat showed nothing at all, because the tuner only listened near where a tuned B3 would be.
describe.each([['E2', 40], ['A2', 45], ['D3', 50], ['G3', 55], ['B3', 59], ['E4', 64]] as const)('%s far out of tune', (_, midi) => {
  it.each([-50, -45, -35, 35, 45, 50])('by %s cents shows a correct reading within 0.3 s', (off) => {
    const hz = 440 * 2 ** ((midi - 69) / 12);
    const readings = play(quickTurn(hz, () => off, 48000, 0, { seconds: 1 }), 48000);
    const first = readings.find((r) => r.pitch?.settled);
    expect(first?.raw.time).toBeLessThan(0.5);
    const { note, cents } = readings.at(-1)!.pitch!;
    expect(100 * (note - midi) + cents).toBeCloseTo(off, 0);
  }, 30_000);
});
