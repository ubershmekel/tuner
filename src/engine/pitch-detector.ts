import { RealFFT } from './fft';

export interface PitchReading {
  /** Hz, or null when nothing periodic was found in range. */
  frequency: number | null;
  /** 0..1. How well the wave repeats at that frequency. */
  confidence: number;
  /** RMS level in dB relative to full scale. -Infinity for digital silence. */
  level: number;
  /** Seconds from the middle of the window's energy to its end. A moving pitch is heard at that middle. */
  age: number;
}

export interface PitchDetectorOptions {
  minHz: number;
  maxHz: number;
  windowSeconds: number;
  /** A peak this fraction of the tallest one is accepted, preferring the shortest period. */
  peakThreshold: number;
}

export const defaultPitchOptions: PitchDetectorOptions = {
  minHz: 50,
  maxHz: 1600,
  windowSeconds: 0.085,
  peakThreshold: 0.9,
};

/**
 * McLeod pitch method: normalised autocorrelation computed by FFT.
 * No DOM or Web Audio dependencies: samples in, reading out.
 */
export class PitchDetector {
  /** Number of samples detect() expects. */
  readonly windowSize: number;
  private readonly opts: PitchDetectorOptions;
  private readonly minLag: number;
  private readonly maxLag: number;
  private readonly fft: RealFFT;
  private readonly x: Float64Array;
  private readonly buf: Float64Array;
  private readonly re: Float64Array;
  private readonly im: Float64Array;
  private readonly nsdf: Float64Array;

  constructor(readonly sampleRate: number, options: Partial<PitchDetectorOptions> = {}) {
    this.opts = { ...defaultPitchOptions, ...options };
    this.windowSize = Math.round(sampleRate * this.opts.windowSeconds);
    this.minLag = Math.max(2, Math.floor(sampleRate / this.opts.maxHz));
    this.maxLag = Math.ceil(sampleRate / this.opts.minHz) + 1;
    if (this.maxLag * 2 > this.windowSize) throw new Error('Window must hold two periods of minHz');

    // Refinement reads lags up to half the window.
    let size = 4;
    while (size < this.windowSize * 1.5 + 2) size *= 2;
    this.fft = new RealFFT(size);
    this.x = new Float64Array(this.windowSize);
    this.buf = new Float64Array(size);
    this.re = new Float64Array(size / 2 + 1);
    this.im = new Float64Array(size / 2 + 1);
    this.nsdf = new Float64Array((this.windowSize >> 1) + 2);
  }

  detect(samples: ArrayLike<number>): PitchReading {
    const w = this.windowSize;
    if (samples.length !== w) throw new Error(`Expected ${w} samples, got ${samples.length}`);

    let mean = 0;
    for (let i = 0; i < w; i++) mean += samples[i]!;
    mean /= w;
    let energy = 0;
    let moment = 0;
    for (let i = 0; i < w; i++) {
      const v = samples[i]! - mean;
      this.x[i] = v;
      energy += v * v;
      moment += v * v * i;
    }
    const level = energy > 0 ? 10 * Math.log10(energy / w) : -Infinity;
    const age = (energy > 0 ? w - moment / energy : w / 2) / this.sampleRate;
    if (energy / w < 1e-14) return { frequency: null, confidence: 0, level, age };

    this.computeNsdf(energy);
    const lag = this.pickLag();
    if (lag === 0) return { frequency: null, confidence: 0, level, age };
    const confidence = Math.max(0, Math.min(1, this.peakAt(lag).value));
    return { frequency: this.sampleRate / this.refine(lag), confidence, level, age };
  }

  private computeNsdf(energy: number): void {
    const { x, buf, re, im, nsdf, fft } = this;
    const w = this.windowSize;
    buf.fill(0);
    buf.set(x);
    fft.forward(buf, re, im);
    // The power spectrum is real and even, so a second forward FFT inverts it (times size).
    const half = fft.size / 2;
    for (let k = 0; k <= half; k++) {
      const p = re[k]! * re[k]! + im[k]! * im[k]!;
      buf[k] = p;
      if (k > 0 && k < half) buf[fft.size - k] = p;
    }
    fft.forward(buf, re, im);

    let m = 2 * energy;
    for (let lag = 0; lag < nsdf.length; lag++) {
      nsdf[lag] = m > 1e-20 ? (2 * re[lag]!) / fft.size / m : 0;
      m -= x[lag]! * x[lag]! + x[w - 1 - lag]! * x[w - 1 - lag]!;
    }
  }

  /** The first peak nearly as tall as the tallest. Zero if there is none. */
  private pickLag(): number {
    const { nsdf, minLag, maxLag } = this;
    let i = 1;
    while (i <= maxLag && nsdf[i]! > 0) i++; // leave the peak at lag 0

    const peaks: number[] = [];
    let best = 0;
    while (i <= maxLag) {
      while (i <= maxLag && nsdf[i]! <= 0) i++;
      let top = 0;
      for (; i <= maxLag && nsdf[i]! > 0; i++) {
        const isPeak = nsdf[i]! >= nsdf[i - 1]! && nsdf[i]! > nsdf[i + 1]!;
        if (isPeak && i >= minLag && (top === 0 || nsdf[i]! > nsdf[top]!)) top = i;
      }
      if (top > 0) {
        peaks.push(top);
        best = Math.max(best, nsdf[top]!);
      }
    }
    return peaks.find((p) => nsdf[p]! >= best * this.opts.peakThreshold) ?? 0;
  }

  private peakAt(i: number): { lag: number; value: number } {
    const a = this.nsdf[i - 1]!;
    const b = this.nsdf[i]!;
    const c = this.nsdf[i + 1]!;
    const curve = a - 2 * b + c;
    if (curve >= 0) return { lag: i, value: b };
    const d = (0.5 * (a - c)) / curve;
    return { lag: i + d, value: b - 0.25 * (a - c) * d };
  }

  /**
   * Measures the period over as many repeats as fit in half the window.
   * Dividing by the repeat count divides the interpolation error too.
   */
  private refine(lag: number): number {
    const { nsdf } = this;
    const first = this.peakAt(lag);
    let period = first.lag;
    const limit = nsdf.length - 2;
    for (let n = 2; n * period < limit - 2; n++) {
      let i = Math.round(n * period);
      const reach = Math.max(2, Math.round(period * 0.05));
      const start = i;
      while (i + 1 < limit && i - start < reach && nsdf[i + 1]! > nsdf[i]!) i++;
      while (i > 1 && start - i < reach && nsdf[i - 1]! > nsdf[i]!) i--;
      const isPeak = nsdf[i]! >= nsdf[i - 1]! && nsdf[i]! >= nsdf[i + 1]!;
      if (!isPeak || nsdf[i]! < first.value * 0.9) break;
      period = this.peakAt(i).lag / n;
    }
    return period;
  }
}
