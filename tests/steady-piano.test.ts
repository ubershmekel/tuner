import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { followSettings, spectrumSettings } from '../src/engine';
import { readAudio } from './audio';
import { folder } from './clip-checks';
import { play } from './play';
import { movements, playedNotes, resultsOf } from './played-notes';
import { checkSteady } from './steady-checks';

// A0 and F6 are known weak spots. The owner exempted them, so they are only reported.
await checkSteady('piano-fixture.wav', (name) => (name === 'A0' || name === 'F6' ? Infinity : 1.5), { conflicts: { E4: 2, E1: 2, C1: 4.5, B0: 2 } });

// The other modes show real movement, so only their notes and typical pitch are checked.
const path = `${folder}/piano-fixture.wav`;
const audio = existsSync(path) ? await readAudio(path) : null;
describe.skipIf(!audio)('piano-fixture.wav in the other modes', () => {
  const read = (settings?: typeof followSettings) => (audio ? resultsOf(play(audio.samples, audio.sampleRate, settings), playedNotes['piano-fixture.wav']!) : []);
  const tuned = movements(read());

  it.each([['Follow', read(followSettings)], ['Spectrum', read(spectrumSettings)]] as const)('%s names every note, and agrees with Tune within 3 cents', (_, results) => {
    expect(results.filter((r) => r.names.join() !== r.name).map((r) => `${r.name} at ${r.from} s as ${r.names}`)).toEqual([]);
    const off = [...movements(results)].map(([name, { cents }]) => [name, cents - tuned.get(name)!.cents] as const);
    console.log(off.map(([name, cents]) => `${name} ${cents.toFixed(1)}`).join(', '));
    expect(off.filter(([, cents]) => Math.abs(cents) > 3)).toEqual([]);
  });
});
