import { COLUMNS_PER_SECOND, hzToRow, nearestNote, rowToHz, SPECTROGRAM_ROWS, type TrackedPitch } from '../engine';
import { prepare } from './canvas';

/** The same as the pitch graph. */
const SPAN_SECONDS = 12;
const COLUMNS = SPAN_SECONDS * COLUMNS_PER_SECOND;
/** Scrolls on for this long after a sound, to show how it ends. Includes the delay of the long window. */
const TAIL_SECONDS = 0.6;

/** From the loudest level on screen down to the background. Matches the key in index.html. */
export const RANGE_DB = 60;
/** Nothing quieter than this is ever drawn brightest, or a silent room would look loud. */
const MIN_TOP_DB = -65;
/** Once a loud sound has scrolled away, the rest brightens this fast. */
const BRIGHTEN_DB = 1;

/** Quiet to loud: one hue, always getting lighter. Matches #loudness in style.css. */
const RAMP = ['#0d1217', '#10305a', '#1f5fae', '#4f9bf0', '#eaf4ff'];
const TEXT = '#edf2f6';
const GUTTER = 46;
const TAP_REACH = 24;

interface Column {
  /** Null where the picture paused. */
  levels: Float32Array | null;
  top: number;
}

/** Spectrogram mode: the spectrum over time, newest at the right. */
export class SpectrogramView {
  /** Waits while nothing sounds, like the pitch graph. */
  pauseInSilence = true;
  pitch: TrackedPitch | null = null;
  columns: Column[] = [];
  /** The level drawn brightest. */
  top = MIN_TOP_DB;
  /** The point that was tapped. It scrolls along with the picture. */
  private selected: { column: Column; hz: number; belowDb: number } | null = null;
  private isFrozen = false;
  /** False when the next column does not follow on from the last one. */
  private running = false;
  private heardAt = -Infinity;
  private lastTime = -Infinity;
  private picture: { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D; image: ImageData; pixels: Uint32Array } | null = null;
  private painted = false;
  private size = { w: 0, h: 0 };

  get frozen(): boolean {
    return this.isFrozen;
  }

  setFrozen(frozen: boolean): void {
    this.isFrozen = frozen;
    this.running = false;
  }

  /** Starts again, empty and live. */
  reset(): void {
    this.setFrozen(false);
    this.pitch = this.selected = null;
    this.columns = [];
    this.top = MIN_TOP_DB;
    this.heardAt = this.lastTime = -Infinity;
    this.painted = false;
  }

  addPitch(pitch: TrackedPitch): void {
    if (!this.isFrozen) this.pitch = pitch;
  }

  /** `time` is audio time, which restarts from zero with the mic. */
  addColumn(levels: Float32Array, time: number, sounding: boolean): void {
    if (this.isFrozen) return;
    if (time < this.lastTime) {
      this.heardAt = -Infinity;
      this.running = false;
    }
    this.lastTime = time;
    if (sounding) this.heardAt = time;
    if (this.pauseInSilence && time - this.heardAt > TAIL_SECONDS) {
      this.running = false;
      return;
    }
    if (!this.running && this.columns.length > 0) this.columns.push({ levels: null, top: -Infinity });
    this.running = true;
    this.columns.push({ levels, top: levels.reduce((a, b) => Math.max(a, b), -Infinity) });
    this.columns.splice(0, this.columns.length - COLUMNS);
    if (this.selected && !this.columns.includes(this.selected.column)) this.selected = null;
    const loudest = this.columns.reduce((top, c) => Math.max(top, c.top), MIN_TOP_DB);
    this.top = Math.max(loudest, this.top - BRIGHTEN_DB);
    this.painted = false;
  }

  /** Selects the loudest pitch near a point on the canvas, or nothing if it is dark there. */
  tap(x: number, y: number): void {
    const { w, h } = this.size;
    this.selected = null;
    if (x > w) return;
    const column = this.columns[this.columns.length - 1 - Math.floor(((w - x) / w) * COLUMNS)];
    if (!column?.levels) return;
    const rowAt = (py: number) => (1 - py / h) * SPECTROGRAM_ROWS - 0.5;
    const from = Math.max(0, Math.ceil(rowAt(y + TAP_REACH)));
    const to = Math.min(SPECTROGRAM_ROWS - 1, Math.floor(rowAt(y - TAP_REACH)));
    let best = from;
    for (let row = from; row <= to; row++) if (column.levels[row]! > column.levels[best]!) best = row;
    if (column.levels[best]! < this.top - RANGE_DB) return;
    this.selected = { column, hz: rowToHz(best), belowDb: Math.round(column.top - column.levels[best]!) };
  }

