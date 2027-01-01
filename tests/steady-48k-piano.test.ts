import { checkSteady } from './steady-checks';

for (const resampledFrom of [0, 270]) await checkSteady('piano-fixture.wav', (name) => (name === 'A0' || name === 'F6' ? Infinity : 1.5), { resampledFrom, conflicts: { E4: 2, E1: 2, C1: 7 } });
