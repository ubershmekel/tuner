import { trust } from '../config';
import { median } from '../stats';
import type { HeardOvertone } from '../overtones';

/**
 * Combines overtones by how far each can be trusted. As a string fades, or a finger touches it, some overtones turn to noise
 * while others stay true. A median of them all lets the noise win whenever there is more of it.
 */
export class Trust {
  /** Each overtone's last two readings, and how jumpy it has been, in cents squared. */
  private known = new Map<number, { last: number; before: number | null; jumpy: number }>();
  private lastTime = 0;

  reset(): void {
    this.known.clear();
  }

  /** Every pitch is now this many cents more. */
  shift(by: number): void {
    for (const k of this.known.values()) {
      k.last += by;
      if (k.before !== null) k.before += by;
    }
  }

  /** The pitch, and how unsure it is, both in cents. `each` is the pitch by each overtone. */
  combine(time: number, each: HeardOvertone[]): { cents: number; unsure: number } {
    const mix = 1 - Math.exp(-Math.min(0.1, time - this.lastTime) / trust.seconds);
    this.lastTime = time;
    const now: typeof this.known = new Map();
    const loudest = Math.max(...each.map((o) => o.db));
    const all = each.map(({ n, cents, db }) => {
      const k = this.known.get(n);
      // A turning peg moves steadily from one reading to the next, and the windows overlap, so a real pitch cannot jerk.
      const jerk = !k ? null : k.before === null ? cents - k.last : cents - 2 * k.last + k.before;
      const jumpy = jerk === null ? trust.newCents ** 2 : k!.jumpy + (jerk ** 2 - k!.jumpy) * (jerk ** 2 > k!.jumpy ? Math.min(1, trust.quicker * mix) : mix);
      now.set(n, { last: cents, before: k?.last ?? null, jumpy });
      const faint = trust.faintCents * 10 ** ((loudest - db) / 20 - 1);
      return { cents, weight: 1 / (trust.leastCents ** 2 + jumpy + faint ** 2) };
    });
    this.known = now;
    const best = Math.max(...all.map((o) => o.weight));
    let cents = median(all.filter((o) => o.weight > best / 2).map((o) => o.cents));
    let used = all;
    // Steady noise far from the rest counts for little.
    for (let round = 0; round < 3; round++) {
      used = all.map((o) => ({ ...o, weight: o.weight / (1 + ((o.cents - cents) / trust.strayCents) ** 2) ** 2 }));
      cents = average(used);
    }
    const total = used.reduce((sum, o) => sum + o.weight, 0);
    const spread = used.reduce((sum, o) => sum + o.weight * (o.cents - cents) ** 2, 0) / total;
    const effective = total ** 2 / used.reduce((sum, o) => sum + o.weight ** 2, 0);
    return { cents, unsure: Math.sqrt(1 / total + spread / effective) };
  }
}

function average(list: { cents: number; weight: number }[]): number {
  return list.reduce((sum, o) => sum + o.weight * o.cents, 0) / list.reduce((sum, o) => sum + o.weight, 0);
}
