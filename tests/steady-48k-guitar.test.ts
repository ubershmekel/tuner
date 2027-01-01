import { checkSteady } from './steady-checks';

for (const resampledFrom of [0, 270]) {
  await checkSteady('guitar-fixture-hard-plucks.wav', (name) => (name === 'G3' ? 2 : 1), {
    resampledFrom,
    touches: [[23.74, 24.12], [31.18, 31.56], [32.96, 33.58], [35.08, 35.33], [39.08, 39.4]],
    conflicts: resampledFrom ? { E2: 1.5, A2: 2, G3: 4.5, E4: 2 } : { A2: 2, G3: 4.5, E4: 2 },
  });
}
