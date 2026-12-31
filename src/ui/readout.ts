import { centsBetween, median } from '../engine';

const SPAN_MS = 500;

export interface Readout {
  hz: number;
  /** Half the range holding the middle 90% of readings, in cents. */
  spread: number;
}

/**
 * Median of the last half second, so the page can be compared with another tuner.
 * This is a stand-in for the real note lock and smoothing, which come with the full engine.
 */
export class HalfSecondMedian {
  private recent: { hz: number; at: number }[] = [];

  add(hz: number, at: number): Readout {
    this.recent.push({ hz, at });
    this.recent = this.recent.filter((r) => at - r.at < SPAN_MS);
    // Follow the newest few readings, so a new note is not averaged with the old one.
    const now = median(this.recent.slice(-5).map((r) => r.hz));
    const same = this.recent.map((r) => r.hz).filter((f) => Math.abs(centsBetween(f, now)) < 60);
    const mid = median(same);
    const off = same.map((f) => centsBetween(f, mid)).sort((a, b) => a - b);
    const trim = Math.floor(off.length * 0.05);
    return { hz: mid, spread: (off[off.length - 1 - trim]! - off[trim]!) / 2 };
  }

  clear(): void {
    this.recent = [];
  }
}
