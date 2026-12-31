import { centsBetween } from './notes';
import { PitchStream, type StreamReading } from './stream';
import { PartialTracker } from './sustain';
import { isHarmonicJump, PitchTracker, type TrackedPitch, type TrackerSettings } from './tracker';

export interface EngineReading {
  /** What the detector heard, before any note lock. */
  raw: StreamReading;
  /** What to display, or null before the first note. */
  pitch: TrackedPitch | null;
}

/** Above this the detector is trusted alone. Below it, the partials give a steadier pitch. */
const CLEAN = 0.97;
/** How clearly a partial must stand out to keep showing a note, to bring back a dimmed one, or to start one. */
const KEEP_DB = 9;
const REVIVE_DB = 14;
const START_DB = 14;
/** Below this the short window is too noisy, so the slower, more sensitive one is used. */
const SHORT_ENOUGH_DB = 18;
/** How far the partials may move the pitch in one reading, plus an allowance per second of gap. */
const STEP_CENTS = 5;
const STEP_CENTS_PER_SECOND = 100;
/** How many readings the level is watched over for dampedDb. */
const DAMPED_READINGS = 8;
/** Long enough for the damping to pass out of every window. */
const DAMPED_SECONDS = 0.4;
const ATTACK_SECONDS = 0.5;
/** Let a lost note die away before treating what is left as noise. */
const NOISE_AFTER_SECONDS = 0.5;
/** The raw pitch may be this far from the smoothed one and still be the same note. */
const NEAR_CENTS = 60;

/** A moving pitch blurs its own partials, so when following slides a note may start by being this much louder than the room. */
const LOUDER_DB = 20;
/** The room's level is the quietest heard, creeping up while no note sounds in case the room gets noisier. */
const ROOM_START_DB = -50;
const ROOM_MIN_DB = -75;
const ROOM_RISE_DB_PER_SECOND = 3;

/** Samples in, steady note out. Combines the detector, the sustain stage and the note lock. */
export class PitchEngine {
  readonly stream: PitchStream;
  readonly tracker: PitchTracker;
  private readonly partials: PartialTracker;
  private onsetAt = -Infinity;
  private liveAt = -Infinity;
  private peakLevel = -Infinity;
  private lastTime = 0;
  private levels: number[] = [];
  private dampedAt = -Infinity;
  private roomDb = ROOM_START_DB;
  private measuredAt = 0;
  /** The latest believable pitch of the locked note. */
  private hz = 0;

  constructor(sampleRate: number, settings: TrackerSettings, a4 = 440, keep = 16384) {
    this.partials = new PartialTracker(sampleRate);
    this.stream = new PitchStream(sampleRate, Math.max(keep, this.partials.longWindow), settings.windowSeconds);
    this.tracker = new PitchTracker(settings, a4);
  }

  /** Changes mode or settings without losing the current note. */
  configure(settings: TrackerSettings, a4: number): void {
    this.stream.setWindow(settings.windowSeconds);
    this.tracker.settings = settings;
    this.tracker.a4 = a4;
  }

  push(chunk: Float32Array): void {
    this.stream.push(chunk);
  }

