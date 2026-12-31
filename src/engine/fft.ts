/** FFT of real input. Size must be a power of two. Allocates only in the constructor. */
export class RealFFT {
  readonly size: number;
  private readonly half: number;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly rev: Uint32Array;
  private readonly zr: Float64Array;
  private readonly zi: Float64Array;

  constructor(size: number) {
    if (size < 4 || (size & (size - 1)) !== 0) throw new Error(`FFT size must be a power of two: ${size}`);
    this.size = size;
    const half = (this.half = size / 2);
    this.cos = new Float64Array(half + 1);
    this.sin = new Float64Array(half + 1);
    for (let k = 0; k <= half; k++) {
      this.cos[k] = Math.cos((2 * Math.PI * k) / size);
      this.sin[k] = Math.sin((2 * Math.PI * k) / size);
    }
    this.rev = new Uint32Array(half);
    for (let i = 1, j = 0; i < half; i++) {
      let bit = half >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      this.rev[i] = j;
    }
    this.zr = new Float64Array(half);
    this.zi = new Float64Array(half);
  }

  /** Writes bins 0..size/2 into re and im (each length size/2 + 1). */
  forward(input: ArrayLike<number>, re: Float64Array, im: Float64Array): void {
    const { half, cos, sin, rev, zr, zi } = this;

    // Pack even samples as real and odd samples as imaginary, then do a half-size complex FFT.
    for (let i = 0; i < half; i++) {
      const j = rev[i]! * 2;
      zr[i] = input[j]!;
      zi[i] = input[j + 1]!;
    }
    for (let len = 2; len <= half; len <<= 1) {
      const h = len >> 1;
      const step = this.size / len;
      for (let k = 0; k < h; k++) {
        const c = cos[k * step]!;
        const s = sin[k * step]!;
        for (let a = k; a < half; a += len) {
          const b = a + h;
          const tr = zr[b]! * c + zi[b]! * s;
          const ti = zi[b]! * c - zr[b]! * s;
          zr[b] = zr[a]! - tr;
          zi[b] = zi[a]! - ti;
          zr[a]! += tr;
          zi[a]! += ti;
        }
      }
    }

    // Separate the two interleaved spectra and combine them.
    for (let k = 0; k <= half; k++) {
      const p = k === half ? 0 : k;
      const q = k === 0 ? 0 : half - k;
      const er = (zr[p]! + zr[q]!) / 2;
      const ei = (zi[p]! - zi[q]!) / 2;
      const or = (zi[p]! + zi[q]!) / 2;
      const oi = (zr[q]! - zr[p]!) / 2;
      re[k] = er + cos[k]! * or + sin[k]! * oi;
      im[k] = ei + cos[k]! * oi - sin[k]! * or;
    }
  }
}
