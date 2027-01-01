// Scores needles on the recorded traces. Extra arguments are files of neural weights to try.
import { readFileSync } from 'node:fs';
import { type NeedleMaker } from '../src/engine';
import { needles } from '../src/engine/needles';
import { NeuralNeedle, type NeuralWeights } from '../src/engine/needles/neural';
import { noisyLoss } from './noisy';
import { files, load, lossOf } from './traces';

const all: Record<string, NeedleMaker> = { ...needles };
for (const path of process.argv.slice(2)) {
  const weights = JSON.parse(readFileSync(path, 'utf8')) as NeuralWeights;
  all[path.replace(/.*[\\/]|\.json$/g, '')] = () => new NeuralNeedle(weights);
}
const traces = files.map(load);
console.table(Object.fromEntries(Object.entries(all).map(([name, make]) => [name, { ...Object.fromEntries(traces.map((t) => [t.file, lossOf(t, make).toFixed(2)])), 'noisy, made up': noisyLoss(make).toFixed(2) }])));
