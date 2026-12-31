import { fading } from './config';
import { RealFFT } from './fft';
import { mostStretch, sharpness } from './stretch';

export interface PartialEstimate {
  hz: number;
  /** The clearest partial's power over the noise around it. */
  snrDb: number;
}

interface View {
  samples: number;
  window: Float64Array;
  /** Scales power so that broadband noise reads the same with either window. */
  scale: number;
}

/**
 * Follows a known pitch into the noise. The autocorrelation detector needs the whole wave to
 * repeat cleanly; this only needs one of the note's partials to stand out from the noise near it.
 */
export class PartialTracker {
  /** Samples estimate() can use at most, and those it needs at least. */
  readonly longWindow: number;
  readonly shortWindow: number;
  private readonly binHz: number;
  private readonly fft: RealFFT;
  private readonly long: View;
  private readonly short: View;
  private readonly buf: Float64Array;
  private readonly re: Float64Array;
  private readonly im: Float64Array;
  private readonly power: Float64Array;
  /** Average room noise per bin, or null before any quiet has been heard. */
  private noise: Float64Array | null = null;
  private readonly nearby: number[] = [];

  constructor(sampleRate: number) {
    this.longWindow = 2 * Math.round(sampleRate * 0.17);
    this.shortWindow = this.longWindow / 2;
    let size = 4;
    while (size < this.longWindow) size *= 2;
    this.fft = new RealFFT(size);
    this.binHz = sampleRate / size;
    this.long = hann(this.longWindow);
    this.short = hann(this.shortWindow);
    this.buf = new Float64Array(size);
    this.re = new Float64Array(size / 2 + 1);
    this.im = new Float64Array(size / 2 + 1);
    this.power = new Float64Array(size / 2 + 1);
  }

  /** Call with audio that holds no note, `dt` seconds after the previous call. */
  learnNoise(samples: Float32Array, dt: number): void {
    this.analyse(samples, this.long);
    if (!this.noise) {
      this.noise = this.power.slice();
      return;
    }
    const mix = 1 - Math.exp(-dt / fading.learnSeconds);
    for (let k = 0; k < this.noise.length; k++) this.noise[k]! += (this.power[k]! - this.noise[k]!) * mix;
  }

  /** Measures the pitch near `hz`. Samples may be longWindow or shortWindow long. `b` is the note's stretch, if known. */
  estimate(samples: Float32Array, hz: number, b = 0): PartialEstimate | null {
    this.analyse(samples, samples.length === this.longWindow ? this.long : this.short);
    const found: { hz: number; snr: number }[] = [];
    const stretch = mostStretch(69 + 12 * Math.log2(hz / 440));
    for (let h = 1; h <= fading.partials; h++) {
      const peak = this.peakNear(hz * h, sharpness(h, stretch));
      if (peak) found.push({ hz: peak.hz / h / 2 ** (sharpness(h, b) / 1200), snr: peak.snr });
    }
    if (found.length === 0) return null;
    const best = found.reduce((a, b) => (b.snr > a.snr ? b : a));
    let sum = 0;
    let weight = 0;
    for (const p of found) {
      const cents = 1200 * Math.log2(p.hz / best.hz);
      if (Math.abs(cents) > fading.agreeCents || p.snr < 10 ** (fading.useDb / 10)) continue;
      sum += cents * p.snr;
      weight += p.snr;
    }
    return { hz: weight > 0 ? best.hz * 2 ** (sum / weight / 1200) : best.hz, snrDb: 10 * Math.log10(best.snr) };
  }

  private peakNear(hz: number, sharp: number): { hz: number; snr: number } | null {
    const { power, binHz } = this;
    const reach = Math.max(binHz * 1.5, hz * (2 ** (fading.searchCents / 1200) - 1));
    const from = Math.max(2, Math.ceil((hz - reach) / binHz));
    const to = Math.min(power.length - 3, Math.floor((hz * 2 ** (sharp / 1200) + reach) / binHz));
    let top = 0;
    for (let k = from; k <= to; k++) {
      const isPeak = power[k]! >= power[k - 1]! && power[k]! > power[k + 1]!;
      if (isPeak && (top === 0 || power[k]! > power[top]!)) top = k;
    }
    if (top === 0) return null;
    const a = Math.log(power[top - 1]! + 1e-30);
    const b = Math.log(power[top]! + 1e-30);
    const c = Math.log(power[top + 1]! + 1e-30);
    const curve = a - 2 * b + c;
    const shift = curve < 0 ? (0.5 * (a - c)) / curve : 0;
    return { hz: (top + shift) * binHz, snr: power[top]! / this.noiseAt(top) };
  }

  /** The louder of the noise beside this bin now, and the noise learned there in quiet. */
  private noiseAt(bin: number): number {
    const { power, noise, nearby, binHz } = this;
    const inner = Math.ceil(12 / binHz);
    const outer = Math.ceil(38 / binHz);
    nearby.length = 0;
    for (let d = inner; d <= outer; d++) {
      if (bin - d > 0) nearby.push(power[bin - d]!);
      if (bin + d < power.length) nearby.push(power[bin + d]!);
    }
    nearby.sort((a, b) => a - b);
    // Noise power is exponentially distributed, so its mean is the median over ln 2.
    let level = nearby[nearby.length >> 1]! / Math.LN2;
    if (noise) for (let k = Math.max(0, bin - 2); k <= bin + 2; k++) level = Math.max(level, noise[k] ?? 0);
    return level + 1e-20;
  }

  private analyse(samples: Float32Array, view: View): void {
    const { buf, re, im, power } = this;
    if (samples.length !== view.samples) throw new Error(`Expected ${view.samples} samples, got ${samples.length}`);
    buf.fill(0);
    for (let i = 0; i < samples.length; i++) buf[i] = samples[i]! * view.window[i]!;
    this.fft.forward(buf, re, im);
    for (let k = 0; k < power.length; k++) power[k] = (re[k]! * re[k]! + im[k]! * im[k]!) * view.scale;
  }
}

function hann(samples: number): View {
  const window = Float64Array.from({ length: samples }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / samples));
  return { samples, window, scale: 1 / window.reduce((sum, v) => sum + v * v, 0) };
}
