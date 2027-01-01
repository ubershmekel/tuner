import { glide } from '../config';
import { median } from '../stats';

/**
 * Tells a turning peg from a finger on the string, or noise. A network needs it, because it only copes with the kinds of
 * touch it was trained on. The gliding needle uses it to see if the overtones move together, and if the sound is being stopped.
 */
export class Doubts {
  /** When the overtones last agreed. */
  private trustedAt = -Infinity;
  private trusted = 0;
  /** When the pitch last leapt without a pluck. */
  private leaptAt = -Infinity;
  /** True if the latest overtones moved together, as only a peg can move them. */
  together = false;
  private recent: { time: number; cents: number; level: number }[] = [];

  /** After a pluck, anything may have changed. */
  reset(): void {
    this.recent = [];
    this.leaptAt = -Infinity;
  }

  /** Every pitch is now this many cents more. */
  shift(by: number): void {
    this.trusted += by;
    this.recent = this.recent.map((r) => ({ ...r, cents: r.cents + by }));
  }

  /**
   * 'ignore' a reading that is not the string's pitch, or 'wait' with one that may be. `each` is the pitch by each
   * overtone, and `guardSeconds` the longest to doubt it.
   */
  judge(time: number, cents: number, each: number[], level: number, guardSeconds: number): 'ignore' | 'wait' | 'believe' {
    // A turning peg moves every overtone together. When they scatter, something is touching the string.
    const scatter = each.length > 1 ? median(each.map((c) => Math.abs(c - cents))) : Infinity;
    const scattered = each.length > 1 && scatter > Math.max(glide.scatterCents, glide.scatterShare * Math.abs(cents - this.trusted));
    // It takes all of them, and more than two: as a string fades, noise can outvote the last clear overtone.
    this.together = each.length >= 3 && each.every((c) => Math.abs(c - cents) <= glide.togetherCents);
    if (scattered && time - this.trustedAt < guardSeconds) return 'ignore';
    if (!scattered) {
      this.trustedAt = time;
      this.trusted = cents;
    }
    // A quick peg also leaps, but takes every overtone with it. Any other leap is a finger or noise, unless it lasts.
    this.recent = this.recent.filter((r) => time - r.time < glide.slopeSeconds);
    const last = this.recent.at(-1);
    if (last && Math.abs(cents - last.cents) > glide.leapCents && !this.together && time - this.leaptAt > 2 * guardSeconds) this.leaptAt = time;
    this.recent.push({ time, cents, level });
    // A sudden drop in loudness comes before the pitch goes wrong.
    const falling = Math.max(...this.recent.map((r) => r.level)) - level > glide.fallDb;
    return falling || time - this.leaptAt < guardSeconds ? 'wait' : 'believe';
  }
}
