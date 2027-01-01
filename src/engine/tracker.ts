import { tracking, type PlainFftSettings, type TuneSettings } from './config';
import { median } from './stats';
import type { StreamReading } from './stream';

/** How a mode listens and reacts. */
export interface TrackerSettings {
  kind: 'follow';
  /** Length of audio behind each reading. Shorter keeps up with fast vibrato, longer is steadier. */
  windowSeconds: number;
  /** Readings below these are ignored, and the last good one is held. */
  minConfidence: number;
  minLevel: number;
  /** Ignore the pitch for this long after a pluck, while the string settles. */
  attackSeconds: number;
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
  /** A pitch moving less than this per reading is sliding, so it is followed across notes. 0 turns this off. */
  glideCents: number;
  /**
   * How far a note must have faded before a lone overtone is taken for what is left of it.
   * When following slides, also how far before the partials are used, because they are too slow for a moving pitch.
   */
  fadedDb: number;
  /**
   * Listens as the first version of Tune did: notes are not checked against their overtones, and the pitch is ignored for
   * dampedSeconds once the level has dropped by dampedDb within dampedReadings, unless a pluck was less than attackSeconds ago.
   */
  original?: { dampedDb: number; dampedReadings: number; dampedSeconds: number; attackSeconds: number };
}

/** Applies the 0..100 Steadiness slider. 50 leaves the mode as designed. */
export function withSteadiness<T extends TrackerSettings | TuneSettings | PlainFftSettings>(settings: T, steadiness: number): T {
  if (settings.kind === 'fft') return settings;
  const scale = 4 ** ((steadiness - 50) / 50);
  if (settings.kind === 'tune') return { ...settings, slowness: settings.slowness * scale };
  return { ...settings, medianSeconds: settings.medianSeconds * scale, easeSeconds: settings.easeSeconds * scale };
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
  /** False while a new note has no pitch worth showing yet. Only Tune takes this long. */
  settled: boolean;
  onset: boolean;
  /** The reading behind this one before smoothing, and when it was heard. Null if there was no good one. */
  heard: { time: number; pitch: number } | null;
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
  /** The last accepted pitch, before smoothing. */
  private lastPitch = 0;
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

  /** Carries on with a note that another mode was showing. */
  adopt(shown: TrackedPitch): void {
    this.note = shown.note;
    this.smooth = this.lastPitch = shown.note + shown.cents / 100;
    this.recent = [];
    this.candidate = null;
    if (shown.live) this.goodAt = shown.time;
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
      settled: true,
      onset: r.onset,
      heard: this.goodAt === r.time ? { time: r.time - r.age, pitch: this.lastPitch } : null,
    };
  }

  private accept(pitch: number, time: number, dt: number): void {
    const s = this.settings;
    if (this.note === null || Math.abs(pitch - this.note) * 100 > s.leaveCents) {
      const sliding = time - this.goodAt < tracking.glideGapSeconds && Math.abs(pitch - this.lastPitch) * 100 < s.glideCents;
      if (this.note === null || !sliding) {
        this.consider(pitch, time);
        return;
      }
    }
    this.candidate = null;
    this.goodAt = time;
    this.lastPitch = pitch;
    this.recent.push({ pitch, time });
    // However short the median, it includes this reading.
    this.recent = this.recent.filter((p) => p.time === time || time - p.time < s.medianSeconds);
    const target = median(this.recent.map((p) => p.pitch));
    this.smooth += (target - this.smooth) * ease(dt, s.easeSeconds);
    if (Math.abs(this.smooth - this.note) * 100 > s.leaveCents) this.note = Math.round(this.smooth);
  }

  /** Switches note once the new one has lasted long enough. */
  private consider(pitch: number, time: number): void {
    const s = this.settings;
    const note = Math.round(pitch);
    const last = this.candidate?.readings.at(-1);
    const sliding = last && time - last.time < tracking.glideGapSeconds && Math.abs(pitch - last.pitch) * 100 < s.glideCents;
    // Allow a neighbour, so a pitch midway between two notes can still settle.
    if (!this.candidate || (!sliding && Math.abs(pitch - this.candidate.note) * 100 > s.leaveCents)) {
      this.candidate = { note, since: time, readings: [] };
    }
    this.candidate.readings.push({ pitch, time });

    const plucked = this.onsetAt > this.goodAt || time - this.onsetAt < 0.4;
    const suspicious = this.note !== null && !plucked && isHarmonicJump(pitch - this.note);
    if (time - this.candidate.since < (suspicious ? s.harmonicPersistSeconds : s.persistSeconds)) return;

    this.recent = this.candidate.readings.filter((p) => p.time === time || time - p.time < s.medianSeconds);
    this.smooth = median(this.recent.map((p) => p.pitch));
    this.note = Math.round(this.smooth);
    this.candidate = null;
    this.goodAt = time;
    this.lastPitch = pitch;
  }
}

const ease = (dt: number, seconds: number): number => 1 - Math.exp(-dt / seconds);

/** True for a move of close to an octave, a twelfth, two octaves and so on, up or down. */
export function isHarmonicJump(semitones: number): boolean {
  return [2, 3, 4, 5].some((n) => Math.abs(Math.abs(semitones) - 12 * Math.log2(n)) < 0.7);
}
