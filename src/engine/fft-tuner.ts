import { plainFft as plain } from './config';
import type { NoteNamer, SpectralPeak } from './note-namer';
import type { StreamReading } from './stream';
import type { TrackedPitch } from './tracker';

/**
 * Shows whatever one FFT says, 60 times a second. Nothing is smoothed, doubted or held back, so it can be compared with the
 * algorithms that do. It picks the pitch whose multiples hold the most sound, which is called subharmonic summation.
 */
export class FftTuner {
  private note: number | null = null;
  private pitch = 0;
  private heardAt = -Infinity;

  constructor(private readonly spectrum: NoteNamer, public a4: number) {}

  /** `samples` are the newest spectrum.windowSize, or null if nothing louder than the room is sounding. */
  update(raw: StreamReading, samples: Float32Array | null): TrackedPitch | null {
    const { time, onset } = raw;
    const hz = samples && this.listen(samples);
    if (hz) {
      this.pitch = 69 + 12 * Math.log2(hz / this.a4);
      // The one rule: a pitch halfway between two notes does not flicker between their names.
      if (this.note === null || Math.abs(this.pitch - this.note) * 100 > plain.leaveCents) this.note = Math.round(this.pitch);
      this.heardAt = time;
    }
    if (this.note === null) return null;
    return {
      time,
      note: this.note,
      hz: this.a4 * 2 ** ((this.pitch - 69) / 12),
      cents: (this.pitch - this.note) * 100,
      live: time - this.heardAt <= plain.holdSeconds,
      settled: true,
      onset,
      heard: hz ? { time: time - this.spectrum.windowSize / 2 / this.spectrum.sampleRate, pitch: this.pitch } : null,
    };
  }

  private listen(samples: Float32Array): number | null {
    this.spectrum.analyse(samples);
    return pitchOf(this.spectrum.peaks());
  }
}

/** The pitch whose multiples best match some peaks, strongest first. Null if they are not one sound. */
export function pitchOf(peaks: SpectralPeak[]): number | null {
  const loudness = (p: SpectralPeak) => 10 ** (p.db / 40);
  let best: { hz: number; score: number; found: { peak: SpectralPeak; n: number }[] } | null = null;
  for (let divide = 1; divide <= plain.overtones && peaks[0]; divide++) {
    const hz = peaks[0].hz / divide;
    if (hz < plain.minHz) break;
    const found = peaks.flatMap((peak) => {
      const n = Math.round(peak.hz / hz);
      return n >= 1 && n <= plain.overtones && Math.abs(1200 * Math.log2(peak.hz / (n * hz))) < plain.matchCents ? [{ peak, n }] : [];
    });
    const score = found.reduce((sum, { peak, n }) => sum + loudness(peak) * plain.fade ** (n - 1), 0);
    if (!best || score > best.score) best = { hz, score, found };
  }
  if (!best) return null;
  const power = (p: SpectralPeak) => 10 ** (p.db / 10);
  const share = best.found.reduce((sum, { peak }) => sum + power(peak), 0) / peaks.reduce((sum, p) => sum + power(p), 0);
  if (share < plain.share) return null;
  // A peak is measured to so many Hz, which is fewer cents the higher it is.
  let total = 0;
  let weight = 0;
  for (const { peak, n } of best.found) {
    total += loudness(peak) * n * 1200 * Math.log2(peak.hz / n / best.hz);
    weight += loudness(peak) * n;
  }
  return best.hz * 2 ** (total / weight / 1200);
}
