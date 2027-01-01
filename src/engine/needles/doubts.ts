import { glide } from '../config';
import { median } from '../stats';

/**
 * Tells a turning peg from a finger on the string, or noise. Every needle that moves at once needs this, neural or not:
 * a network only copes with the kinds of touch it was trained on.
 */
export class Doubts {
  /** When the overtones last agreed. */
  private trustedAt = -Infinity;
  /** When the pitch last leapt without a pluck. */
  private leaptAt = -Infinity;
  private recent: { time: number; cents: number; level: number }[] = [];

  /** After a pluck, anything may have changed. */
  reset(): void {
    this.recent = [];
    this.leaptAt = -Infinity;
  }

  /** 'ignore' a reading that is not the string's pitch, or 'wait' with one that may be. `each` is the pitch by each overtone. */
  judge(time: number, cents: number, each: number[], level: number): 'ignore' | 'wait' | 'believe' {
    // A turning peg moves every overtone together. When they scatter, something is touching the string.
    const scattered = each.length > 1 && median(each.map((c) => Math.abs(c - cents))) > glide.scatterCents;
    if (scattered && time - this.trustedAt < glide.doubtSeconds) return 'ignore';
    if (!scattered) this.trustedAt = time;
    // A peg turns smoothly. A leap is a finger or noise, unless it lasts.
    this.recent = this.recent.filter((r) => time - r.time < glide.slopeSeconds);
    const last = this.recent.at(-1);
    if (last && Math.abs(cents - last.cents) > glide.leapCents && time - this.leaptAt > 2 * glide.doubtSeconds) this.leaptAt = time;
    this.recent.push({ time, cents, level });
    // A sudden drop in loudness comes before the pitch goes wrong.
    const falling = Math.max(...this.recent.map((r) => r.level)) - level > glide.fallDb;
    return falling || time - this.leaptAt < glide.doubtSeconds ? 'wait' : 'believe';
  }
}
