import { quantile } from '../engine';
import type { WorkerMessage } from '../audio/messages';

const KEEP = 600;

/** Collects timings. Independent of the page, so the settings screen can reuse it. */
export class PerformanceStats {
  private detect: number[] = [];
  private analyse: number[] = [];
  private columns: number[] = [];
  private arrivals: number[] = [];
  private first: { samples: number; at: number } | null = null;
  private last = { samples: 0, at: 0 };

  add(m: WorkerMessage): void {
    if (m.type === 'spectrum') {
      push(this.analyse, m.analyseMs);
      return;
    }
    if (m.type === 'column') {
      push(this.columns, m.analyseMs);
      return;
    }
    push(this.detect, m.detectMs);
    push(this.arrivals, m.arrivedMs);
    // Skip the first second, when buffered audio arrives in a burst.
    if (!this.first && m.sampleCount > 48000) this.first = { samples: m.sampleCount, at: m.arrivedMs };
    this.last = { samples: m.sampleCount, at: m.arrivedMs };
  }

  /** Samples received per second of real time. A check on the rate the browser claims. */
  measuredRate(): number | null {
    if (!this.first) return null;
    const ms = this.last.at - this.first.at;
    return ms < 5000 ? null : ((this.last.samples - this.first.samples) / ms) * 1000;
  }

  rows(): [string, string][] {
    const a = this.arrivals;
    const span = a.length > 60 ? a[a.length - 1]! - a[0]! : 0;
    return [
      ['Pitch detection', timing(this.detect)],
      ['Spectrum', timing(this.analyse)],
      ...(this.columns.length > 0 ? [['Spectrogram', timing(this.columns)] as [string, string]] : []),
      ['Readings per second', span > 0 ? (((a.length - 1) / span) * 1000).toFixed(1) : '…'],
    ];
  }
}

function push(list: number[], value: number): void {
  list.push(value);
  if (list.length > KEEP) list.shift();
}

function timing(ms: number[]): string {
  if (ms.length === 0) return '…';
  const mean = ms.reduce((a, b) => a + b, 0) / ms.length;
  return `${mean.toFixed(2)} ms average, ${quantile(ms, 0.95).toFixed(1)} p95, ${Math.max(...ms).toFixed(1)} max`;
}
