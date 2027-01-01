import { glide } from '../config';
import { median } from '../stats';
import { Doubts } from './doubts';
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

  /** Listens around what is shown, so that one stray reading cannot lead the next ones astray. */
  get centre(): number | null {
    return this.value;
  }

  begin(): void {
    this.interrupt();
    // The string may have been retuned since this note was last shown, so start from what is heard.
    this.value = null;
    this.settled = false;
  }

  interrupt(): void {
    this.recent = [];
    this.doubts.reset();
  }

  hear({ time, heard, combine, flatten, level, sinceAttack, slowness }: Hearing): void {
    const dt = Math.min(0.1, time - this.lastTime);
    this.lastTime = time;
    const now = combine(heard);
    const doubt = this.doubts.judge(time, now, flatten(heard).map((o) => o.cents), level);
    if (doubt === 'ignore') return;
    this.recent = this.recent.filter((r) => time - r.time < glide.slopeSeconds);
    this.recent.push({ time, cents: now });
    if (doubt === 'wait') return;
    const glance = this.recent.filter((r) => time - r.time < glide.glanceSeconds).map((r) => r.cents);
    if (glance.length < glide.readings) return;
    const { lead, noise } = this.trend();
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
    const near = glide.nearCents * bent + glide.noiseCounts * noise;
    const far = (Math.abs(off) / near) ** glide.sharpness;
    // Nor does a peg make the pitch jump about, as it does when little is left of a sound.
    const jumpy = 1 + ((Math.max(...glance) - Math.min(...glance)) / glide.jumpyCents) ** 2;
    let seconds = jumpy * glide.farSeconds + ((glide.nearSeconds * bent - glide.farSeconds) * slowness) / (1 + far);
    if (time - this.newAt < glide.newSeconds) seconds = Math.min(seconds, glide.newFollowSeconds);
    this.value += off * (1 - Math.exp(-dt / seconds));
  }

  /**
   * The line through the latest readings. `lead` is how far the pitch has probably gone since they were taken, if it is
   * clearly on its way somewhere. `noise` is how far readings typically are from the line. Both in cents.
   */
  private trend(): { lead: number; noise: number } {
    const n = this.recent.length;
    if (n < 6) return { lead: 0, noise: 0 };
    const t = this.recent.reduce((sum, r) => sum + r.time, 0) / n;
    const c = this.recent.reduce((sum, r) => sum + r.cents, 0) / n;
    const spread = this.recent.reduce((sum, r) => sum + (r.time - t) ** 2, 0);
    const slope = this.recent.reduce((sum, r) => sum + (r.time - t) * (r.cents - c), 0) / spread;
    const noise = Math.sqrt(this.recent.reduce((sum, r) => sum + (r.cents - c - slope * (r.time - t)) ** 2, 0) / (n - 2));
    const sure = slope ** 2 / (slope ** 2 + glide.slowestTurn ** 2 + (4 * noise ** 2) / spread);
    return { lead: Math.max(-glide.mostLeadCents, Math.min(glide.mostLeadCents, slope * sure * glide.leadSeconds)), noise };
  }
}
