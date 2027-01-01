import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { tuneSettings } from '../src/engine';
import { algorithms, type AlgorithmId } from '../src/ui/algorithms';
import { readAudio } from './audio';
import { folder } from './clip-checks';
import { play } from './play';
import { ringResults, sessions, truePitch } from './tuning-sessions';

// The owner's two recordings of a whole tuning. `npm run score -- --rings` shows every pluck.
for (const [file, session] of Object.entries(sessions)) {
  const path = `${folder}/${file}`;
  const audio = existsSync(path) ? await readAudio(path) : null;
  const truths = audio ? session.rings.map((ring) => truePitch(audio.samples, audio.sampleRate, ring)) : [];
  describe.skipIf(!audio).each(Object.keys(algorithms) as AlgorithmId[])(`${file}, following the pegs with %s`, (needle) => {
    if (!audio) {
      it('needs the recording', () => {});
      return;
    }
    const { samples, sampleRate } = audio;
    const rings = ringResults(play(samples, sampleRate, { ...tuneSettings, needle }), truths, session);
    const worst = (value: (r: (typeof rings)[number]) => number) => Math.max(...rings.map(value));
    const mean = (value: (r: (typeof rings)[number]) => number) => rings.reduce((sum, r) => sum + value(r), 0) / rings.length;
    console.log(
      `${file}, ${needle}: ${mean((r) => r.error).toFixed(2)} cents off on average, at worst ${worst((r) => r.error).toFixed(2)} in one pluck; ` +
        `behind for at most ${worst((r) => r.behind).toFixed(2)} s of one; back by at most ${worst((r) => r.back).toFixed(2)} cents`,
    );

    it('always shows the right note', () => {
      expect(rings.filter((r) => r.wrong > 0).map((r) => `${r.name} at ${r.from} s: wrong for ${r.wrong.toFixed(2)} s`)).toEqual([]);
    });

    it('stays within 1.5 cents of the true pitch on average', () => {
      expect(mean((r) => r.error)).toBeLessThan(1.5);
    });

    it('is never more than 3 cents behind the peg for longer than 0.15 s', () => {
      expect(rings.filter((r) => r.behind > 0.15).map((r) => `${r.name} at ${r.from} s: ${r.behind.toFixed(2)} s`)).toEqual([]);
    });

    it('goes one way, as the peg does, and back by less than 1.5 cents more than the string did', () => {
      expect(rings.filter((r) => r.back - r.trueBack > 1.5).map((r) => `${r.name} at ${r.from} s: ${r.back.toFixed(2)} cents back`)).toEqual([]);
    });
  });
}
