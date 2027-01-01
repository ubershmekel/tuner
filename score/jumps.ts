import type { Displayed } from '../tests/tuning-sessions';

/** A jump is a move within this many readings, 1/15 s, that the string did not make. */
const READINGS = 4;
/** That much in that time still looks like a smooth move. */
const SMOOTH_CENTS = 3;
/** The display may be this far behind the string. Being behind is another fault. */
const MOST_BEHIND = 0.25;
/** A pluck may move the display, because the string may have been tuned in silence. */
const AFTER_PLUCK = 0.3;
/** Further is another note, which is also counted as wrong. */
const MOST_CENTS = 30;

/** Cents that the display jumped during one note, while the string stood still or moved less. `truth` is a MIDI number. */
export function jumpsIn(readings: Displayed[], from: number, to: number, truth: (time: number) => number): number {
  const shown = readings.filter((r) => r.raw.time >= from + AFTER_PLUCK && r.raw.time < to);
  const pitch = shown.map(({ pitch: p }) => (p?.live && p.settled ? p.note + p.cents / 100 : NaN));
  let total = 0;
  let jump = 0;
  let calm = 0;
  for (let i = READINGS; i < shown.length; i++) {
    const moved = 100 * Math.abs(pitch[i]! - pitch[i - READINGS]!);
    let extra = 0;
    if (moved > SMOOTH_CENTS) {
      const time = shown[i]!.raw.time;
      let real = 0;
      for (let back = 0; back <= MOST_BEHIND; back += 1 / 60) {
        const turned = 100 * Math.abs(truth(time - back) - truth(time - back - READINGS / 60));
        if (turned > real) real = turned;
      }
      extra = Math.max(0, Math.min(MOST_CENTS, moved - SMOOTH_CENTS - real));
    }
    jump = Math.max(jump, extra);
    calm = extra > 0 ? 0 : calm + 1;
    // Several readings see the same jump.
    if (calm > READINGS) [total, jump] = [total + jump, 0];
  }
  return total + jump;
}
