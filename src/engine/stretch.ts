import { stretch } from './config';
import type { HeardOvertone } from './overtones';
import { median } from './stats';

/**
 * A stiff string's overtones run sharp: f(n) = n f0 √(1 + B n²). This is how many cents overtone n is
 * above n times the fundamental that is heard, for a given B.
 */
export const sharpness = (n: number, b: number): number => 600 * Math.log2((1 + b * n * n) / (1 + b));

/** The most stretch a piano is likely to show at a MIDI note: steady in the bass, then rising. */
export const mostStretch = (note: number): number => stretch.bassB * 2 ** (Math.max(0, note - stretch.bassTo) / stretch.doublesEvery);

interface Learned {
  /** One of each per window heard: B, and how much of the overtones' disagreement it explains. */
  bs: number[];
  fits: number[];
  /** Cents of each overtone from the rest, once B is taken out. */
  strays: Map<number, number[]>;
  stretched: boolean;
  b: number;
  stray: Map<number, number>;
}

/**
 * Learns how each note's overtones are out of line, so that they can all be read as the fundamental.
 * Two things are learned: stretch, where the overtones follow the formula above, and what is left over.
 * The second keeps the reading still when some overtones fade before others.
 */
export class StretchMemory {
  private readonly notes = new Map<number, Learned>();

  learn(note: number, heard: HeardOvertone[]): void {
    // On some guitar strings the fundamental is out of line with the rest, so leave it out if there are enough others.
    const upper = heard.filter((o) => o.n > 1);
    const use = upper.length >= 2 ? upper : heard;
    if (use.length < 2) return;
    let known = this.notes.get(note);
    if (!known) {
      known = { bs: [], fits: [], strays: new Map(), stretched: false, b: 0, stray: new Map() };
      this.notes.set(note, known);
    }
    const found: number[] = [];
    for (const [i, a] of use.entries()) {
      for (const b of use.slice(i + 1)) {
        const ratio = 2 ** ((b.cents - a.cents) / 600);
        found.push((ratio - 1) / (b.n ** 2 - ratio * a.n ** 2));
      }
    }
    const b = Math.max(0, Math.min(stretch.mostB, median(found)));
    const before = disagreement(heard, 0);
    keep(known.bs, b);
    keep(known.fits, before > 0 ? 1 - disagreement(heard, b) / before : 0);
    // Guitar strings and low piano strings are out of line in ways that no stretch explains, so do not pretend it does.
    known.stretched = median(known.fits) > (known.stretched ? stretch.stopFit : stretch.startFit);
    known.b = known.stretched ? median(known.bs) : 0;

    const flat = heard.map((o) => ({ ...o, cents: o.cents - sharpness(o.n, known.b) }));
    const middle = pitchOf(flat);
    for (const { n, cents } of flat) {
      const list = known.strays.get(n) ?? [];
      if (list.length === 0) known.strays.set(n, list);
      keep(list, cents - middle);
      known.stray.set(n, median(list));
    }
  }

  /** B for a note, or 0 if it is not known to be stretched. */
  of(note: number): number {
    return this.notes.get(note)?.b ?? 0;
  }

  /** The pitch of the fundamental in cents, by the median of the overtones. */
  combine(note: number, heard: HeardOvertone[]): number {
    return median(this.flatten(note, heard).map((o) => o.cents));
  }

  /** The overtones with everything known to be out of line taken out, so that each is a reading of the fundamental. */
  flatten(note: number, heard: HeardOvertone[]): HeardOvertone[] {
    const known = this.notes.get(note);
    if (!known) return heard;
    const familiar = heard.filter((o) => known.stray.has(o.n));
    const use = familiar.length > 0 ? familiar : heard;
    return use.map((o) => ({ ...o, cents: o.cents - sharpness(o.n, known.b) - (known.stray.get(o.n) ?? 0) }));
  }

  clear(): void {
    this.notes.clear();
  }
}

/**
 * The pitch of overtones that disagree a little: the louder and higher ones count for more, as they do for any method
 * that looks at how often the whole sound repeats, other tuners included. A plain median read high strings 3 cents flat.
 */
function pitchOf(heard: HeardOvertone[]): number {
  let sum = 0;
  let total = 0;
  for (const { n, cents, db } of heard) {
    const weight = 10 ** (db / 10) * n * n;
    sum += cents * weight;
    total += weight;
  }
  return sum / total;
}

function keep(list: number[], value: number): void {
  list.push(value);
  if (list.length > stretch.keep) list.shift();
}

/** Average distance of the overtones from their median, in cents, once a stretch of `b` is taken out. */
function disagreement(heard: HeardOvertone[], b: number): number {
  const cents = heard.map((o) => o.cents - sharpness(o.n, b));
  const middle = median(cents);
  return cents.reduce((sum, c) => sum + Math.abs(c - middle), 0) / cents.length;
}
