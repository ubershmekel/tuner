import { median } from './stats';
import type { StreamReading } from './stream';

export interface TrackerSettings {
  /** Readings below these are ignored, and the last good one is held. */
  minConfidence: number;
  minLevel: number;
  /** Ignore the pitch for this long after a pluck, while the string settles. */
  attackSeconds: number;
  /**
   * A pluck stretches the string, so it reads a few cents off until it settles. When the same note is
   * plucked again, a shift smaller than this is doubted, less and less until settleSeconds after the pluck.
   */
  pluckCents: number;
  settleSeconds: number;
  medianSeconds: number;
  /** Extra smoothing after the median. */
  easeSeconds: number;
  /** How far past the locked note the pitch must go before another note is considered. */
  leaveCents: number;
  /** How long a new note must last before it is shown. */
  persistSeconds: number;
  /** The same for a jump to an overtone or undertone with no pluck, which is usually a mistake. */
  harmonicPersistSeconds: number;
  /** How long good readings may be missing before the display dims. */
  holdSeconds: number;
}

export const tuneSettings: TrackerSettings = {
  minConfidence: 0.88,
  minLevel: -75,
  attackSeconds: 0.1,
  pluckCents: 5,
  settleSeconds: 0.6,
  medianSeconds: 0.1,
  easeSeconds: 0.08,
  leaveCents: 65,
  persistSeconds: 0.045,
  harmonicPersistSeconds: 0.5,
  holdSeconds: 0.15,
};

/** A doubted shift is still followed this slowly, so constant plucking cannot hide a real one. */
const DOUBT_EASE_SECONDS = 1.5;
/** Readings needed before a big shift is believed. The first ones still contain the pluck itself. */
const BELIEVE_READINGS = 4;

/** Applies the 0..100 Steadiness slider. 50 leaves the mode as designed. */
export function withSteadiness(settings: TrackerSettings, steadiness: number): TrackerSettings {
  const scale = 4 ** ((steadiness - 50) / 50);
  return {
    ...settings,
    medianSeconds: settings.medianSeconds * scale,
    easeSeconds: settings.easeSeconds * scale,
  };
}

export interface TrackedPitch {
  time: number;
  /** MIDI number of the locked note. */
  note: number;
  hz: number;
  /** Distance from the locked note. Negative is low. */
  cents: number;
  /** False while the last good reading is being held. */
  live: boolean;
  onset: boolean;
}

/** Turns jumpy readings into a steady one with a locked note. */
export class PitchTracker {
  settings: TrackerSettings;
  a4: number;
  private note: number | null = null;
  /** Smoothed pitch as a fractional MIDI number. */
  private smooth = 0;
  private recent: { pitch: number; time: number }[] = [];
  private candidate: { note: number; since: number; readings: { pitch: number; time: number }[] } | null = null;
  private onsetAt = -Infinity;
  private goodAt = -Infinity;
  /** True while the last pluck may still be bending the locked note. */
  private doubting = false;
  private lastTime = 0;

  constructor(settings: TrackerSettings, a4 = 440) {
    this.settings = settings;
    this.a4 = a4;
  }

  /** MIDI number of the locked note, or null before the first. */
  get lockedNote(): number | null {
    return this.note;
  }

  /** Distance from the locked note, or 0 before the first. */
  centsFromNote(hz: number): number {
    return this.note === null ? 0 : (69 + 12 * Math.log2(hz / this.a4) - this.note) * 100;
  }

  /** Returns null until the first note is found. */
  update(r: StreamReading): TrackedPitch | null {
    const s = this.settings;
    const dt = r.time - this.lastTime;
    this.lastTime = r.time;
    if (r.onset) {
      this.onsetAt = r.time;
      this.recent = [];
      this.candidate = null;
      this.doubting = true;
    }
    const settling = r.time - this.onsetAt < s.attackSeconds;
    if (!settling && r.frequency !== null && r.confidence >= s.minConfidence && r.level >= s.minLevel) {
      this.accept(69 + 12 * Math.log2(r.frequency / this.a4), r.time, dt);
    }
    if (this.note === null) return null;
    // A pluck on a string that is still ringing should not dim the display while it settles.
    const ringing = settling && this.onsetAt - this.goodAt <= s.holdSeconds;
    return {
      time: r.time,
      note: this.note,
      hz: this.a4 * 2 ** ((this.smooth - 69) / 12),
      cents: (this.smooth - this.note) * 100,
      live: ringing || r.time - this.goodAt <= s.holdSeconds,
      onset: r.onset,
    };
  }

  private accept(pitch: number, time: number, dt: number): void {
    const s = this.settings;
    if (this.note === null || Math.abs(pitch - this.note) * 100 > s.leaveCents) {
      this.consider(pitch, time);
      return;
    }
    this.candidate = null;
    this.goodAt = time;
    this.recent.push({ pitch, time });
    this.recent = this.recent.filter((p) => time - p.time < s.medianSeconds);
    const target = median(this.recent.map((p) => p.pitch));
    const shift = target - this.smooth;
    const doubt = this.doubtCents(shift * 100, time) / 100;
    const doubted = Math.max(-doubt, Math.min(doubt, shift));
    this.smooth += (shift - doubted) * ease(dt, s.easeSeconds) + doubted * ease(dt, DOUBT_EASE_SECONDS);
  }

  /** How many cents of a shift may be the pluck's doing. */
  private doubtCents(shift: number, time: number): number {
    const { attackSeconds, pluckCents, settleSeconds } = this.settings;
    const left = (settleSeconds - (time - this.onsetAt)) / (settleSeconds - attackSeconds);
    // A pluck does not bend a string this far, so it has been retuned.
    const retuned = Math.abs(shift) > pluckCents && this.recent.length >= BELIEVE_READINGS;
    if (left <= 0 || retuned) this.doubting = false;
    return this.doubting ? pluckCents * Math.min(1, left) : 0;
  }

  /** Switches note once the new one has lasted long enough. */
  private consider(pitch: number, time: number): void {
    const s = this.settings;
    const note = Math.round(pitch);
    // Allow a neighbour, so a pitch midway between two notes can still settle.
    if (!this.candidate || Math.abs(pitch - this.candidate.note) * 100 > s.leaveCents) {
      this.candidate = { note, since: time, readings: [] };
    }
    this.candidate.readings.push({ pitch, time });

    const plucked = this.onsetAt > this.goodAt || time - this.onsetAt < 0.4;
    const suspicious = this.note !== null && !plucked && isHarmonicJump(pitch - this.note);
    if (time - this.candidate.since < (suspicious ? s.harmonicPersistSeconds : s.persistSeconds)) return;

    this.recent = this.candidate.readings.filter((p) => time - p.time < s.medianSeconds);
    this.smooth = median(this.recent.map((p) => p.pitch));
    this.note = Math.round(this.smooth);
    this.candidate = null;
    this.goodAt = time;
    this.doubting = false; // there is no earlier reading of this note to prefer
  }
}

const ease = (dt: number, seconds: number): number => 1 - Math.exp(-dt / seconds);

/** True for a move of close to an octave, a twelfth, two octaves and so on, up or down. */
export function isHarmonicJump(semitones: number): boolean {
  return [2, 3, 4, 5].some((n) => Math.abs(Math.abs(semitones) - 12 * Math.log2(n)) < 0.7);
}
