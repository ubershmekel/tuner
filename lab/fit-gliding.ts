// Searches for the gliding needle's constants. See lab/README.md.
import { glide, GlidingNeedle } from '../src/engine';
import { noisyLoss } from './noisy';
import { files, load, lossOf } from './traces';

const traces = files.map(load);
const seconds = Number(process.argv[3] ?? 40);
/** Leave a recording out of the search to see how the result does on one it was not fitted to. */
const leftOut = process.argv[4];
let seed = Number(process.argv[2] ?? 1) * 7919;
const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

const constants = glide as Record<string, number>;
/**
 * The search stays inside these. Without them it makes nearSeconds very long, which is a needle that freezes and then
 * jumps: it scores well for holding still, and the owner found exactly that unusable.
 */
const ranges: Record<string, [number, number]> = {
  glanceSeconds: [0.05, 0.15],
  nearSeconds: [0.1, 0.5],
  farSeconds: [0.015, 0.06],
  nearCents: [0.5, 3],
  jumpyCents: [1.5, 6],
  noiseCounts: [0.3, 4],
  leapCents: [4, 12],
  bendSeconds: [0.25, 0.5],
  bendSlows: [1, 1.5],
  scatterCents: [1.5, 8],
  fallDb: [1.5, 6],
  leadSeconds: [0, 0.1],
  slopeSeconds: [0.1, 0.25],
  slowestTurn: [3, 20],
};
const names = Object.keys(ranges);
const needle = () => new GlidingNeedle();
/** Following the peg and holding still count the same. Rough sounds count half as much. */
function total(all = false): { loss: number; each: number[] } {
  const each = traces.map((t) => lossOf(t, needle));
  const use = (kind: string) => each.filter((_, i) => traces[i]!.kind === kind && (all || traces[i]!.file !== leftOut));
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const noisy = noisyLoss(needle);
  return { loss: (mean(use('tuning')) + mean(use('holding')) + noisy / 2) / 2, each: [...each, noisy] };
}

const start = { ...constants };
let best = { ...constants };
let least = total().loss;
const first = least;
const stop = Date.now() + seconds * 1000;
let tries = 0;
while (Date.now() < stop) {
  const wide = rand() < 0.3 ? 0.5 : 0.15;
  const from = tries < 150 && seed % 3 === 0 ? start : best;
  for (const n of names) {
    const [low, high] = ranges[n]!;
    constants[n] = Math.max(low, Math.min(high, from[n]! * (rand() < 0.35 ? Math.exp(wide * (2 * rand() - 1) * 1.5) : 1)));
  }
  const { loss } = total();
  if (loss < least) [least, best] = [loss, { ...constants }];
  tries++;
}
Object.assign(constants, best);
console.log(JSON.stringify({ first, least, tries, each: total(true).each, best }));
