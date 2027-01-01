import { followSettings, overtones, room, tracking, tune, tuneSettings, type PlainFftSettings, type TuneSettings } from './config';
import { FftTuner } from './fft-tuner';
import { NoteNamer } from './note-namer';
import { centsBetween } from './notes';
import { OvertoneMeter } from './overtones';
import type { NeedleMaker } from './needles/needle';
import { median } from './stats';
import { PitchStream, type StreamReading } from './stream';
import { StretchMemory } from './stretch';
import { PartialTracker } from './sustain';
import { isHarmonicJump, PitchTracker, type TrackedPitch, type TrackerSettings } from './tracker';
import { TuneTracker, type Ears } from './tune-tracker';

export type EngineModeSettings = TuneSettings | TrackerSettings | PlainFftSettings;

export interface EngineReading {
  /** What the detector heard, before any note lock. */
  raw: StreamReading;
  /** What to display, or null before the first note. */
  pitch: TrackedPitch | null;
  /** True while there is a note, or anything else clearly louder than the room. */
  sounding: boolean;
}

/** Samples in, steady note out. Tune has its own tracker. The other modes follow the pitch as it moves. */
export class PitchEngine {
  readonly stream: PitchStream;
  private readonly ears: Ears;
  private readonly tune: TuneTracker;
  private readonly tracker: PitchTracker;
  private readonly fft: FftTuner;
  private settings: EngineModeSettings;
  private a4: number;
  private shown: TrackedPitch | null = null;
  private onsetAt = -Infinity;
  private liveAt = -Infinity;
  private peakLevel = -Infinity;
  private lastTime = 0;
  private roomDb = room.startDb;
  private measuredAt = 0;
  /** The latest levels, and when a hand last stopped the string. Only for the original Tune. */
  private levels: number[] = [];
  private dampedAt = -Infinity;
  /** The latest believable pitch of the locked note. */
  private hz = 0;
  /** What the namer called the latest windows, and when the detector last agreed with it. */
  private names: number[] = [];
  private agreedAt = -Infinity;
  /** The detector's latest readings, and how far too high they were. */
  private heard: number[] = [];
  private pulls: { note: number; cents: number[] } = { note: 0, cents: [] };

  /** `needle` replaces the one named in the settings, to try one that the app does not have. */
  constructor(sampleRate: number, settings: EngineModeSettings, a4 = 440, keep = 16384, needle?: NeedleMaker) {
    const partials = new PartialTracker(sampleRate);
    const meter = new OvertoneMeter(sampleRate);
    this.stream = new PitchStream(sampleRate, Math.max(keep, partials.longWindow, meter.mostSamples), windowOf(settings));
    this.ears = { stream: this.stream, namer: new NoteNamer(sampleRate), meter, partials, stretch: new StretchMemory() };
    this.settings = settings;
    this.a4 = a4;
    this.tune = new TuneTracker(this.ears, settings.kind === 'tune' ? settings : tuneSettings, a4, needle);
    this.tracker = new PitchTracker(settings.kind === 'follow' ? settings : followSettings, a4);
    this.fft = new FftTuner(this.ears.namer, a4);
  }

  /** Changes mode or settings without losing the current note. */
  configure(settings: EngineModeSettings, a4: number): void {
    this.stream.setWindow(windowOf(settings));
    if (settings.kind !== this.settings.kind && this.shown) {
      if (settings.kind === 'tune') this.tune.adopt(this.shown);
      else if (settings.kind === 'follow') this.adopt(this.shown);
    }
    if (settings.kind === 'tune') this.tune.configure(settings);
    else if (settings.kind === 'follow') this.tracker.settings = settings;
    if (a4 !== this.a4) this.ears.stretch.clear();
    this.a4 = this.tracker.a4 = this.fft.a4 = a4;
    this.tune.setA4(a4);
    this.settings = settings;
  }

  push(chunk: Float32Array): void {
    this.stream.push(chunk);
  }

  next(): EngineReading | null {
    const raw = this.stream.next();
    if (!raw) return null;
    const dt = raw.time - this.lastTime;
    this.lastTime = raw.time;
    if (raw.onset) {
      this.onsetAt = raw.time;
      this.peakLevel = -Infinity;
      this.dampedAt = -Infinity;
      this.levels = [];
    }
    this.peakLevel = Math.max(this.peakLevel, raw.level);
    const rise = raw.time - this.liveAt > room.noiseAfterSeconds ? room.riseDbPerSecond * dt : 0;
    this.roomDb = Math.max(room.minDb, Math.min(raw.level, this.roomDb + rise));

    const pitch = this.hear(raw, this.settings);
    if (pitch?.live) {
      this.liveAt = raw.time;
    } else if (raw.time - Math.max(this.liveAt, this.onsetAt) > room.noiseAfterSeconds) {
      const quiet = this.stream.latest(this.ears.partials.longWindow);
      if (quiet) this.ears.partials.learnNoise(quiet, dt);
    }
    this.shown = pitch;
    return { raw, pitch, sounding: pitch?.live === true || raw.level > this.roomDb + room.soundDb };
  }