  next(): EngineReading | null {
    const raw = this.stream.next();
    if (!raw) return null;
    const { settings } = this.tracker;
    const dt = raw.time - this.lastTime;
    this.lastTime = raw.time;
    if (raw.onset) {
      this.onsetAt = raw.time;
      this.peakLevel = -Infinity;
      this.dampedAt = -Infinity;
      this.levels = [];
    }
    this.levels.push(raw.level);
    if (this.levels.length > DAMPED_READINGS) this.levels.shift();
    if (raw.level < this.levels[0]! - settings.dampedDb) this.dampedAt = raw.time;
    this.peakLevel = Math.max(this.peakLevel, raw.level);

    const rise = raw.time - this.liveAt > NOISE_AFTER_SECONDS ? ROOM_RISE_DB_PER_SECOND * dt : 0;
    this.roomDb = Math.max(ROOM_MIN_DB, Math.min(raw.level, this.roomDb + rise));

    const used = this.improve(raw);
    const before = this.tracker.lockedNote;
    const pitch = this.tracker.update(used);
    if (pitch?.live) {
      this.liveAt = raw.time;
      if (pitch.note !== before) this.hz = pitch.hz;
      else if (used.frequency !== null && Math.abs(centsBetween(used.frequency, pitch.hz)) < NEAR_CENTS + settings.glideCents) this.hz = used.frequency;
      if (used.frequency !== null && used.confidence >= settings.minConfidence) this.measuredAt = raw.time;
    } else if (raw.time - Math.max(this.liveAt, this.onsetAt) > NOISE_AFTER_SECONDS) {
      const quiet = this.stream.latest(this.partials.longWindow);
      if (quiet) this.partials.learnNoise(quiet, dt);
    }
    return { raw, pitch };
  }

  /** Replaces or rejects a reading where the partials know better than the detector. */
  private improve(raw: StreamReading): StreamReading {
    const { minConfidence, glideCents, fadedDb } = this.tracker.settings;
    const { frequency, confidence } = raw;
    const heard = frequency !== null && confidence >= minConfidence;
    const jump = heard && this.hz > 0 ? 12 * Math.log2(frequency / this.hz) : 0;
    const sameNote = heard && this.hz > 0 && Math.abs(jump) < 0.6;
    const faded = raw.level < this.peakLevel - fadedDb;
    const agile = glideCents > 0 && !faded;
    const clean = heard && (agile || confidence >= CLEAN);
    // While the level is collapsing even a clean pitch is sagging. The start of a pluck also falls fast, so skip that.
    const collapsing = raw.time === this.dampedAt && raw.time - this.onsetAt > ATTACK_SECONDS;
    if (collapsing || (!clean && raw.time - this.dampedAt < DAMPED_SECONDS)) return { ...raw, confidence: 0 };
    if (sameNote && clean) return raw;

    const leftover = isHarmonicJump(jump) && faded;
    if (this.hz > 0 && !agile && (!heard || sameNote || confidence < CLEAN || leftover)) {
      const held = this.follow(raw);
      if (held) return held;
    }
    if (!heard || sameNote || (agile && raw.level > this.roomDb + LOUDER_DB)) return raw;

    // A different note. Rumble can look periodic, so make sure it stands out from the room.
    const samples = this.stream.latest(this.partials.shortWindow);
    const found = samples && this.partials.estimate(samples, frequency);
    return found && found.snrDb >= START_DB ? raw : { ...raw, confidence: 0 };
  }

  private follow(raw: StreamReading): StreamReading | null {
    const since = raw.time - this.onsetAt;
    const { partials, stream } = this;
    const rate = stream.sampleRate;
    // Neither window may reach back past the pluck, where another string may still be ringing.
    const short = since > partials.shortWindow / rate + 0.03 ? stream.latest(partials.shortWindow) : null;
    let best = short && partials.estimate(short, this.hz);
    if ((!best || best.snrDb < SHORT_ENOUGH_DB) && since > partials.longWindow / rate + 0.03) {
      const long = stream.latest(partials.longWindow);
      best = (long && partials.estimate(long, this.hz)) ?? best;
    }
    const live = raw.time - this.liveAt < 0.05;
    if (!best || best.snrDb < (live ? KEEP_DB : REVIVE_DB)) return null;
    const step = STEP_CENTS + STEP_CENTS_PER_SECOND * (raw.time - this.measuredAt);
    if (Math.abs(centsBetween(best.hz, this.hz)) > step) return null;
    // Only the detector may change the note. What is left of a fading one may not.
    if (Math.abs(this.tracker.centsFromNote(best.hz)) > this.tracker.settings.leaveCents) return null;
    return { ...raw, frequency: best.hz, confidence: 1 };
  }
}
