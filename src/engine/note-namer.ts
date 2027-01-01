import { naming } from './config';
import { RealFFT } from './fft';
import { mostStretch } from './stretch';

export interface NamedNote {
  /** MIDI number of the piano key. */
  note: number;
  /** How well the overtone series fits, up to 1. */
  score: number;
}

export interface SpectralPeak {
  hz: number;
  /** Level relative to the strongest peak. */
  db: number;
}

/**
 * Names the note in one window of audio by matching its spectral peaks to the overtones of every piano key.
 * Works when the fundamental is missing. Penalising missing overtones stops it answering an octave too low.
 */
export class NoteNamer {
  readonly windowSize: number;
  readonly binHz: number;
  /** Power of the last window, by bin. */
  readonly power: Float64Array;
  private readonly fft: RealFFT;
  private readonly window: Float64Array;
  private readonly buf: Float64Array;
  private readonly re: Float64Array;
  private readonly im: Float64Array;

  constructor(readonly sampleRate: number) {
    this.windowSize = Math.round(sampleRate * naming.windowSeconds);
    let size = 4;
    while (size < this.windowSize * 1.9) size *= 2;
    this.fft = new RealFFT(size);
    this.binHz = sampleRate / size;
    this.window = Float64Array.from({ length: this.windowSize }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (this.windowSize - 1)));
    this.buf = new Float64Array(size);
    this.re = new Float64Array(size / 2 + 1);
    this.im = new Float64Array(size / 2 + 1);
    this.power = new Float64Array(size / 2 + 1);
  }

  /** Fills `power` from windowSize samples. */
  analyse(samples: Float32Array): void {
    const { buf, re, im, power, window } = this;
    for (let i = 0; i < samples.length; i++) buf[i] = samples[i]! * window[i]!;
    this.fft.forward(buf, re, im);
    for (let k = 0; k < power.length; k++) power[k] = re[k]! * re[k]! + im[k]! * im[k]!;
  }

  /** The strongest peaks of the last window, strongest first. */
  peaks(): SpectralPeak[] {
    const { power, binHz } = this;
    const from = Math.floor(naming.minHz / binHz) + 1;
    const to = Math.min(power.length - 2, Math.floor(naming.maxHz / binHz));
    const tops: number[] = [];
    let most = 0;
    for (let k = from; k <= to; k++) {
      if (power[k]! > power[k - 1]! && power[k]! >= power[k + 1]!) {
        tops.push(k);
        most = Math.max(most, power[k]!);
      }
    }
    const least = most * 10 ** (-naming.rangeDb / 10);
    const loud = tops.filter((k) => power[k]! > least);
    const gap = Math.max(naming.minGapHz, naming.gapBins * binHz);
    return loud
      .map((k) => {
        const [a, b, c] = [Math.log(power[k - 1]! + 1e-30), Math.log(power[k]!), Math.log(power[k + 1]! + 1e-30)];
        return { k, hz: (k + (a - c) / (2 * (a - 2 * b + c))) * binHz, db: 10 * Math.log10(power[k]! / most) };
      })
      .filter((p, _, all) => all.every((q) => q.db <= p.db || (Math.abs(q.hz - p.hz) >= gap && p.db - q.db > this.sideLobe(q.hz - p.hz))))
      .sort((a, b) => b.db - a.db)
      .slice(0, naming.maxPeaks);
  }

  /** The level of the window's own ripples beside a strong peak, `hz` away. They are not sounds. */
  private sideLobe(hz: number): number {
    const bins = (Math.abs(hz) * this.windowSize) / (this.binHz * this.fft.size);
    const { sideLobesDb } = naming;
    return bins < 2 ? sideLobesDb[0]! : (sideLobesDb[Math.round(bins - 2.4)] ?? -Infinity);
  }

  /** The key whose overtones best explain the last window, or null if none does. */
  name(a4: number, peaks = this.peaks()): NamedNote | null {
    if (peaks.length === 0) return null;
    const weights = peaks.map((p) => (p.db + naming.rangeDb) / naming.rangeDb);
    const total = weights.reduce((a, b) => a + b, 0);
    const present = new Float64Array(naming.maxOvertone + 1);
    let best: NamedNote | null = null;
    for (let note = naming.lowest; note <= naming.highest; note++) {
      const f0 = a4 * 2 ** ((note - 69) / 12);
      const stretch = mostStretch(note);
      let explained = 0;
      present.fill(0);
      let highest = 0;
      for (const [i, { hz }] of peaks.entries()) {
        // A low key's overtones lie so close together that most peaks fit one by luck.
        const reach = 2 * Math.max(hz * (2 ** (naming.matchCents / 1200) - 1), naming.matchHz);
        explained -= weights[i]! * naming.luck * Math.min(1, reach / f0);
        const n = this.overtoneAt(hz, f0, stretch);
        if (n === 0) continue;
        explained += weights[i]!;
        present[n] = 1;
        highest = Math.max(highest, n);
      }
      if (highest === 0) continue;
      const expected = Math.min(naming.countMissingTo, highest);
      let found = 0;
      for (let n = 1; n <= expected; n++) found += present[n]!;
      const score = explained / total - naming.missingPenalty * (1 - found / expected);
      if (!best || score > best.score) best = { note, score };
    }
    return best;
  }

  /** Which overtone of f0 a peak is, counting the fundamental as 1. Zero if it is none of them. */
  private overtoneAt(hz: number, f0: number, stretch: number): number {
    const nearest = Math.round(hz / f0);
    for (let n = Math.max(1, nearest - 1); n <= Math.max(1, nearest) && n <= naming.maxOvertone; n++) {
      const exact = n * f0;
      const cents = 1200 * Math.log2(hz / exact);
      const sharp = 600 * Math.log2(1 + stretch * n * n);
      if ((cents > -naming.matchCents && cents < sharp + naming.matchCents) || Math.abs(hz - exact) < naming.matchHz) return n;
    }
    return 0;
  }
}
