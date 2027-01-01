import { hold } from '../config';
import type { HeardOvertone } from '../overtones';
import { median } from '../stats';
import type { Hearing, Needle } from './needle';

export interface HoldTimes {
  waitSeconds: number;
  driftSeconds: number;
}

/**
 * The needle Tune used until the owner found it unusable: steady, but it stands still while a peg turns and then jumps.
 * Kept to compare others with.
 */
export class SteppingNeedle implements Needle {
  centre: number | null = null;
  settled = false;
  private readonly held = new HeldPitch();
  private recent: { time: number; heard: HeardOvertone[] }[] = [];

  get value(): number | null {
    return this.held.value;
  }

  begin(): void {
    this.interrupt();
    this.centre = this.held.value;
    this.settled = false;
  }

  interrupt(): void {
    this.recent = [];
    this.held.interrupt();
  }

  hear(hearing: Hearing): void {
    const { time, heard, combine, slowness } = hearing;
    this.recent.push({ time, heard });
    this.recent = this.recent.filter((r) => time - r.time < hold.medianSeconds * slowness);
    this.centre = combine(heard);
    const all = this.recent.map((r) => combine(r.heard));
    if (this.wasRetuned(hearing, all)) {
      this.held.restart(time, median(all));
      this.settled = true;
    }
    if (this.recent.length < hold.medianReadings) return;
    const slow = median(all);
    const quick = median(all.filter((_, i) => time - this.recent[i]!.time < hold.quickSeconds));
    // A long median is steadier, but lags behind a peg being turned.
    this.centre = Math.abs(quick - slow) > hold.quickCents ? quick : slow;
    this.held.step(time, this.centre, { waitSeconds: hold.waitSeconds * slowness, driftSeconds: hold.driftSeconds * slowness });
    if (!this.held.doubtful) this.settled = true;
  }

  /** True if a real pluck brought this note back clearly out of its old tuning. */
  private wasRetuned({ sinceAttack, soft }: Hearing, all: number[]): boolean {
    const { value } = this;
    if (value === null || soft || sinceAttack > hold.retunedWithinSeconds || all.length !== hold.retunedReadings) return false;
    const off = all.map((cents) => cents - value);
    return span(off) < hold.stableCents && (Math.min(...off) > hold.retunedCents || Math.max(...off) < -hold.retunedCents);
  }
}

/** The displayed value of one note. It moves only for a sustained, stable change, such as a peg being turned. */
export class HeldPitch {
  /** Cents, or null before the first reading. */
  value: number | null = null;
  private firstAt = 0;
  private lastTime = 0;
  private recent: Reading[] = [];
  /** When the readings left the band. */
  private awaySince: number | null = null;
  private moving = false;
  private movedAt = -Infinity;

  /** True while the readings disagree with the value and it is not yet clear which to believe. */
  get doubtful(): boolean {
    return this.awaySince !== null || this.moving;
  }

  /** Forgets a change that was only beginning, because what follows is a new sound. */
  interrupt(): void {
    this.recent = [];
    this.awaySince = null;
    this.moving = false;
  }

  /** Starts again from here, as for a note never held before. */
  restart(time: number, cents: number): void {
    this.interrupt();
    this.value = cents;
    this.firstAt = time;
  }

  step(time: number, reading: number, times: HoldTimes = hold): number {
    const dt = Math.min(0.1, time - this.lastTime);
    this.lastTime = time;
    if (this.value === null) this.restart(time, reading);
    this.recent.push({ time, cents: reading });
    this.recent = this.recent.filter((r) => time - r.time < hold.trendSeconds);
    const cents = median(this.over(time, hold.glanceSeconds));
    if (time - this.firstAt < hold.firstSeconds) return (this.value = cents);
    const off = cents - this.value!;
    if (Math.abs(off) <= (this.awaySince === null ? hold.bandCents : hold.returnCents)) this.awaySince = null;
    else this.awaySince ??= time;
    if (this.awaySince !== null && time - this.awaySince >= times.waitSeconds) {
      this.moving ||= span(this.over(time, hold.stableSeconds)) < hold.stableCents;
    }
    if (this.moving) {
      this.movedAt = time;
      this.value! += off * ease(dt, hold.easeSeconds);
      // A peg may still be turning, so go along until the readings rest.
      if (Math.abs(cents - this.value!) < hold.arrivedCents && !this.trending(time)) this.interrupt();
    } else if (this.awaySince === null) {
      const settling = time - this.movedAt < hold.afterMoveSeconds;
      if (settling) this.value! += off * ease(dt, Math.min(hold.afterMoveDriftSeconds, times.driftSeconds));
      else if (!this.trending(time)) this.value! += off * ease(dt, times.driftSeconds);
    }
    return this.value!;
  }

  /** True while the readings are on their way somewhere, as when a peg is turning. */
  private trending(time: number): boolean {
    const half = time - hold.trendSeconds / 2;
    const older = this.recent.filter((r) => r.time <= half).map((r) => r.cents);
    if (older.length === 0) return false;
    return Math.abs(median(this.over(time, hold.trendSeconds / 2)) - median(older)) > hold.trendCents;
  }

  private over(time: number, seconds: number): number[] {
    return this.recent.filter((r) => time - r.time < seconds).map((r) => r.cents);
  }
}

interface Reading {
  time: number;
  cents: number;
}

const span = (values: number[]): number => Math.max(...values) - Math.min(...values);
const ease = (dt: number, seconds: number): number => 1 - Math.exp(-dt / seconds);
