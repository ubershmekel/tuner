import { SPECTRUM_HIGH_HZ, SPECTRUM_LOW_HZ } from '../engine';

const TOP_DB = 0;
const BOTTOM_DB = -120;
const OCTAVES = Math.log2(SPECTRUM_HIGH_HZ / SPECTRUM_LOW_HZ);
const AXIS_HEIGHT = 18;

/** Where frequencies and levels go on a canvas. Shared by Spectrum mode and Mic check. */
export class SpectrumPlot {
  /** Bottom of the plot, above the axis labels. */
  readonly base: number;

  /** `top` leaves room above the plot. */
  constructor(
    private readonly g: CanvasRenderingContext2D,
    readonly w: number,
    h: number,
    readonly top = 0,
  ) {
    this.base = h - AXIS_HEIGHT;
  }

  x(hz: number): number {
    return (Math.log2(hz / SPECTRUM_LOW_HZ) / OCTAVES) * this.w;
  }

  hz(x: number): number {
    return SPECTRUM_LOW_HZ * 2 ** ((x / this.w) * OCTAVES);
  }

  y(db: number): number {
    const y = this.top + ((TOP_DB - db) / (TOP_DB - BOTTOM_DB)) * (this.base - this.top);
    return Math.max(this.top, Math.min(this.base, y));
  }

  drawGrid(): void {
    const { g, w, top, base } = this;
    g.strokeStyle = '#26303a';
    g.fillStyle = '#93a1ae';
    g.lineWidth = 1;
    g.beginPath();
    g.textAlign = 'center';
    for (const hz of [100, 200, 500, 1000, 2000, 5000]) {
      g.moveTo(this.x(hz), top);
      g.lineTo(this.x(hz), base);
      g.fillText(hz < 1000 ? String(hz) : `${hz / 1000}k`, this.x(hz), base + AXIS_HEIGHT - 4);
    }
    g.textAlign = 'left';
    for (let level = -20; level > BOTTOM_DB; level -= 20) {
      g.moveTo(0, this.y(level));
      g.lineTo(w, this.y(level));
      if (level % 40 === 0) g.fillText(`${level} dB`, 4, this.y(level) - 4);
    }
    g.stroke();
  }

  /** Draws one spectrum as a line, with the area below it tinted if a fill is given. */
  drawCurve(db: ArrayLike<number>, binHz: number, color: string, width: number, fill?: string): void {
    const { g, w, base } = this;
    g.beginPath();
    for (let x = 0; x <= w; x++) {
      const from = this.hz(x) / binHz;
      const to = this.hz(x + 1) / binHz;
      let level = -Infinity;
      if (to - from < 1) {
        const i = Math.min(db.length - 2, Math.floor(from));
        level = db[i]! + (db[i + 1]! - db[i]!) * Math.min(1, from - i);
      } else {
        for (let i = Math.floor(from); i < to && i < db.length; i++) level = Math.max(level, db[i]!);
      }
      g.lineTo(x, this.y(level));
    }
    g.strokeStyle = color;
    g.lineWidth = width;
    g.lineJoin = 'round';
    g.stroke();
    if (!fill) return;
    g.lineTo(w, base);
    g.lineTo(0, base);
    g.fillStyle = fill;
    g.fill();
  }
}
