import { centsBetween } from './notes';
import { median } from './stats';

export interface Peak {
  hz: number;
  db: number;
}

/** The range the spectrum is shown over, and searched for peaks. */
export const SPECTRUM_LOW_HZ = 50;
export const SPECTRUM_HIGH_HZ = 8000;

/** How far a peak must stand above the noise beside it. */
const STAND_OUT_DB = 15;
/** Peaks further than this below the strongest are left out. */
const RANGE_DB = 60;
/** Only the highest point this close counts, so a wobbling overtone is one peak and not several. */
const REACH_CENTS = 50;
/** The same for low peaks. Wide enough to cover the ripples beside a strong peak. */
const REACH_BINS = 6;
/** How much further out the noise is looked at. */
const NOISE_BINS = 40;
/** A steady tone is at most this many bins wide at WIDTH_DB below its top. */
const STEADY_BINS = 3;
const WIDTH_DB = 7;

/** Finds the peaks of a Hann-windowed spectrum, lowest first. Does not assume that they are harmonic. */
export function findPeaks(db: ArrayLike<number>, binHz: number): Peak[] {
  const found: Peak[] = [];
  const last = Math.min(db.length - 2, Math.floor(SPECTRUM_HIGH_HZ / binHz));
  for (let k = Math.max(1, Math.ceil(SPECTRUM_LOW_HZ / binHz)); k <= last; k++) {
    if (!(db[k]! > db[k - 1]! && db[k]! >= db[k + 1]!)) continue;
    const reach = Math.max(REACH_BINS, Math.round(k * (2 ** (REACH_CENTS / 1200) - 1)));
    if (!isHighest(db, k, reach)) continue;
    if (db[k]! - noiseBeside(db, k, reach) < STAND_OUT_DB) continue;
    const peak = { hz: centre(db, k, reach) * binHz, db: db[k]! };
    // Two high points of one wide peak can have the same middle.
    const before = found.at(-1);
    if (!before || peak.hz - before.hz > reach * binHz) found.push(peak);
    else if (peak.db > before.db) found[found.length - 1] = peak;
  }
  const top = Math.max(...found.map((p) => p.db));
  return found.filter((p) => p.db > top - RANGE_DB);
}

/** The strongest `count` peaks, lowest first. */
export function strongest(peaks: readonly Peak[], count: number): Peak[] {
  return [...peaks].sort((a, b) => b.db - a.db).slice(0, count).sort((a, b) => a.hz - b.hz);
}

export interface Multiple {
  n: number;
  hz: number;
  /** How far the peak is from the exact multiple. */
  cents: number;
}

/** The exact multiple of the fundamental nearest to a peak, or null for a peak below the fundamental. */
export function nearestMultiple(hz: number, fundamental: number): Multiple | null {
  const n = Math.round(hz / fundamental);
  if (n < 1 || hz / fundamental < 0.9) return null;
  return { n, hz: n * fundamental, cents: centsBetween(hz, n * fundamental) };
}

function isHighest(db: ArrayLike<number>, k: number, reach: number): boolean {
  for (let i = Math.max(0, k - reach); i <= Math.min(db.length - 1, k + reach); i++) if (db[i]! > db[k]!) return false;
  return true;
}

function noiseBeside(db: ArrayLike<number>, k: number, reach: number): number {
  const beside: number[] = [];
  for (let d = reach + 1; d <= reach + NOISE_BINS; d++) {
    if (k - d > 0) beside.push(db[k - d]!);
    if (k + d < db.length) beside.push(db[k + d]!);
  }
  return median(beside);
}

/** Position of a peak in fractional bins. */
function centre(db: ArrayLike<number>, k: number, reach: number): number {
  let from = k;
  let to = k;
  while (from - 1 >= Math.max(0, k - reach) && db[from - 1]! > db[k]! - WIDTH_DB) from--;
  while (to + 1 <= Math.min(db.length - 1, k + reach) && db[to + 1]! > db[k]! - WIDTH_DB) to++;
  if (to - from + 1 > STEADY_BINS) {
    // The pitch moved while it was measured, so take the middle of the energy. The highest point is
    // often near one end of the movement, so centre on the result and look again.
    let middle = k;
    for (let round = 0; round < 4; round++) middle = energyCentre(db, Math.round(middle), reach);
    return middle;
  }
  // Exact for a steady tone through a Hann window.
  const side = db[k + 1]! > db[k - 1]! ? 1 : -1;
  const ratio = 10 ** ((db[k + side]! - db[k]!) / 20);
  return k + side * Math.max(0, (2 * ratio - 1) / (ratio + 1));
}

function energyCentre(db: ArrayLike<number>, k: number, reach: number): number {
  let sum = 0;
  let weight = 0;
  for (let i = Math.max(0, k - reach); i <= Math.min(db.length - 1, k + reach); i++) {
    const power = 10 ** (db[i]! / 10);
    sum += i * power;
    weight += power;
  }
  return sum / weight;
}

/** The fundamental's own peak must be this close to the detected pitch, and not too faint to be exact. */
const SAME_CENTS = 100;
const FAINT_DB = 30;

/**
 * The fundamental as this spectrum has it. The detected pitch covers other moments than the spectrum, so
 * comparing overtones with it would make a bending sound look out of tune with itself.
 */
export function fundamentalIn(peaks: readonly Peak[], pitchHz: number): number {
  const top = Math.max(...peaks.map((p) => p.db));
  return fundamentalPeak(peaks.filter((p) => p.db > top - FAINT_DB), pitchHz)?.hz ?? pitchHz;
}

/** The detected peak closest to the fundamental, if there is one. */
export function fundamentalPeak(peaks: readonly Peak[], pitchHz: number): Peak | null {
  const off = (p: Peak) => Math.abs(centsBetween(p.hz, pitchHz));
  const near = peaks.filter((p) => off(p) < SAME_CENTS);
  return near.length > 0 ? near.reduce((a, b) => (off(b) < off(a) ? b : a)) : null;
}

export interface Overtone {
  hz: number;
  db: number;
  /** Times the fundamental. A whole number would be exactly harmonic. */
  ratio: number;
  /** Level compared with the strongest peak, which may be the fundamental. */
  relativeDb: number;
}

/** The strongest overtones, lowest first. Anything below the fundamental, such as rumble, is left out. */
export function strongestOvertones(peaks: readonly Peak[], pitchHz: number, count: number): Overtone[] {
  const fundamental = fundamentalIn(peaks, pitchHz);
  const above = peaks.filter((p) => centsBetween(p.hz, fundamental) > SAME_CENTS);
  const top = Math.max(...peaks.map((p) => p.db));
  return strongest(above, count).map((p) => ({ ...p, ratio: p.hz / fundamental, relativeDb: p.db - top }));
}
