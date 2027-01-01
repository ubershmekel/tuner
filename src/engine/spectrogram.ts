import { SPECTRUM_HIGH_HZ, SPECTRUM_LOW_HZ } from './peaks';
import { SpectrumAnalyser } from './spectrum';

export const COLUMNS_PER_SECOND = 30;
/** Columns of a spectrogram are divided evenly by pitch, so an octave is equally tall everywhere. */
export const SPECTROGRAM_ROWS = 440;
const OCTAVES = Math.log2(SPECTRUM_HIGH_HZ / SPECTRUM_LOW_HZ);

/**
 * Long windows tell close pitches apart, and short ones show when things happen. Low notes need the first and
 * high ones the second, so each window takes over from the one before around `fromHz`.
 */
const WINDOWS = [
  { size: 16384, fromHz: 0 },
  { size: 8192, fromHz: 250 },
  { size: 4096, fromHz: 1000 },
];
/** Each change of window is spread over this much, so that no seam shows. */
const BLEND_OCTAVES = 0.5;

/** Row 0 is the lowest. Fractions are between two rows. */
export const rowToHz = (row: number): number => SPECTRUM_LOW_HZ * 2 ** (((row + 0.5) / SPECTROGRAM_ROWS) * OCTAVES);
export const hzToRow = (hz: number): number => (Math.log2(hz / SPECTRUM_LOW_HZ) / OCTAVES) * SPECTROGRAM_ROWS - 0.5;

/** The highest level between two frequencies. */
function levelBetween(db: Float32Array, binHz: number, lowHz: number, highHz: number): number {
  const from = lowHz / binHz;
  const to = highHz / binHz;
  if (to - from < 1) return levelAt(db, (from + to) / 2);
  let level = -Infinity;
  for (let i = Math.floor(from); i < to && i < db.length; i++) level = Math.max(level, db[i]!);
  return level;
}

/** The level at a fractional bin, along a smooth curve. Straight lines would move every low tone to the nearest bin. */
function levelAt(db: Float32Array, bin: number): number {
  const i = Math.max(1, Math.min(db.length - 3, Math.floor(bin)));
  const t = bin - i;
  const [a, b, c, d] = [db[i - 1]!, db[i]!, db[i + 1]!, db[i + 2]!];
  return b + (t / 2) * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

/** Turns the latest sound into one column of a spectrogram. */
export class SpectrogramAnalyser {
  /** Samples needed for each column. It shows the moment in the middle of them. */
  readonly size = WINDOWS[0]!.size;
  private readonly analysers: SpectrumAnalyser[];
  private readonly edges = Float64Array.from({ length: SPECTROGRAM_ROWS + 1 }, (_, row) => rowToHz(row - 0.5));
  /** For each row, which window it is read from. 1.25 is a quarter of the way from the second to the third. */
  private readonly source = Float64Array.from({ length: SPECTROGRAM_ROWS }, (_, row) =>
    WINDOWS.slice(1).reduce((sum, { fromHz }) => sum + Math.max(0, Math.min(1, Math.log2(rowToHz(row) / fromHz) / BLEND_OCTAVES + 0.5)), 0),
  );

  constructor(sampleRate: number) {
    this.analysers = WINDOWS.map(({ size }) => new SpectrumAnalyser(sampleRate, size));
  }

  /** Levels in dB, lowest pitch first. */
  analyse(samples: Float32Array): Float32Array<ArrayBuffer> {
    // All the windows share their middle, so a pluck is a straight line from top to bottom.
    const spectra = this.analysers.map((a) => a.analyse(samples.subarray((this.size - a.size) / 2)));
    const read = (window: number, row: number) =>
      levelBetween(spectra[window]!, this.analysers[window]!.binHz, this.edges[row]!, this.edges[row + 1]!);
    return Float32Array.from(this.source, (source, row) => {
      const window = Math.floor(source);
      const part = source - window;
      const level = read(window, row);
      return part === 0 ? level : level + (read(window + 1, row) - level) * part;
    });
  }
}
