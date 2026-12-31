import { defaultPitchOptions, PitchDetector, type PitchReading } from './pitch-detector';

export interface StreamReading extends PitchReading {
  /** Seconds of audio since the stream began, at the end of the analysed window. */
  time: number;
  /** True on the reading where a pluck or other sudden start is heard. */
  onset: boolean;
}

export interface OnsetOptions {
  /** How far the level must jump within about 80 ms. */
  riseDb: number;
  /** Quieter jumps are treated as noise. */
  minDb: number;
  /** Shortest time between two onsets, unless the second is louder by overrideDb. */
  gapSeconds: number;
  /** Lets a real pluck through just after a finger noise. */
  overrideDb: number;
}

export const defaultOnsetOptions: OnsetOptions = { riseDb: 6, minDb: -65, gapSeconds: 0.15, overrideDb: 10 };

const LOOK_BACK = 5;

/** Turns audio chunks of any size into evenly spaced pitch readings. */
export class PitchStream {
  private detector: PitchDetector;
  private readonly history: Float32Array;
  private readonly hop: number;
  private end = 0;
  private received = 0;
  private due: number;
  private upTo = 0;
  private recentDb: number[] = [];
  private lastOnset = -Infinity;
  private lastOnsetDb = -Infinity;

  constructor(
    readonly sampleRate: number,
    private readonly keep = 16384,
    private windowSeconds = defaultPitchOptions.windowSeconds,
    readingsPerSecond = 60,
    private readonly onsetOptions: OnsetOptions = defaultOnsetOptions,
  ) {
    this.detector = new PitchDetector(sampleRate, { windowSeconds });
    if (keep < this.detector.windowSize) throw new Error('keep must cover the detector window');
    this.history = new Float32Array(keep * 4);
    this.hop = sampleRate / readingsPerSecond;
    this.due = this.detector.windowSize;
  }

  /** Changes how much audio each reading covers, without missing a reading. */
  setWindow(seconds: number): void {
    if (seconds === this.windowSeconds) return;
    this.windowSeconds = seconds;
    this.detector = new PitchDetector(this.sampleRate, { windowSeconds: seconds });
    this.due = Math.max(this.due, this.detector.windowSize);
  }

  get sampleCount(): number {
    return this.received;
  }

  /** Chunks must be shorter than the history that is kept. */
  push(chunk: Float32Array): void {
    if (this.end + chunk.length > this.history.length) {
      this.history.copyWithin(0, this.end - this.keep, this.end);
      this.end = this.keep;
    }
    this.history.set(chunk, this.end);
    this.end += chunk.length;
    this.received += chunk.length;
  }

  /** The next reading that is due, or null until more audio is pushed. */
  next(): StreamReading | null {
    if (this.due > this.received) return null;
    const at = Math.floor(this.due);
    this.upTo = this.end - (this.received - at);
    this.due += this.hop;
    const time = at / this.sampleRate;
    return { ...this.detector.detect(this.latest(this.detector.windowSize)!), time, onset: this.isOnset(time) };
  }

  /** The samples leading up to the last reading, or null if there are not enough yet. */
  latest(count: number): Float32Array | null {
    return this.upTo >= count ? this.history.subarray(this.upTo - count, this.upTo) : null;
  }

  private isOnset(time: number): boolean {
    const { riseDb, minDb, gapSeconds, overrideDb } = this.onsetOptions;
    let energy = 0;
    const n = Math.round(this.hop);
    for (let i = this.upTo - n; i < this.upTo; i++) energy += this.history[i]! ** 2;
    const db = 10 * Math.log10(energy / n + 1e-12);
    const jump = this.recentDb.length === LOOK_BACK && db - Math.min(...this.recentDb) > riseDb;
    this.recentDb.push(db);
    if (this.recentDb.length > LOOK_BACK) this.recentDb.shift();
    if (!jump || db < minDb) return false;
    if (time - this.lastOnset < gapSeconds && db < this.lastOnsetDb + overrideDb) return false;
    this.lastOnset = time;
    this.lastOnsetDb = db;
    return true;
  }
}
