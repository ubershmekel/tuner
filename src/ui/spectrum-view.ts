import {
  centsBetween, findPeaks, fundamentalIn, fundamentalPeak, nearestMultiple, nearestNote, SPECTRUM_HIGH_HZ, SPECTRUM_LOW_HZ, strongest,
  type Measurement, type Peak, type Spectrum, type TrackedPitch,
} from '../engine';
import { prepare } from './canvas';
import type { Capture } from './captures';
import { SpectrumPlot } from './spectrum-plot';
import { signed } from './text';

/** Match --live, --saved and --multiple in style.css. */
const LIVE = '#3987e5';
const SAVED = '#d55181';
const MULTIPLE = '#c98500';
const TEXT = '#edf2f6';
const DIM = '#93a1ae';
const BACKGROUND = '#0d1217';

const LABEL_FONT = '13px system-ui, sans-serif';
const LABEL_ROW = 17;
/** One label for about this much width, within these limits. */
const LABEL_WIDTH = 75;
const MIN_LABELS = 3;
const MAX_LABELS = 8;
/** Labels change this often, so that they can be read. */
const LABEL_SECONDS = 0.2;
/** A labelled peak keeps its label until another is this much stronger. */
const KEEP_LABEL_DB = 4;
/** The same peak in the next spectrum is no further away than this. */
const SAME_PEAK_CENTS = 60;
const TAP_REACH = 28;
/** Multiples closer together than this are not drawn, because they would only be a smear. */
const MIN_MULTIPLE_GAP = 5;

/** Something that can be saved. */
export interface Sound {
  measurement: Measurement;
  spectrum: Spectrum;
}

/** Spectrum mode: the live spectrum, its strongest peaks, and where exact multiples of the pitch would fall. */
export class SpectrumView {
  /** A saved sound drawn over the live one. */
  overlay: Capture | null = null;
  /** The peak that was tapped, as it was when last heard, with the fundamental of that moment. */
  private selected: { peak: Peak; fundamental: number | null; belowDb: number; heard: boolean } | null = null;
  /** The pitch the marks belong to. */
  pitch: TrackedPitch | null = null;
  /** Every peak found, lowest first. */
  peaks: Peak[] = [];
  private live: Spectrum | null = null;
  /** The last spectrum that came while a pitch sounded, with that pitch. */
  private sounded: { spectrum: Spectrum; hz: number } | null = null;
  private held: Float32Array | null = null;
  private labelled: Peak[] = [];
  private labelledAt = -Infinity;
  private isFrozen = false;
  private isHolding = false;
  private plot: SpectrumPlot | null = null;
  private labelCount = MIN_LABELS;

  get frozen(): boolean {
    return this.isFrozen;
  }

  get holding(): boolean {
    return this.isHolding;
  }

  setFrozen(frozen: boolean): void {
    this.isFrozen = frozen;
    // Labels lag the curve a little, which would show once it stands still.
    if (frozen) this.findLabels(this.labelledAt);
  }

  setHolding(holding: boolean): void {
    this.isHolding = holding;
    this.held = holding && this.live ? Float32Array.from(this.live.db) : null;
    this.findLabels(-Infinity);
  }

  /** Starts again, live. Keeps the overlay. */
  reset(): void {
    this.isFrozen = this.isHolding = false;
    this.live = this.held = this.pitch = this.selected = this.sounded = null;
    this.peaks = this.labelled = [];
    this.labelledAt = -Infinity;
  }

  addPitch(pitch: TrackedPitch): void {
    if (!this.isFrozen) this.pitch = pitch;
  }

  addSpectrum(db: Float32Array, binHz: number, time: number): void {
    if (this.isFrozen) return;
    this.live = { db, binHz };
    if (this.pitch?.live) this.sounded = { spectrum: this.live, hz: this.pitch.hz };
    if (this.isHolding) {
      this.held ??= Float32Array.from(db);
      for (let k = 0; k < db.length; k++) this.held[k] = Math.max(this.held[k]!, db[k]!);
    }
    // Audio time restarts from zero with the mic.
    if (time >= this.labelledAt && time - this.labelledAt < LABEL_SECONDS) return;
    this.findLabels(time);
  }

