import type { EngineModeSettings, EngineReading } from '../src/engine';
import { jumpsIn } from './jumps';

/** One note played in a sound, and what Tune should make of it. */
export interface Span {
  from: number;
  to: number;
  midi: number;
  /** True cents from the note at each moment, if known. A pluck's own bend is not part of it: it is not the tuning. */
  cents?: (t: number) => number;
  /** The pitch is changing on purpose, so movement is not a fault. */
  turning?: boolean;
  /** The note should stay undimmed until this time. */
  liveUntil?: number;
}

export interface Sound {
  samples: Float32Array;
  rate: number;
  spans: Span[];
  /** Spans in which nothing sounds, so nothing may be shown as live. */
  silent?: [number, number][];
  /** How old the sound in a reading is, in seconds. Only forgiven in Follow: in Tune, delay is a fault. */
  lag?: number;
  /** Replaces the usual judge. */
  judge?: (readings: EngineReading[]) => Partial<Faults>;
}

/** Tune's loss is the average of its groups, because following a peg matters as much as holding still, however many sounds test it. */
export const groups = ['real tunings', 'real notes', 'made-up pegs', 'made-up notes'] as const;
export type Group = (typeof groups)[number] | 'Follow';

export interface Case {
  id: string;
  family: string;
  group: Group;
  /** Kept out of tuning: a check that a gain on the other cases is real. */
  heldOut: boolean;
  /** Rough length, used to share out the work. */
  seconds: number;
  /** Tune, if left out. */
  settings?: EngineModeSettings;
  make: () => Sound | Promise<Sound>;
  /** This is another case with its pitch shifted by a known amount, so its readings should differ by exactly that. */
  shiftOf?: { id: string; cents: number };
}

/** Averages per note. */
export interface Faults {
  /** Seconds showing another note, or none, from GRACE after the attack. */
  wrong: number;
  /** Seconds until the right note first has a reading. */
  late: number;
  /** While a peg turns, seconds standing still or well behind it. */
  stuck: number;
  /** Cents that the display jumped when the string did not. See jumps.ts. */
  jumped: number;
  /** Cents between the lowest and highest reading of the same tuning. While a peg turns, cents moved the wrong way. */
  moved: number;
  /** Cents from the true pitch, averaged over the note. */
  error: number;
  /** Seconds dimmed while the note could still be heard. */
  dimmed: number;
  /** Seconds showing a note that nobody played. */
  ghost: number;
  /** Cents jumped over while a peg turned quickly. */
  skipped: number;
}

/**
 * What each fault costs. This is the owner's priorities as numbers: a second of the wrong note is as bad as 10 cents of
 * movement. They tried several settings by hand, and sticking and then jumping bothered them most. `error` keeps the needle honest: a frozen reading never moves, but is wrong as soon as a peg is turned.
 */
export const COST: Faults = { wrong: 10, late: 5, stuck: 10, jumped: 2, moved: 1, error: 1, dimmed: 2, ghost: 10, skipped: 0.5 };
const NONE: Faults = { wrong: 0, late: 0, stuck: 0, jumped: 0, moved: 0, error: 0, dimmed: 0, ghost: 0, skipped: 0 };
export const FAULTS = Object.keys(COST) as (keyof Faults)[];

const GRACE = 0.3;
/** A string's first pluck has this long to settle before its movement counts. */
const FIRST_GRACE = 0.5;
const MOST_LATE = 1;
/** Past this far from the true pitch, a reading is another note. */
const WRONG_CENTS = 60;

export interface Result {
  faults: Faults;
  /** Typical pitch shown in each span, in semitones, or null if the note was never shown. */
  pitches: (number | null)[];
}

export const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
const middle = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1] ?? null;

/** One sound cannot cost more than this, or a single hopeless one would outweigh all the others. */
const MOST_LOSS = 50;
export const lossOf = (f: Faults): number => Math.min(MOST_LOSS, FAULTS.reduce((sum, k) => sum + COST[k] * f[k], 0));

export function judge(readings: EngineReading[], { spans, silent = [], lag = 0, judge: own }: Sound): Result {
  if (own) return { faults: { ...NONE, ...own(readings) }, pitches: [] };
  const step = readings.length > 1 ? readings[1]!.raw.time - readings[0]!.raw.time : 0;
  const values = new Map<number, number[]>();
  const wrong: number[] = [];
  const late: number[] = [];
  const error: number[] = [];
  const dimmed: number[] = [];
  const jumped: number[] = [];
  const pitches: Result['pitches'] = [];

  for (const { from, to, midi, cents, turning, liveUntil } of spans) {
    const during = readings.filter((r) => r.raw.time >= from && r.raw.time < to);
    const isRight = ({ raw, pitch }: EngineReading) =>
      pitch !== null && (cents ? Math.abs((pitch.note - midi) * 100 + pitch.cents - cents(raw.time - lag)) < WRONG_CENTS : pitch.note === midi);
    const first = during.find((r) => isRight(r) && r.pitch!.settled !== false);
    late.push(first ? Math.min(MOST_LATE, first.raw.time - from) : MOST_LATE);
    const after = during.filter((r) => r.raw.time >= from + GRACE);
    wrong.push(after.filter((r) => !isRight(r)).length * step);
    const good = after.filter((r) => isRight(r) && r.pitch!.settled !== false);
    const shown = good.map((r) => ({ time: r.raw.time, cents: (r.pitch!.note - midi) * 100 + r.pitch!.cents }));
    if (cents) error.push(mean(shown.map((s) => Math.abs(s.cents - cents(s.time - lag)))));
    // Without the true pitch, nobody knows which moves of a turning peg are real.
    if (cents || !turning) jumped.push(jumpsIn(readings, from, to, (t) => midi + (cents?.(t) ?? 0) / 100));
    pitches.push(shown.length ? midi + middle(shown.map((s) => s.cents))! / 100 : null);
    if (!turning) {
      const seen = values.get(midi);
      // Where the true pitch is known, measure from it, so a string retuned between plucks may move.
      const all = shown.filter((s) => seen || s.time > from + FIRST_GRACE).map((s) => s.cents - (cents?.(s.time) ?? 0));
      values.set(midi, [...(seen ?? []), ...all]);
    }
    if (liveUntil) dimmed.push(after.filter((r) => r.raw.time < liveUntil && !r.pitch?.live).length * step);
  }

  let ghosts = 0;
  for (const { raw, pitch } of readings) {
    if (!pitch?.live) continue;
    if (silent.some(([a, b]) => raw.time >= a && raw.time < b)) ghosts++;
    else {
      const next = spans.findIndex((s) => s.from > raw.time);
      const last = (next < 0 ? spans.length : next) - 1;
      // Between notes, only the one before may be on the screen, or the next one early.
      if (last >= 0 && raw.time >= spans[last]!.to && ![spans[last], spans[last + 1]].some((s) => s && Math.abs(s.midi - pitch.note) <= 1)) ghosts++;
    }
  }
  const moved = [...values.values()].map((v) => (v.length ? Math.max(...v) - Math.min(...v) : 0));
  return {
    pitches,
    faults: { ...NONE, wrong: mean(wrong), late: mean(late), jumped: mean(jumped), moved: mean(moved), error: mean(error), dimmed: mean(dimmed), ghost: (ghosts * step) / Math.max(1, spans.length) },
  };
}