  private hear(raw: StreamReading, settings: EngineModeSettings): TrackedPitch | null {
    if (settings.kind === 'tune') return this.tune.update(raw);
    if (settings.kind === 'follow') return this.track(raw, settings);
    const loud = raw.level > this.roomDb + room.soundDb;
    return this.fft.update(raw, loud ? this.stream.latest(this.ears.namer.windowSize) : null);
  }

  private adopt(shown: TrackedPitch): void {
    this.tracker.adopt(shown);
    this.hz = shown.hz;
    this.measuredAt = shown.time;
    this.names = [];
  }

  private track(raw: StreamReading, settings: TrackerSettings): TrackedPitch | null {
    const used = settings.original ? this.improve(this.hush(raw, settings.original), settings) : this.improve(this.rename(raw), settings);
    const before = this.tracker.lockedNote;
    const pitch = this.tracker.update(used);
    if (pitch?.live) {
      if (pitch.note !== before) this.hz = pitch.hz;
      else if (used.frequency !== null && Math.abs(centsBetween(used.frequency, pitch.hz)) < tracking.nearCents + settings.glideCents) this.hz = used.frequency;
      if (used.frequency !== null && used.confidence >= settings.minConfidence) this.measuredAt = raw.time;
    }
    return pitch;
  }

  /** Ignores a string while a hand stops it, because then even a clear pitch sags. */
  private hush(raw: StreamReading, { dampedDb, dampedReadings, dampedSeconds, attackSeconds }: NonNullable<TrackerSettings['original']>): StreamReading & { damped?: boolean } {
    this.levels.push(raw.level);
    if (this.levels.length > dampedReadings) this.levels.shift();
    if (raw.level < this.levels[0]! - dampedDb) this.dampedAt = raw.time;
    const clean = raw.frequency !== null && raw.confidence >= tracking.clean;
    const collapsing = raw.time === this.dampedAt && raw.time - this.onsetAt > attackSeconds;
    return collapsing || (!clean && raw.time - this.dampedAt < dampedSeconds) ? { ...raw, confidence: 0, damped: true } : raw;
  }

  /**
   * Corrects the detector with the note's overtones: the wrong octave, notes too low or high for it, and the
   * pull of overtones that run sharp.
   */
  private rename(raw: StreamReading): StreamReading {
    const { stream, namer, meter, partials, stretch } = this.ears;
    const window = stream.latest(namer.windowSize);
    if (!window) return raw;
    namer.analyse(window);
    this.names.push(namer.name(this.a4)?.note ?? 0);
    if (this.names.length > tracking.namesKept) this.names.shift();
    const { frequency } = raw;
    this.heard.push(frequency ?? 0);
    if (this.heard.length > tracking.steadyReadings) this.heard.shift();

    const latest = this.names.at(-1)!;
    const locked = this.tracker.lockedNote;
    const agreed = latest > 0 && this.names.filter((n) => n === latest).length >= tracking.namesAgreeing;
    // Names scatter as a note fades. Until they agree on another, it is still the note that is shown.
    const note = agreed ? latest : raw.time - this.liveAt < 0.05 ? locked : null;
    if (note === null) return raw;

    const keyHz = this.keyHz(note);
    const off = frequency === null ? Infinity : centsBetween(frequency, keyHz) / 100;
    const deaf = this.isDeafTo(note);
    const same = Math.abs(off) < 1;
    if (same) this.agreedAt = raw.time;
    if (!deaf && !same && !(agreed && isHarmonicJump(off))) return raw;
    if (!deaf && !same && raw.time - this.agreedAt < tracking.overruleSeconds) return raw;

    const near = same && !deaf ? frequency! : keyHz;
    const samples = stream.latest(meter.samplesFor(near));
    const heard = samples && meter.measure(samples, near, namer);
    if (!heard || heard.length === 0) return raw;
    if (raw.time - this.onsetAt < tune.skipSeconds + tune.learnSeconds) stretch.learn(note, heard);
    if (same && !deaf) return { ...raw, frequency: frequency! * 2 ** (-this.pullOn(note, stretch.combine(note, heard)) / 1200) };

    const quiet = stream.latest(partials.shortWindow);
    const clear = quiet && partials.estimate(quiet, keyHz);
    if (!clear || clear.snrDb < (note === locked ? tracking.keepDb : tracking.startDb)) return note === locked ? { ...raw, confidence: 0 } : raw;
    const age = (keyHz < overtones.lowHz ? overtones.lowWindowSeconds : overtones.windowSeconds) / 2;
    return { ...raw, frequency: keyHz * 2 ** (stretch.combine(note, heard) / 1200), confidence: 1, age };
  }