  /** Selects the peak at a point on the canvas, or none if there is no peak near it. */
  tap(x: number): void {
    const { plot } = this;
    if (!plot) return;
    const off = (p: Peak) => Math.abs(plot.x(p.hz) - x);
    const near = this.peaks.filter((p) => off(p) < TAP_REACH);
    this.select(near.length > 0 ? near.reduce((a, b) => (off(b) < off(a) ? b : a)) : null);
  }

  select(peak: Peak | null): void {
    // From the curve and not the peaks, because a wide hump may be loudest without counting as a peak.
    const { db, binHz } = this.shown ?? { db: [], binHz: 1 };
    let top = peak?.db ?? 0;
    for (let k = Math.ceil(SPECTRUM_LOW_HZ / binHz); k < Math.min(db.length, SPECTRUM_HIGH_HZ / binHz); k++) top = Math.max(top, db[k]!);
    this.selected = peak && { peak, fundamental: this.fundamental, belowDb: Math.round(top - peak.db), heard: true };
  }

  /** What to say about the selected peak, in two lines, or null if none is selected. */
  describe(a4: number): [string, string] | null {
    if (!this.selected) return null;
    const { peak, fundamental, belowDb } = this.selected;
    const { name, octave, cents } = nearestNote(peak.hz, a4);
    const level = belowDb === 0 ? 'strongest' : `level −${belowDb} dB`;
    const first = `${peak.hz.toFixed(1)} Hz, ${name}${octave} ${signed(cents)} cents`;
    const multiple = fundamental === null ? null : nearestMultiple(peak.hz, fundamental);
    if (!multiple) return [first, capital(level)];
    if (multiple.n === 1 && Math.abs(multiple.cents) < SAME_PEAK_CENTS) return [first, `The fundamental, ${level}`];
    const off = Math.round(multiple.cents);
    const stray = off === 0 ? 'Exactly' : `${Math.abs(off)} cent${Math.abs(off) === 1 ? '' : 's'} ${off < 0 ? 'below' : 'above'}`;
    return [first, `${stray} ${multiple.n} × ${fundamental!.toFixed(1)} Hz, ${level}`];
  }

  draw(canvas: HTMLCanvasElement, a4: number): void {
    const { g, w, h } = prepare(canvas);
    this.labelCount = Math.max(MIN_LABELS, Math.min(MAX_LABELS, Math.floor(w / LABEL_WIDTH)));
    // On a short screen, labels may take up to a third of the height.
    this.labelCount = Math.min(this.labelCount, Math.floor(h / 3 / LABEL_ROW));
    const plot = (this.plot = new SpectrumPlot(g, w, h, this.labelCount * LABEL_ROW + 8));
    plot.drawGrid();
    this.drawMultiples(g, plot);
    const { live, held, overlay } = this;
    if (live) plot.drawCurve(live.db, live.binHz, LIVE, held ? 1 : 2, 'rgba(57, 135, 229, 0.2)');
    if (held && live) plot.drawCurve(held, live.binHz, LIVE, 2);
    if (overlay) plot.drawCurve(overlay.spectrum.db, overlay.spectrum.binHz, SAVED, 2);
    this.drawLabels(g, plot, a4);
    if (this.selected?.heard) ring(g, plot.x(this.selected.peak.hz), plot.y(this.selected.peak.db));
  }

  /** What is drawn brightest, and so what the labels are about. */
  private get shown(): Spectrum | null {
    return this.live && { db: this.held ?? this.live.db, binHz: this.live.binHz };
  }

  /** The brightest curve as a sound to save, while it is frozen or holds peaks. Null without a pitch that belongs to it. */
  get picture(): Sound | null {
    const { shown, pitch } = this;
    if (!shown || !pitch || !(this.isHolding || this.isFrozen)) return null;
    // A spectrum covers a third of a second, so it still shows a note that has just stopped.
    if (!this.isHolding && !pitch.live && !fundamentalPeak(this.peaks, pitch.hz)) return null;
    return moment(shown, pitch.hz);
  }

  /** The last moment that had a pitch, however short the sound was. */
  get heard(): Sound | null {
    return this.sounded && moment(this.sounded.spectrum, this.sounded.hz);
  }

  /** Marks need a pitch that is sounding, or one whose peaks are being held. */
  private get fundamental(): number | null {
    const { pitch } = this;
    return pitch && (pitch.live || this.isHolding) ? fundamentalIn(this.peaks, pitch.hz) : null;
  }

