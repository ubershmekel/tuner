import { verdict, type TrackedPitch } from '../engine';

export type Tuning = 'low' | 'high' | 'good';

export const IN_TUNE_CENTS = verdict.enterCents;
export const tuningOf = (cents: number): Tuning => (Math.abs(cents) <= IN_TUNE_CENTS ? 'good' : cents < 0 ? 'low' : 'high');

/** Everything Tune displays, worked out once per reading, so that the letter, verdict, Hz and graph cannot disagree. */
export interface Shown extends TrackedPitch {
  /** Null until a new note settles, because there is nothing to say yet. */
  tuning: Tuning | null;
}

/** Judges each reading. Green takes a little more to leave than to enter, so it does not flicker at the edge. */
export class Verdict {
  private last: { note: number; tuning: Tuning | null } = { note: 0, tuning: null };

  judge(pitch: TrackedPitch): Shown {
    const { note, cents, settled } = pitch;
    const stay = this.last.note === note && this.last.tuning === 'good' && Math.abs(cents) <= verdict.leaveCents;
    const tuning = !settled ? null : stay ? 'good' : tuningOf(cents);
    this.last = { note, tuning };
    return { ...pitch, tuning };
  }
}
