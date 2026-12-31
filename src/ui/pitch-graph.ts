import { HeldNotes, noteName } from '../engine';
import { prepare } from './canvas';
import type { NoteView } from './note-view';

export interface GraphPoint {
  time: number;
  note: number;
  cents: number;
  live: boolean;
  onset: boolean;
  /** The unsmoothed reading, for averages. */
  heard?: { time: number; pitch: number } | null;
}

export type Tuning = 'low' | 'high' | 'good';
export const IN_TUNE_CENTS = 2;
export const tuningOf = (cents: number): Tuning =>
  Math.abs(cents) <= IN_TUNE_CENTS ? 'good' : cents < 0 ? 'low' : 'high';

export const COLORS: Record<Tuning, string> = { low: '#4aa3ff', high: '#ff6257', good: '#3fdc8b' };
const TEXT = '#edf2f6';
const DIM = '#93a1ae';
const GRID = '#26303a';
/** Matches --average in style.css. */
const AVERAGE = '#f2b84b';
/** Neighbouring points further apart than this, in semitones, are a leap and not a slide. */
const LEAP = 1.5;
const SPAN_SECONDS = 12;
/** Silence longer than this is cut down to it. */
const MAX_GAP_SECONDS = 0.25;
/** A pluck is heard this long before its pitch, at most. */
const PLUCK_LEAD_SECONDS = 0.5;
const GUTTER = 46;
/** Keeps a held note's label clear of the trace, but not of parts further away than LABEL_REACH. */
const LABEL_GAP = 9;
const LABEL_REACH = 45;
/** Sounds shorter than this do not move the view. */
const BLIP_SECONDS = 0.15;
const BACKGROUND = '#0d1217';

const pitchOf = (p: GraphPoint): number => p.note + p.cents / 100;

/** Whole cents with a sign, such as +12. */
export function signed(cents: number): string {
  const whole = Math.round(cents);
  return whole === 0 ? '0' : `${whole < 0 ? '−' : '+'}${Math.abs(whole)}`;
}

/**
 * Pitch over time, newest at the right. Tune draws it around a fixed centre line, so above centre is
 * too high. Follow draws it across a scale of notes. Both share the same history.
 * Graph time only passes while a note sounds, so silence does not scroll the trace away.
 */
export class PitchGraph {
  /** Held notes, in graph time. */
  readonly held = new HeldNotes();
  private points: GraphPoint[] = [];
  private labelStep = 20;
  private live = false;
  /** Tune leaves out anything before this graph time. */
  private tuneFrom = -Infinity;
  /** Audio times, which restart from zero with the mic. */
  private liveAt = 0;
  private onsetAt = -Infinity;

  /** Graph time of the newest point. */
  get end(): number {
    return this.points.at(-1)?.time ?? 0;
  }

  /** Starts Tune with an empty graph. Notes that slid around in Follow mean nothing around a centre line. */
  startTune(): void {
    this.tuneFrom = this.end;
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
    if (point.heard) this.held.add(time + point.heard.time - point.time, point.heard.pitch);
    const oldest = time - SPAN_SECONDS - 1;
    while (this.points[0]!.time < oldest) this.points.shift();
    this.held.forgetBefore(oldest);
  }

  /**
   * Lowest, highest and newest pitch on the graph as MIDI numbers, or null if it is empty.
   * Leaves out blips, so a knock or a rumble does not move the view.
   */
  extent(): { low: number; high: number; latest: number } | null {
    const visible = this.points.filter((p) => p.time >= this.end - SPAN_SECONDS);
    let low = Infinity;
    let high = -Infinity;
    let latest: number | null = null;
    for (let from = 0; from < visible.length; ) {
      let to = from + 1;
      while (to < visible.length && connected(visible[to - 1]!, visible[to]!)) to++;
      const run = visible.slice(from, to);
      from = to;
      if (run.at(-1)!.time - run[0]!.time < BLIP_SECONDS) continue;
      const pitches = run.map(pitchOf);
      low = Math.min(low, ...pitches);
      high = Math.max(high, ...pitches);
      latest = pitches.at(-1)!;
    }
    return latest === null ? null : { low, high, latest };
  }