  /** What to say about the tapped point, in two lines. Rough, because a row is a fifth of a semitone. */
  describe(a4: number): [string, string] | null {
    if (!this.selected) return null;
    const { hz, belowDb } = this.selected;
    const { name, octave } = nearestNote(hz, a4);
    return [`About ${hz.toFixed(0)} Hz, near ${name}${octave}`, belowDb === 0 ? 'The strongest at that moment' : `${belowDb} dB below the strongest at that moment`];
  }

  draw(canvas: HTMLCanvasElement): void {
    const { g, w: full, h } = prepare(canvas);
    const w = full - GUTTER;
    this.size = { w, h };
    const xOf = (column: number) => w - ((this.columns.length - column - 0.5) / COLUMNS) * w;
    const yOf = (hz: number) => h * (1 - (hzToRow(hz) + 0.5) / SPECTROGRAM_ROWS);
    g.drawImage(this.paint(), 0, 0, w, h);

    g.strokeStyle = 'rgba(147, 161, 174, 0.22)';
    g.fillStyle = '#93a1ae';
    g.font = '13px system-ui, sans-serif';
    g.textBaseline = 'middle';
    g.lineWidth = 1;
    g.beginPath();
    for (const hz of [100, 200, 500, 1000, 2000, 5000]) {
      g.moveTo(0, yOf(hz));
      g.lineTo(w, yOf(hz));
      g.fillText(hz < 1000 ? String(hz) : `${hz / 1000}k`, w + 8, yOf(hz));
    }
    g.stroke();
    g.fillText('Hz', w + 8, h - 10);
    g.textBaseline = 'alphabetic';

    g.strokeStyle = 'rgba(147, 161, 174, 0.6)';
    g.setLineDash([2, 5]);
    g.beginPath();
    this.columns.forEach(({ levels }, i) => {
      if (levels) return;
      g.moveTo(xOf(i), 0);
      g.lineTo(xOf(i), h);
    });
    g.stroke();
    g.setLineDash([]);

    if (!this.selected) return;
    const x = xOf(this.columns.indexOf(this.selected.column));
    // Dark outside and light inside, so the ring shows on any colour.
    for (const [color, width] of [['#0d1217', 5], [TEXT, 2.5]] as const) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      g.arc(x, yOf(this.selected.hz), 8, 0, Math.PI * 2);
      g.stroke();
    }
  }

  /** One pixel for each column and row. Repainted whole, because the brightness depends on the loudest column. */
  private paint(): HTMLCanvasElement {
    if (!this.picture) {
      const canvas = Object.assign(document.createElement('canvas'), { width: COLUMNS, height: SPECTROGRAM_ROWS });
      const g = canvas.getContext('2d')!;
      const image = g.createImageData(COLUMNS, SPECTROGRAM_ROWS);
      this.picture = { canvas, g, image, pixels: new Uint32Array(image.data.buffer) };
    }
    const { canvas, g, image, pixels } = this.picture;
    if (this.painted) return canvas;
    this.painted = true;
    pixels.fill(COLORS[0]!);
    const scale = (COLORS.length - 1) / RANGE_DB;
    const bottom = this.top - RANGE_DB;
    const first = COLUMNS - this.columns.length;
    this.columns.forEach(({ levels }, i) => {
      if (!levels) return;
      let at = (SPECTROGRAM_ROWS - 1) * COLUMNS + first + i;
      for (let row = 0; row < SPECTROGRAM_ROWS; row++, at -= COLUMNS) {
        pixels[at] = COLORS[Math.max(0, Math.min(COLORS.length - 1, Math.round((levels[row]! - bottom) * scale)))]!;
      }
    });
    g.putImageData(image, 0, 0);
    return canvas;
  }
}

/** The ramp in 256 steps, as the bytes of a pixel. Every browser runs on little-endian machines, so red is lowest. */
const COLORS = Uint32Array.from({ length: 256 }, (_, i) => {
  const at = (i / 255) * (RAMP.length - 1);
  const from = Math.min(RAMP.length - 2, Math.floor(at));
  const channel = (start: number) => {
    const [a, b] = [RAMP[from]!, RAMP[from + 1]!].map((hex) => parseInt(hex.slice(start, start + 2), 16)) as [number, number];
    return Math.round(a + (b - a) * (at - from));
  };
  return ((255 << 24) | (channel(5) << 16) | (channel(3) << 8) | channel(1)) >>> 0;
});
