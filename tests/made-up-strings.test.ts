import { describe, expect, it } from 'vitest';
import { tuneSettings } from '../src/engine';
import { algorithms, type AlgorithmId } from '../src/ui/algorithms';
import { instruments, tuneStrings } from './made-up-strings';
import { play } from './play';
import { ringResults } from './tuning-sessions';

/**
 * Below 80 Hz the engine listens over twice as long, to hear enough of each slow wave, so what it shows is about 0.1 s old.
 * These pegs turn by up to 40 cents a second, which puts it 3 to 4 cents behind for as long as they turn.
 */
const allowed = (name: string) => (['E1', 'A1', 'D2', 'C2'].includes(name) ? { wrong: 0.2, behind: 0.6 } : { wrong: 0, behind: 0.2 });

// These need no recordings, so they also run on GitHub.
const cases = Object.keys(instruments).flatMap((name) => (Object.keys(algorithms) as AlgorithmId[]).map((needle) => [name, needle] as const));
describe.each(cases)('%s strings being tuned, with %s', (name, needle) => {
  it.each([['up', 1], ['down', -1]] as const)('%s: shows the right note, and follows the peg', (_, way) => {
    const rate = 48000;
    const made = tuneStrings(instruments[name]!, way, rate);
    const rings = ringResults(play(made.samples, rate, { ...tuneSettings, needle }), made.truths, made);
    const error = rings.reduce((sum, r) => sum + r.error, 0) / rings.length;
    console.log(
      `${name}, ${needle}, ${way > 0 ? 'up' : 'down'}: ${error.toFixed(2)} cents off on average, behind for at most ${Math.max(...rings.map((r) => r.behind)).toFixed(2)} s, ` +
        `back by at most ${Math.max(...rings.map((r) => r.back - r.trueBack)).toFixed(2)} cents`,
    );
    expect(rings.filter((r) => r.wrong > allowed(r.name).wrong).map((r) => `${r.name} at ${r.from.toFixed(1)} s: wrong for ${r.wrong.toFixed(2)} s`)).toEqual([]);
    expect(error).toBeLessThan(1.5);
    expect(rings.filter((r) => r.behind > allowed(r.name).behind).map((r) => `${r.name} at ${r.from.toFixed(1)} s: ${r.behind.toFixed(2)} s`)).toEqual([]);
  }, 30_000);
});
