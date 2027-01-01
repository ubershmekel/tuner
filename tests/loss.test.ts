import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { expect, it } from 'vitest';
import { BASELINE, byFamily, cases, lossesOf, run } from '../score/run';
import { folder, recordings } from './recordings';
import { sessions } from './tuning-sessions';

it.skipIf(!existsSync(folder))('scores every recording', () => {
  const stem = (file: string) => basename(file, extname(file));
  const known = new Set([...recordings.map((r) => r.file), ...Object.keys(sessions)].map(stem));
  const audio = readdirSync(folder).filter((f) => /\.(wav|mp4|m4a|mov|mp3)$/i.test(f));
  expect(audio.filter((f) => !known.has(stem(f)))).toEqual([]);
});

/**
 * GitHub publishes whatever passes the tests, so this catches a broken engine. It is not a target: `npm run score` has every
 * sound and the real recordings, and `npm run score -- --save` sets a new baseline.
 */
const MOST_WORSE = 1.15;
it('the loss over a sample of made-up sounds is not clearly worse than the baseline', async () => {
  const sample = [...new Set(cases.map((c) => c.family))].flatMap((family) =>
    cases.filter((c) => c.family === family && c.group !== 'real tunings' && c.group !== 'real notes' && c.seconds < 10).slice(0, 2),
  );
  const results = new Map();
  for (const c of sample) results.set(c.id, await run(c));
  const before = new Map<string, number>(Object.entries(JSON.parse(readFileSync(BASELINE, 'utf8'))));
  const [now, was] = [byFamily(sample, lossesOf(results)), byFamily(sample, before)];
  console.log(`loss over ${sample.length} made-up sounds: ${now.toFixed(2)}, baseline ${was.toFixed(2)}`);
  expect(now).toBeLessThan(was * MOST_WORSE);
}, 180_000);
