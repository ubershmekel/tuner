import { glide, trust } from '../config';
import { median } from '../stats';
import { Doubts } from './doubts';
import { limit } from './limit';
import { Trust } from './trust';
import type { Hearing, Needle } from './needle';

/**
 * Always moves towards what is heard, quickly when far away and gently when close. So a turning peg shows at once, and
 * the small wobble of a steady string is smoothed away without the needle ever standing still and then jumping.
 */
export class GlidingNeedle implements Needle {
  value: number | null = null;
  settled = false;
  private lastTime = 0;
  private newAt = -Infinity;
  private recent: { time: number; cents: number }[] = [];
  private readonly doubts = new Doubts();
  private readonly trust = new Trust();

  centre: number | null = null;

  begin(): void {
    this.interrupt();
    // The string may have been retuned since this note was last shown, so start from what is heard.
    this.value = this.centre = null;
    this.settled = false;
  }

  shift(by: number): void {
    if (this.value !== null) this.value += by;
    if (this.centre !== null) this.centre += by;
    this.recent = this.recent.map((r) => ({ ...r, cents: r.cents + by }));
    this.doubts.shift(by);
    this.trust.shift(by);
  }

  interrupt(): void {
    this.recent = [];
    this.doubts.reset();
    this.trust.reset();
  }

  hear(hearing: Hearing): void {
    const each = hearing.flatten(hearing.heard);
    const { cents: now, unsure } = this.trust.combine(hearing.time, each);
    this.move(hearing, each.map((o) => o.cents), now, unsure);
    // Listens around what is shown, so that one stray reading cannot lead the next ones astray, but keeps up with a quick peg.
    this.centre = this.doubts.together || this.value === null ? now : this.value;
  }

  private move({ time, level, sinceAttack, slowness }: Hearing, each: number[], now: number, unsure: number): void {
    const dt = Math.min(0.1, time - this.lastTime);
    this.lastTime = time;
    // Waiting until the overtones agree again made the needle stick and then jump, so it never does. Trust has seen to them.
    const doubt = this.doubts.judge(time, now, each, level, 0);
    if (doubt === 'ignore') return;
    this.recent = this.recent.filter((r) => time - r.time < glide.slopeSeconds);
    this.recent.push({ time, cents: now });
    if (doubt === 'wait') return;
    const glance = this.recent.filter((r) => time - r.time < glide.glanceSeconds).map((r) => r.cents);
    if (glance.length < glide.readings) return;
    const { lead, noise, slope } = this.trend();
    const cents = median(glance) + lead;
    if (this.value === null) {
      this.value = cents;
      this.settled = true;
      this.newAt = time;
      return;
    }
    const off = cents - this.value;
    // A pluck bends the string a little sharp for a moment. That is not the peg.
    const bent = sinceAttack < glide.bendSeconds && off > 0 ? glide.bendSlows : 1;
    const near = glide.nearCents * bent + glide.noiseCounts * noise * (this.doubts.together ? glide.togetherNoise : 1);
    const far = (Math.abs(off) / near) ** glide.sharpness;
    // Nor does a peg make the pitch jump about, as it does when little is left of a sound.
    const straight = this.recent.slice(-glance.length).map((r) => r.cents - slope * (r.time - time));
    const jumpy = this.doubts.together ? 1 : 1 + ((Math.max(...straight) - Math.min(...straight)) / glide.jumpyCents) ** 2;
    let seconds = jumpy * glide.farSeconds + ((glide.nearSeconds * bent - glide.farSeconds) * slowness) / (1 + far);
    if (time - this.newAt < glide.newSeconds) seconds = Math.min(seconds, glide.newFollowSeconds);
    seconds *= 1 + (unsure / trust.unsureCents) ** 2;
    this.value += limit(off * (1 - Math.exp(-dt / seconds)), dt);
  }

  /**
   * The line through the latest readings. `lead` is how far the pitch has probably gone since they were taken, if it is
   * clearly on its way somewhere. `noise` is how far readings typically are from the line. Both in cents.
   */
  private trend(): { lead: number; noise: number; slope: number } {
    const n = this.recent.length;
    if (n < 6) return { lead: 0, noise: 0, slope: 0 };
    const t = this.recent.reduce((sum, r) => sum + r.time, 0) / n;
    const c = this.recent.reduce((sum, r) => sum + r.cents, 0) / n;
    const spread = this.recent.reduce((sum, r) => sum + (r.time - t) ** 2, 0);
    const slope = this.recent.reduce((sum, r) => sum + (r.time - t) * (r.cents - c), 0) / spread;
    const noise = Math.sqrt(this.recent.reduce((sum, r) => sum + (r.cents - c - slope * (r.time - t)) ** 2, 0) / (n - 2));
    const sure = slope ** 2 / (slope ** 2 + glide.slowestTurn ** 2 + (4 * noise ** 2) / spread);
    return { lead: Math.max(-glide.mostLeadCents, Math.min(glide.mostLeadCents, slope * sure * glide.leadSeconds)), noise, slope: slope * sure };
  }
}
