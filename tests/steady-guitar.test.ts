import { checkSteady } from './steady-checks';

await checkSteady('guitar-fixture-hard-plucks.wav', (name) => (name === 'G3' ? 2 : 1), {
  touches: [[23.74, 24.12], [31.18, 31.56], [32.96, 33.58], [35.08, 35.33], [39.08, 39.4]],
  conflicts: { A2: 2, G3: 4.5 },
});
await checkSteady('guitar-fixture.wav', null, { turns: [['D3', 8], ['B3', 6], ['E4', 6]] });
