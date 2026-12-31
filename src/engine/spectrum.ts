import { RealFFT } from './fft';

/** Hann-windowed magnitude spectrum in dB. A full-scale sine reads about 0 dB. */
export class SpectrumAnalyser {
  readonly size: number;
  readonly binHz: number;
  private readonly fft: RealFFT;
  private readonly win: Float64Array;
  private readonly buf: Float64Array;
  private readonly re: Float64Array;
  private readonly im: Float64Array;

  constructor(sampleRate: number, size = 16384) {
    this.size = size;
    this.binHz = sampleRate / size;
    this.fft = new RealFFT(size);
    this.win = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
    this.buf = new Float64Array(size);
    this.re = new Float64Array(size / 2 + 1);
    this.im = new Float64Array(size / 2 + 1);
  }

  analyse(samples: ArrayLike<number>): Float32Array<ArrayBuffer> {
    for (let i = 0; i < this.size; i++) this.buf[i] = samples[i]! * this.win[i]!;
    this.fft.forward(this.buf, this.re, this.im);
    const out = new Float32Array(this.size / 2 + 1);
    const scale = 4 / this.size; // 2/N for a one-sided spectrum, and 2 for the Hann window's gain
    for (let k = 0; k < out.length; k++) {
      out[k] = 20 * Math.log10(Math.hypot(this.re[k]!, this.im[k]!) * scale + 1e-9);
    }
    return out;
  }
}
