import { median } from './stats';

/** Pitches here are fractional MIDI numbers. */
export interface HeldNote {
  from: number;
  to: number;
  /** Average pitch. */
  pitch: number;
  /** Nearest note, with some slack so an average midway between two does not flicker. */
  note: number;
  /** The pitches in the average so far. */
  averaged: number[];
}

/** About one swing of vibrato, so averaging over it cancels the vibrato. */
const SWING_SECONDS = 0.2;
/** The averages of two neighbouring swings must be this close for the note to count as held. */
const STEADY = 0.2;
/** A held note ends when the latest swing averages this far from the whole. */
const LEAVE = 0.5;
const NOTE_SLACK = 0.6;
/** A quick scoop up to a note is left out while it is further away than this. Even wide vibrato stays inside. */
const SCOOP = 1;
/** Neighbouring readings further apart than this are a leap to another note. Even wide vibrato moves less. */
const LEAP = 1.5;
const MAX_GAP_SECONDS = 0.12;

interface Reading {
  time: number;
  pitch: number;
}

/**
 * Finds held notes and averages each one. Vibrato counts as holding, sliding does not.
 * The last swing is kept out of the average until it is known to belong, so the slide or the
 * sagging breath that ends a note cannot pull it off.
 */
export class HeldNotes {
  /** Oldest first. The last one may still be sounding. */
  readonly notes: HeldNote[] = [];
  /** The last three as given, to leave out single bad readings. */
  private raw: Reading[] = [];
  private recent: Reading[] = [];
  private current: HeldNote | null = null;
  /** The readings averaged so far: the area under them, the time they cover, and the newest. */
  private area = 0;
  private span = 0;
  private counted: Reading | null = null;

  /** The note being held now, or null while sliding or just after a change. */
  get holding(): HeldNote | null {
    return this.current;
  }

  add(time: number, pitch: number): void {
    const last = this.raw.at(-1);
    if (last && time <= last.time) return;
    if (last && time - last.time > MAX_GAP_SECONDS) this.release();
    this.raw = [...this.raw.slice(-2), { time, pitch }];
    if (this.raw.length === 3) this.take(this.raw[1]!.time, median(this.raw.map((r) => r.pitch)));
  }

  private take(time: number, pitch: number): void {
    const last = this.recent.at(-1);
    if (last && Math.abs(pitch - last.pitch) > LEAP) {
      this.current = null;
      this.recent = [];
    }
    this.recent.push({ time, pitch });

    if (!this.current) {
      const since = time - 2 * SWING_SECONDS;
      if (this.recent[0]!.time > since) return;
      while (this.recent[1]!.time <= since) this.recent.shift();
      const split = time - SWING_SECONDS;
      const before = mean(this.recent.filter((r) => r.time <= split));
      const after = mean(this.recent.filter((r) => r.time > split));
      if (Math.abs(after - before) > STEADY) return;
      while (Math.abs(this.recent[0]!.pitch - after) > SCOOP) this.recent.shift();
      this.current = { from: this.recent[0]!.time, to: time, pitch: after, note: Math.round(after), averaged: [] };
      this.area = this.span = 0;
      this.counted = null;
      this.notes.push(this.current);
    }

    const latest = this.recent.filter((r) => r.time > time - SWING_SECONDS);
    if (this.counted && Math.abs(mean(latest) - this.current.pitch) > LEAVE) {
      this.current.to = latest[0]!.time;
      this.current = null;
      this.recent = latest;
      return;
    }
    for (const r of this.recent.slice(0, -latest.length)) this.count(r);
    this.recent = latest;
    this.current.to = time;
    if (this.span > 0) this.current.pitch = this.area / this.span;
    if (Math.abs(this.current.pitch - this.current.note) > NOTE_SLACK) this.current.note = Math.round(this.current.pitch);
  }

  /** Drops notes that ended before `time`. */
  forgetBefore(time: number): void {
    while (this.notes[0] && this.notes[0].to < time) this.notes.shift();
  }

  /** Weighs by time, because readings of a sound that swells and fades are not evenly spaced. */
  private count(r: Reading): void {
    if (this.counted) {
      const dt = r.time - this.counted.time;
      this.area += ((r.pitch + this.counted.pitch) / 2) * dt;
      this.span += dt;
    }
    this.counted = r;
    this.current!.averaged.push(r.pitch);
  }

  /** Ends the current note without clearing the history. */
  release(): void {
    this.current = null;
    this.recent = [];
    this.raw = [];
  }
}

const mean = (readings: Reading[]): number => readings.reduce((sum, r) => sum + r.pitch, 0) / readings.length;