  /** Follow: the pitch across notes, with a bar at the average of each held note. */
  drawNotes(canvas: HTMLCanvasElement, now: number, view: NoteView): void {
    const { g, w, h } = prepare(canvas);
    const right = w - GUTTER;
    const xOf = (time: number) => right - ((now - time) / SPAN_SECONDS) * right;
    const yOf = (pitch: number) => h / 2 - ((pitch - view.centre) / view.half) * (h / 2);

    g.font = '13px system-ui, sans-serif';
    g.textBaseline = 'middle';
    for (let note = Math.ceil(view.centre - view.half); note <= view.centre + view.half; note++) {
      const y = yOf(note);
      const { name, octave } = noteName(note);
      const natural = name.length === 1;
      g.strokeStyle = natural ? '#3a4753' : GRID;
      g.lineWidth = name === 'C' ? 2 : 1;
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(right, y);
      g.stroke();
      if (y < 8 || y > h - 8) continue;
      g.fillStyle = natural ? TEXT : DIM;
      g.fillText(`${name}${octave}`, right + 12, y);
    }

    const visible = this.points.filter((p) => xOf(p.time) > -10);
    g.beginPath();
    for (const [i, p] of visible.entries()) {
      const before = visible[i - 1];
      if (before && connected(before, p)) g.lineTo(xOf(p.time), yOf(pitchOf(p)));
      else g.moveTo(xOf(p.time), yOf(pitchOf(p)));
    }
    g.strokeStyle = TEXT;
    g.lineWidth = 2.5;
    g.lineJoin = 'round';
    g.stroke();

    g.font = '600 13px system-ui, sans-serif';
    g.textBaseline = 'alphabetic';
    let clearOf = -Infinity;
    for (const held of this.held.notes) {
      const from = Math.max(0, xOf(held.from));
      const to = xOf(held.to);
      const y = yOf(held.pitch);
      if (to < 0 || y < 0 || y > h) continue;
      g.strokeStyle = AVERAGE;
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(from, y);
      g.lineTo(to, y);
      g.stroke();
      // Short notes close together have no room for every label.
      const { name, octave } = noteName(held.note);
      const label = `${name}${octave} ${signed((held.pitch - held.note) * 100)}`;
      const x = Math.min(from, right - g.measureText(label).width - 12);
      if (x < clearOf) continue;
      clearOf = x + g.measureText(label).width + 8;
      // Just above the trace where the label goes, or just below it near the top of the graph.
      const under = visible.filter((p) => xOf(p.time) > x - 4 && xOf(p.time) < clearOf).map((p) => yOf(pitchOf(p)));
      const near = under.filter((v) => Math.abs(v - y) < LABEL_REACH);
      const above = Math.min(y, ...near) - LABEL_GAP;
      const labelY = above > 14 ? above : Math.max(y, ...near) + LABEL_GAP + 10;
      g.strokeStyle = BACKGROUND;
      g.strokeText(label, x, labelY);
      g.fillStyle = AVERAGE;
      g.fillText(label, x, labelY);
    }

    const last = this.points.at(-1);
    if (last) dot(g, right, yOf(pitchOf(last)), TEXT, this.live);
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
    const visible = this.points.filter((p) => p.time > this.tuneFrom && xOf(p.time) > -10);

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

    const last = visible.at(-1);
    if (last) dot(g, right, yOf(last.cents), COLORS[tuningOf(last.cents)], this.live);
  }

  private drawScale(g: CanvasRenderingContext2D, right: number, h: number, range: number, yOf: (c: number) => number): void {
    g.fillStyle = 'rgba(63, 220, 139, 0.14)';
    g.fillRect(0, yOf(IN_TUNE_CENTS), right, yOf(-IN_TUNE_CENTS) - yOf(IN_TUNE_CENTS));

    this.labelStep = range > 35 ? 20 : range > 12 ? 10 : range > 5 ? 5 : 2;
    g.strokeStyle = GRID;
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

/** The newest pitch, dimmed when it is only being held. */
function dot(g: CanvasRenderingContext2D, x: number, y: number, color: string, live: boolean): void {
  g.globalAlpha = live ? 1 : 0.4;
  g.fillStyle = color;
  g.strokeStyle = TEXT;
  g.lineWidth = 2.5;
  g.beginPath();
  g.arc(x, y, 8, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.globalAlpha = 1;
}

/** True where the Follow trace is one unbroken line. */
function connected(a: GraphPoint, b: GraphPoint): boolean {
  return b.time - a.time < 0.1 && Math.abs(pitchOf(b) - pitchOf(a)) < LEAP;
}

function joined(a: GraphPoint, b: GraphPoint): boolean {
  return a.note === b.note && b.time - a.time < 0.1;
}
