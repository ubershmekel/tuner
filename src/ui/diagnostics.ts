import { requestedProcessing, type Mic } from '../audio/mic';
import type { WorkerMessage } from '../audio/messages';
import { nearestNote } from '../engine';
import { drawLevels, prepare } from './canvas';
import { PerformanceStats } from './performance';
import { HalfSecondMedian, type Readout } from './readout';
import { SpectrumPlot } from './spectrum-plot';

type Rows = [string, string][];
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Performance and mic details on the settings screen. Shows raw readings, before any note lock. */
export class Diagnostics {
  private stats = new PerformanceStats();
  private smoother = new HalfSecondMedian();
  private levels: { db: number; at: number }[] = [];
  private spectrum: Extract<WorkerMessage, { type: 'spectrum' }> | null = null;
  private readout: Readout | null = null;
  private lastGood = -Infinity;

  /** `algorithm` names the one that Tune uses, for the report. */
  constructor(
    private readonly mic: Mic,
    private readonly algorithm: () => string,
  ) {
    $('copy').addEventListener('click', () => void this.copyReport());
  }

  reset(): void {
    this.stats = new PerformanceStats();
    this.smoother.clear();
    this.levels = [];
    this.spectrum = null;
    this.readout = null;
  }

  add(m: WorkerMessage): void {
    this.stats.add(m);
    if (m.type === 'spectrum') {
      this.spectrum = m;
      return;
    }
    if (m.type === 'column') return;
    const now = performance.now();
    this.levels.push({ db: Math.max(m.level, -200), at: now });
    while (this.levels[0] && now - this.levels[0].at > 10000) this.levels.shift();
    if (m.frequency !== null && m.confidence >= 0.85) {
      this.readout = this.smoother.add(m.frequency, now);
      this.lastGood = now;
    }
  }

  /** Call every frame while the panel is visible. */
  draw(now: number): void {
    const pitch = this.readout && now - this.lastGood < 200 ? this.readout.hz : null;
    this.drawSpectrum(pitch);
    drawLevels($<HTMLCanvasElement>('levels'), this.levels, now);
  }

  private drawSpectrum(pitch: number | null): void {
    const { g, w, h } = prepare($<HTMLCanvasElement>('spectrum'));
    const plot = new SpectrumPlot(g, w, h);
    plot.drawGrid();
    if (!this.spectrum) return;
    if (pitch !== null) {
      g.strokeStyle = '#f2b84b';
      g.setLineDash([4, 4]);
      g.beginPath();
      g.moveTo(plot.x(pitch), plot.top);
      g.lineTo(plot.x(pitch), plot.base);
      g.stroke();
      g.setLineDash([]);
    }
    plot.drawCurve(this.spectrum.db, this.spectrum.binHz, '#6cc5f0', 1.5, 'rgba(108, 197, 240, 0.18)');
  }

  renderText(): void {
    fill('performance', this.performanceRows());
    fill('mic-details', [...this.readingRows(), ...this.rateRows(), ...this.settingsRows()]);
  }

  private readingRows(): Rows {
    const r = this.readout;
    if (!r) return [['Raw reading', 'none yet']];
    const n = nearestNote(r.hz);
    const cents = `${n.cents < 0 ? '−' : '+'}${Math.abs(n.cents).toFixed(1)}`;
    return [['Raw reading', `${r.hz.toFixed(2)} Hz, ${n.name}${n.octave} ${cents}, varies ±${r.spread.toFixed(2)} cents`]];
  }

  private performanceRows(): Rows {
    const latency = this.mic.info()?.baseLatency;
    return [
      ...this.stats.rows(),
      ['Browser audio latency', latency === undefined ? 'not reported' : `${(latency * 1000).toFixed(1)} ms`],
    ];
  }

  private rateRows(): Rows {
    const info = this.mic.info();
    if (!info) return [];
    const measured = this.stats.measuredRate();
    return [
      ['Audio engine', `${info.contextRate} Hz`],
      ['Microphone reports', info.settings.sampleRate ? `${info.settings.sampleRate} Hz` : 'not reported'],
      ['Measured against the clock', measured ? `${measured.toFixed(0)} Hz` : 'measuring…'],
    ];
  }

  private settingsRows(): Rows {
    const info = this.mic.info();
    if (!info) return [['Microphone', 'not listening']];
    const { sampleRate: _shownAbove, deviceId: _private, groupId: _alsoPrivate, ...rest } = info.settings;
    const rows: Rows = [['Device', info.label || 'unnamed']];
    for (const key of Object.keys(requestedProcessing) as (keyof typeof requestedProcessing)[]) {
      const got = rest[key];
      rows.push([key, got === undefined ? 'not reported (asked for off)' : got ? `ON: ${got} (asked for off)` : 'off, as asked']);
    }
    for (const [key, value] of Object.entries(rest)) {
      if (!(key in requestedProcessing)) rows.push([key, typeof value === 'object' ? JSON.stringify(value) : String(value)]);
    }
    return rows;
  }

  private async copyReport(): Promise<void> {
    const recent = this.levels.map((l) => l.db);
    const rows: Rows = [
      ['Browser', navigator.userAgent],
      ['Tune algorithm', this.algorithm()],
      ...this.readingRows(),
      ['Level, last 10 s', recent.length ? `${Math.min(...recent).toFixed(0)} to ${Math.max(...recent).toFixed(0)} dB` : 'none'],
      ...this.rateRows(),
      ...this.settingsRows(),
      ...this.performanceRows(),
    ];
    const report = $<HTMLTextAreaElement>('report');
    report.value = rows.map((row) => row.join(': ')).join('\n');
    report.hidden = false;
    const button = $('copy');
    try {
      await navigator.clipboard.writeText(report.value);
      button.textContent = 'Copied';
    } catch {
      report.select();
      button.textContent = 'Select the text below to copy it';
    }
    setTimeout(() => (button.textContent = 'Copy report'), 2500);
  }
}

function fill(id: string, rows: Rows): void {
  $(id).replaceChildren(
    ...rows.flatMap(([term, value]) => {
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = term;
      dd.textContent = value;
      return [dt, dd];
    }),
  );
}