  private keyHz(note: number): number {
    return this.a4 * 2 ** ((note - 69) / 12);
  }

  private isDeafTo(note: number): boolean {
    const hz = this.keyHz(note);
    return hz < tracking.detectorLowHz || hz > tracking.detectorHighHz;
  }

  /** How many cents too high the detector reads this note. `cents` is how far below its reading the overtones put the pitch now. */
  private pullOn(note: number, cents: number): number {
    if (note !== this.pulls.note) this.pulls = { note, cents: [] };
    const steady = this.heard.length === tracking.steadyReadings && Math.min(...this.heard) > 0;
    // Measured while sliding, it would only show that one of the two windows is longer.
    if (steady && centsBetween(Math.max(...this.heard), Math.min(...this.heard)) < tracking.steadyCents) {
      this.pulls.cents.push(-cents);
      if (this.pulls.cents.length > tracking.pullsKept) this.pulls.cents.shift();
    }
    return this.pulls.cents.length > 0 ? median(this.pulls.cents) : 0;
  }

  /** Replaces or rejects a reading where the partials know better than the detector. */
  private improve(raw: StreamReading & { damped?: boolean }, { minConfidence, glideCents, fadedDb }: TrackerSettings): StreamReading {
    if (raw.damped) return raw;
    const { frequency, confidence } = raw;
    const heard = frequency !== null && confidence >= minConfidence;
    const jump = heard && this.hz > 0 ? 12 * Math.log2(frequency / this.hz) : 0;
    const sameNote = heard && this.hz > 0 && Math.abs(jump) < 0.6;
    const faded = raw.level < this.peakLevel - fadedDb;
    const agile = glideCents > 0 && !faded;
    const clean = heard && (agile || confidence >= tracking.clean);
    if (sameNote && clean) return raw;

    const leftover = isHarmonicJump(jump) && faded;
    if (this.hz > 0 && !agile && (!heard || sameNote || confidence < tracking.clean || leftover)) {
      const held = this.follow(raw);
      if (held) return held;
    }
    if (!heard || sameNote || (agile && raw.level > this.roomDb + tracking.louderDb)) return raw;

    // A different note. Rumble can look periodic, so make sure it stands out from the room.
    const { partials } = this.ears;
    const samples = this.stream.latest(partials.shortWindow);
    const found = samples && partials.estimate(samples, frequency);
    return found && found.snrDb >= tracking.startDb ? raw : { ...raw, confidence: 0 };
  }

  private follow(raw: StreamReading): StreamReading | null {
    const since = raw.time - this.onsetAt;
    const { partials, stream, stretch } = this.ears;
    const b = this.tracker.settings.original ? 0 : stretch.of(this.tracker.lockedNote ?? 0);
    const rate = stream.sampleRate;
    // Neither window may reach back past the pluck, where another string may still be ringing.
    const short = since > partials.shortWindow / rate + 0.03 ? stream.latest(partials.shortWindow) : null;
    let best = short && partials.estimate(short, this.hz, b);
    if ((!best || best.snrDb < tracking.shortEnoughDb) && since > partials.longWindow / rate + 0.03) {
      const long = stream.latest(partials.longWindow);
      best = (long && partials.estimate(long, this.hz, b)) ?? best;
    }
    const live = raw.time - this.liveAt < 0.05;
    if (!best || best.snrDb < (live ? tracking.keepDb : tracking.reviveDb)) return null;
    const step = tracking.stepCents + tracking.stepCentsPerSecond * (raw.time - this.measuredAt);
    if (Math.abs(centsBetween(best.hz, this.hz)) > step) return null;
    // Only the detector may change the note. What is left of a fading one may not.
    if (Math.abs(this.tracker.centsFromNote(best.hz)) > this.tracker.settings.leaveCents) return null;
    return { ...raw, frequency: best.hz, confidence: 1 };
  }
}

const windowOf = (settings: EngineModeSettings): number => (settings.kind === 'follow' ? settings.windowSeconds : tune.detectorSeconds);
