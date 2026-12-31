import { noteName } from '../engine';
import { prepare } from './canvas';

export interface GraphPoint {
  time: number;
  note: number;
  cents: number;
  live: boolean;
  onset: boolean;
}

export type Tuning = 'low' | 'high' | 'good';
export const IN_TUNE_CENTS = 2;
export const tuningOf = (cents: number): Tuning =>
  Math.abs(cents) <= IN_TUNE_CENTS ? 'good' : cents < 0 ? 'low' : 'high';

export const COLORS: Record<Tuning, string> = { low: '#4aa3ff', high: '#ff6257', good: '#3fdc8b' };
const TEXT = '#edf2f6';
const DIM = '#93a1ae';
const SPAN_SECONDS = 12;
/** Silence longer than this is cut down to it. */
const MAX_GAP_SECONDS = 0.25;
/** A pluck is heard this long before its pitch, at most. */
const PLUCK_LEAD_SECONDS = 0.5;
const GUTTER = 46;

/**
 * Pitch over time around a fixed centre line. Newest at the right, above centre is too high.
 * Graph time only passes while a note sounds, so silence does not scroll the trace away.
 */
export class PitchGraph {
  private points: GraphPoint[] = [];
  private labelStep = 20;
  private live = false;
  /** Audio times, which restart from zero with the mic. */
  private liveAt = 0;
  private onsetAt = -Infinity;

  /** Graph time of the newest point. */
  get end(): number {
    return this.points.at(-1)?.time ?? 0;
  }

  add(point: GraphPoint): void {
    this.live = point.live;
    if (point.onset) this.onsetAt = point.time;
    if (!point.live) return;
    const elapsed = point.time - this.liveAt;
    const time = this.end + (elapsed < 0 ? MAX_GAP_SECONDS : Math.min(elapsed, MAX_GAP_SECONDS));
    // A pluck after silence comes before the note is live, so mark it where the note begins.
    const sincePluck = point.time - this.onsetAt;
    const onset = sincePluck >= 0 && sincePluck < PLUCK_LEAD_SECONDS;
    this.onsetAt = -Infinity;
    this.liveAt = point.time;
    this.points.push({ ...point, time, onset });
    while (this.points[0]!.time < time - SPAN_SECONDS - 1) this.points.shift();
  }

  /** `now` is the graph time at the right edge and `range` the cents from the centre to the top. */
  draw(canvas: HTMLCanvasElement, now: number, range: number): void {
    const { g, w, h } = prepare(canvas);
    const right = w - GUTTER;
    const mid = h / 2;
    const xOf = (time: number) => right - ((now - time) / SPAN_SECONDS) * right;
    const yRaw = (cents: number) => mid - (cents / range) * (mid - 10);
    const yOf = (cents: number) => Math.max(3, Math.min(h - 3, yRaw(cents)));

    this.drawScale(g, right, h, range, yRaw);
    const visible = this.points.filter((p) => xOf(p.time) > -10);

    g.lineWidth = 1;
    g.strokeStyle = 'rgba(147, 161, 174, 0.45)';
    g.setLineDash([2, 5]);
    const plucks = visible.filter((p) => p.onset);
    for (const [i, p] of plucks.entries()) {
      // A finger noise just before a pluck is part of the same event.
      if (plucks[i + 1] && plucks[i + 1]!.time - p.time < 0.2) continue;
      g.beginPath();
      g.moveTo(xOf(p.time), 0);
      g.lineTo(xOf(p.time), h);
      g.stroke();
    }
    g.setLineDash([]);

    // Join neighbouring points of one note and one colour into a single shape, so no seams show.
    for (let i = 1; i < visible.length; ) {
      if (!joined(visible[i - 1]!, visible[i]!)) {
        i++;
        continue;
      }
      const tuning = tuningOf(visible[i]!.cents);
      const from = i - 1;
      while (i < visible.length && joined(visible[i - 1]!, visible[i]!) && tuningOf(visible[i]!.cents) === tuning) i++;
      const run = visible.slice(from, i);
      g.beginPath();
      g.moveTo(xOf(run[0]!.time), mid);
      for (const p of run) g.lineTo(xOf(p.time), yOf(p.cents));
      g.lineTo(xOf(run.at(-1)!.time), mid);
      g.fillStyle = COLORS[tuning];
      g.globalAlpha = 0.6;
      g.fill();
      g.globalAlpha = 1;
      g.beginPath();
      for (const p of run) g.lineTo(xOf(p.time), yOf(p.cents));
      g.strokeStyle = COLORS[tuning];
      g.lineWidth = 3.5;
      g.lineJoin = 'round';
      g.stroke();
    }

    // The target.
    g.strokeStyle = TEXT;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, mid);
    g.lineTo(right, mid);
    g.stroke();

    // Name each note where it begins.
    g.font = '600 14px system-ui, sans-serif';
    g.fillStyle = TEXT;
    let labelled = 0;
    for (const p of visible) {
      if (p.note === labelled) continue;
      labelled = p.note;
      const { name, octave } = noteName(p.note);
      g.fillText(`${name}${octave}`, Math.max(6, xOf(p.time) + 5), h - 10);
    }

    const last = this.points.at(-1);
    if (last) {
      g.globalAlpha = this.live ? 1 : 0.4;
      g.fillStyle = COLORS[tuningOf(last.cents)];
      g.strokeStyle = TEXT;
      g.lineWidth = 2.5;
      g.beginPath();
      g.arc(right, yOf(last.cents), 8, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.globalAlpha = 1;
    }
  }

  private drawScale(g: CanvasRenderingContext2D, right: number, h: number, range: number, yOf: (c: number) => number): void {
    g.fillStyle = 'rgba(63, 220, 139, 0.14)';
    g.fillRect(0, yOf(IN_TUNE_CENTS), right, yOf(-IN_TUNE_CENTS) - yOf(IN_TUNE_CENTS));

    this.labelStep = range > 35 ? 20 : range > 12 ? 10 : range > 5 ? 5 : 2;
    g.strokeStyle = '#26303a';
    g.fillStyle = DIM;
    g.lineWidth = 1;
    g.font = '13px system-ui, sans-serif';
    g.textBaseline = 'middle';
    g.beginPath();
    for (let c = this.labelStep; c < range; c += this.labelStep) {
      for (const cents of [c, -c]) {
        const y = yOf(cents);
        if (y < 8 || y > h - 8) continue;
        g.moveTo(0, y);
        g.lineTo(right, y);
        g.fillText(cents > 0 ? `+${cents}` : `−${c}`, right + 14, y);
      }
    }
    g.stroke();
    g.fillText('0', right + 14, h / 2);
    g.textBaseline = 'alphabetic';
  }
}

function joined(a: GraphPoint, b: GraphPoint): boolean {
  return a.note === b.note && b.time - a.time < 0.1;
}