  private findLabels(time: number): void {
    const { shown } = this;
    if (!shown) return;
    this.labelledAt = time;
    this.peaks = findPeaks(shown.db, shown.binHz);
    const same = (a: Peak, b: Peak) => Math.abs(centsBetween(a.hz, b.hz)) < SAME_PEAK_CENTS;
    const favoured = this.peaks.map((p) => (this.labelled.some((l) => same(l, p)) ? { ...p, db: p.db + KEEP_LABEL_DB } : p));
    const chosen = strongest(favoured, this.labelCount).map((p) => p.hz);
    this.labelled = this.peaks.filter((p) => chosen.includes(p.hz));
    const { selected } = this;
    if (selected) {
      const again = this.peaks.filter((p) => same(p, selected.peak));
      // If it has faded, keep describing it as it was.
      selected.heard = false;
      if (again.length > 0) this.select(again.reduce((a, b) => (b.db > a.db ? b : a)));
    }
  }

  private drawMultiples(g: CanvasRenderingContext2D, plot: SpectrumPlot): void {
    const { fundamental } = this;
    if (fundamental === null) return;
    g.strokeStyle = MULTIPLE;
    g.lineWidth = 1.5;
    g.setLineDash([4, 4]);
    g.beginPath();
    for (let n = 1; plot.x(n * fundamental) <= plot.w; n++) {
      const x = plot.x(n * fundamental);
      if (n > 1 && x - plot.x((n - 1) * fundamental) < MIN_MULTIPLE_GAP) break;
      g.moveTo(x, plot.top);
      g.lineTo(x, plot.base);
    }
    g.stroke();
    g.setLineDash([]);
  }

  /** Labels step down from left to right, so the line from a label to its peak never crosses another label. */
  private drawLabels(g: CanvasRenderingContext2D, plot: SpectrumPlot, a4: number): void {
    g.font = LABEL_FONT;
    g.textBaseline = 'middle';
    const texts = this.labelled.map((p) => labelText(p.hz, a4));
    const xs = this.labelled.map((p) => plot.x(p.hz));
    const widths = texts.map((t) => g.measureText(t).width + 8);
    const rows = placeLabels(xs, widths, this.labelCount);
    g.strokeStyle = DIM;
    g.lineWidth = 1;
    g.beginPath();
    this.labelled.forEach((p, i) => {
      g.moveTo(xs[i]!, rows[i]! * LABEL_ROW + 2);
      g.lineTo(xs[i]!, plot.y(p.db));
    });
    g.stroke();
    g.fillStyle = TEXT;
    g.strokeStyle = BACKGROUND;
    g.lineWidth = 4;
    texts.forEach((text, i) => {
      const x = Math.min(xs[i]! + 4, plot.w - widths[i]! + 4);
      const y = (rows[i]! + 0.5) * LABEL_ROW + 2;
      g.strokeText(text, x, y);
      g.fillText(text, x, y);
    });
    g.textBaseline = 'alphabetic';
  }
}

const moment = ({ db, binHz }: Spectrum, hz: number): Sound => ({
  measurement: { hz, spreadCents: 0, seconds: 0 },
  spectrum: { db: Array.from(db).slice(0, Math.ceil(SPECTRUM_HIGH_HZ / binHz) + 1), binHz },
});

const labelText = (hz: number, a4: number): string => {
  const { name, octave, cents } = nearestNote(hz, a4);
  return `${hz.toFixed(hz < 1000 ? 1 : 0)} Hz ${name}${octave} ${signed(cents)}`;
};

/**
 * Picks a row for each label, given from left to right: the highest one with only finished labels in it and
 * below it. With as many rows as labels there is always one.
 */
export function placeLabels(xs: readonly number[], widths: readonly number[], rows: number): number[] {
  const ends: number[] = Array(rows).fill(-Infinity);
  return xs.map((x, i) => {
    let row = rows - 1;
    while (row > 0 && ends[row]! < x && ends[row - 1]! < x) row--;
    ends[row] = x + widths[i]!;
    return row;
  });
}

function ring(g: CanvasRenderingContext2D, x: number, y: number): void {
  g.strokeStyle = TEXT;
  g.lineWidth = 2.5;
  g.beginPath();
  g.arc(x, y, 8, 0, Math.PI * 2);
  g.stroke();
}

const capital = (text: string): string => text[0]!.toUpperCase() + text.slice(1);
