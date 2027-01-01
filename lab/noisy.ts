// Made-up strings with rough readings, so that a needle is not fitted only to the owner's quiet room.
import { glide, type NeedleMaker } from '../src/engine';

const NOISE_CENTS = 0.6;

/** Average fault in cents: distance from the truth while a peg turns, how far it wanders while none does, and how far it goes back. */
export function noisyLoss(make: NeedleMaker, seeds = 18): number {
  let sum = 0;
  for (let seed = 0; seed < seeds; seed++) {
    let s = (seed + 5000) * 7919;
    const rand = () => (s = (s * 48271) % 2147483647) / 2147483647;
    const normal = () => Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand());
    const size = [0, 3, -6, 12, -25, 0][seed % 6]!;
    const over = [0.1, 0.4, 1][(seed + Math.floor(seed / 6)) % 3]!;
    const needle = make();
    needle.begin();
    let error = 0;
    let count = 0;
    let [most, back] = [-Infinity, 0];
    let [low, high] = [Infinity, -Infinity];
    for (let i = 0; i < 300; i++) {
      const time = i / 60;
      const truth = size * Math.min(1, Math.max(0, (time - 1.5) / over));
      const cents = truth + NOISE_CENTS * normal();
      const heard = [{ n: 1, cents, db: 0 }];
      needle.hear({ time, heard, combine: (h) => h[0]!.cents, flatten: (h) => h, level: -20 - 5 * time, sinceAttack: time + 0.15, soft: false, slowness: 1, guardSeconds: glide.doubtSeconds });
      if (time < 1 || needle.value === null) continue;
      error += Math.abs(needle.value - truth);
      count++;
      most = Math.max(most, needle.value * Math.sign(size));
      if (size !== 0) back = Math.max(back, most - needle.value * Math.sign(size));
      if (time < 1.5 || time > 3.5) [low, high] = [Math.min(low, needle.value - truth), Math.max(high, needle.value - truth)];
    }
    sum += error / count + (high - low) / 2 + back;
  }
  return sum / seeds;
}
