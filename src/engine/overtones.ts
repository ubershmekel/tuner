import { overtones } from './config';
import { mostStretch, sharpness } from './stretch';

/** Power by frequency of the newest overtones.windowSeconds. NoteNamer has one. */
export interface PowerSpectrum {
  power: Float64Array;
  binHz: number;
}

export interface HeardOvertone {
  /** 1 is the fundamental. */
  n: number;
  /** Distance from n times the reference pitch. */
  cents: number;
  db: number;
}

interface View {
  samples: number;
  count: number;
  window: Float64Array;
}

/**
 * Measures the pitch of each overtone by itself, from how far its phase moves between two overlapping windows.
 * One loud overtone therefore cannot pull the others.
 */
export class OvertoneMeter {
  private readonly short: View;
  private readonly long: View;
  private readonly hop: number;
  private p = { re: 0, im: 0 };
  private q = { re: 0, im: 0 };

  constructor(private readonly sampleRate: number) {
    this.short = view(Math.round(sampleRate * overtones.windowSeconds), overtones.count);
    this.long = view(Math.round(sampleRate * overtones.lowWindowSeconds), overtones.lowCount);
    this.hop = Math.round(sampleRate * overtones.hopSeconds);
  }

  /** Samples needed to measure a note at `hz`. */
  samplesFor(hz: number): number {
    return this.viewFor(hz).samples + this.hop;
  }

  get mostSamples(): number {
    return this.long.samples + this.hop;
  }

  /** The usable overtones of a note near `hz`, given samplesFor(hz) samples and the spectrum at their end. */
  measure(samples: Float32Array, hz: number, spectrum: PowerSpectrum): HeardOvertone[] {
    const v = this.viewFor(hz);
    const top = Math.min(overtones.maxHz, this.sampleRate * 0.45);
    const { fromCents, toCents, leastCents, mostCents, rangeDb } = { ...overtones, ...overtones.scan };
    const stretch = mostStretch(69 + 12 * Math.log2(hz / 440));
    const all: (HeardOvertone & { inPlace: boolean })[] = [];
    for (let n = 1; n <= v.count && hz * n < top; n++) {
      const exact = hz * n;
      const sharp = sharpness(n, stretch);
      const from = exact * 2 ** (fromCents / 1200);
      const to = exact * 2 ** ((toCents + sharp) / 1200);
      const near = v === this.long ? this.scan(samples, v, from, to) : highest(spectrum, from, to);
      const cents = 1200 * Math.log2(this.refine(samples, v, near) / exact);
      const db = 10 * Math.log10(this.q.re ** 2 + this.q.im ** 2 + 1e-18);
      all.push({ n, cents, db, inPlace: cents > leastCents && cents < mostCents + sharp });
    }
    const loudest = Math.max(...all.map((o) => o.db));
    return all.filter((o) => o.inPlace && o.db > loudest - rangeDb);
  }

  private viewFor(hz: number): View {
    return hz < overtones.lowHz ? this.long : this.short;
  }

  /** The loudest frequency between two, closely enough for refine() to find its way from there. */
  private scan(samples: Float32Array, v: View, from: number, to: number): number {
    const { pointsPerBin, stride } = overtones.scan;
    const rate = this.sampleRate;
    const steps = Math.max(2, Math.ceil(((to - from) / rate) * v.samples * pointsPerBin));
    let best = from;
    let most = -1;
    for (let i = 0; i <= steps; i++) {
      const f = from + ((to - from) * i) / steps;
      dft(samples, this.hop, v, f / rate, stride, this.q);
      const power = this.q.re ** 2 + this.q.im ** 2;
      if (power > most) [most, best] = [power, f];
    }
    return best;
  }

  private refine(samples: Float32Array, v: View, hz: number): number {
    const { hop, sampleRate: rate, p, q } = this;
    let f = hz;
    for (let i = 0; i < 2; i++) {
      dft(samples, 0, v, f / rate, 1, p);
      dft(samples, hop, v, f / rate, 1, q);
      const angle = Math.atan2(q.im * p.re - q.re * p.im, q.re * p.re + q.im * p.im) - (2 * Math.PI * f * hop) / rate;
      const turns = angle / (2 * Math.PI);
      const off = ((turns - Math.round(turns)) * rate) / hop;
      f += Math.max(-0.03 * f, Math.min(0.03 * f, off));
    }
    return f;
  }
}

/** The frequency of the loudest bin between two frequencies. */
function highest({ power, binHz }: PowerSpectrum, from: number, to: number): number {
  let top = Math.round(from / binHz);
  for (let k = top; k <= Math.round(to / binHz); k++) if (power[k]! > power[top]!) top = k;
  return top * binHz;
}

/** One frequency of a windowed Fourier transform. `turns` is cycles per sample. */
function dft(samples: Float32Array, from: number, v: View, turns: number, stride: number, out: { re: number; im: number }): void {
  const c = Math.cos(2 * Math.PI * turns * stride);
  const s = -Math.sin(2 * Math.PI * turns * stride);
  let wr = 1;
  let wi = 0;
  let re = 0;
  let im = 0;
  for (let i = 0; i < v.samples; i += stride) {
    const x = samples[from + i]! * v.window[i]!;
    re += x * wr;
    im += x * wi;
    const t = wr * c - wi * s;
    wi = wr * s + wi * c;
    wr = t;
  }
  out.re = re;
  out.im = im;
}

function view(samples: number, count: number): View {
  return { samples, count, window: Float64Array.from({ length: samples }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (samples - 1))) };
}
