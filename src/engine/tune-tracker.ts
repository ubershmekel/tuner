import { overtones as overtoneConfig, tune, type TuneSettings } from './config';
import { needles } from './needles';
import type { Hearing, Needle, NeedleMaker } from './needles/needle';
import type { NoteNamer } from './note-namer';
import type { HeardOvertone, OvertoneMeter } from './overtones';
import { median } from './stats';
import type { PitchStream, StreamReading } from './stream';
import type { StretchMemory } from './stretch';
import type { PartialTracker } from './sustain';
import { isHarmonicJump, type TrackedPitch } from './tracker';

/** What the trackers share: ways of listening to the same audio. */
export interface Ears {
  stream: PitchStream;
  namer: NoteNamer;
  meter: OvertoneMeter;
  partials: PartialTracker;
  stretch: StretchMemory;
}

interface Vote {
  time: number;
  note: number;
  score: number;
  weight: number;
}

/**
 * Tune mode: shows how a string is tuned, and follows its peg, but not every wobble of the sound.
 * It names the note and reads each overtone by itself. A needle decides how the display moves.
 */
export class TuneTracker {
  private note: number | null = null;
  private readonly needles = new Map<number, Needle>();
  /** The latest pitch in cents from the note, before the needle. */
  private centre = 0;
  private votes: Vote[] = [];
  /** Weight of every vote since the last real attack, by note. */
  private readonly tally = new Map<number, number>();
  /** When the current note began, which is when its stretch is learned. */
  private startedAt = -Infinity;

  private attackAt = -Infinity;
  private attackDb = -Infinity;
  /**
   * What the last attack was. A soft one is a finger touching a string. A quiet one may be, depending on its note.
   * A real one is 'plucked' until it is reported.
   */
  private attacked: 'new' | 'quiet' | 'soft' | 'plucked' | 'reported' = 'reported';
  /** Loudness of the last real attack, slowly forgotten. */
  private lastDb = -Infinity;
  private levels: number[] = [];
  private dampedAt = -Infinity;
  private clearAt = -Infinity;
  private liveAtAttack = false;
  private lastTime = 0;

  constructor(
    private readonly ears: Ears,
    private settings: TuneSettings,
    private a4: number,
    private readonly customNeedle?: NeedleMaker,
  ) {}

  get lockedNote(): number | null {
    return this.note;
  }

  configure(settings: TuneSettings): void {
    // Another needle starts afresh, from the next reading of the same note.
    if (settings.needle !== this.settings.needle) this.needles.clear();
    this.settings = settings;
  }

  setA4(a4: number): void {
    if (a4 === this.a4) return;
    this.a4 = a4;
    this.needles.clear();
    this.ears.stretch.clear();
    this.votes = [];
    this.centre = 0;
  }

  /** Carries on with a note that another mode was showing. */
  adopt(shown: TrackedPitch): void {
    this.begin(shown.note, shown.time);
    this.centre = shown.cents;
    if (shown.live) this.clearAt = shown.time;
  }

  /** Returns null until the first note is found. */
  update(raw: StreamReading): TrackedPitch | null {
    const { time } = raw;
    this.lastDb -= tune.forgetDbPerSecond * (time - this.lastTime);
    this.lastTime = time;
    if (raw.onset) this.attack(raw);
    this.watchLevel(raw);

    const damped = time - this.dampedAt < tune.dampedForSeconds;
    if (!damped && time - this.attackAt >= tune.voteAfterSeconds) this.vote(raw);
    if (this.attacked === 'quiet') {
      const { note, share } = this.leader();
      const same = this.votes.length >= tune.votes && note === this.note && share >= tune.voteShare;
      if (same || time - this.attackAt > tune.quietSeconds) this.attacked = 'soft';
    }
    const onset = this.attacked === 'plucked' && this.note !== null && this.votes.length >= tune.votes;
    if (onset) this.attacked = 'reported';
    if (this.note === null) return null;

    this.aim(raw);
    const clear = damped ? -Infinity : this.clearness(time);
    const wasLive = time - this.clearAt <= tune.holdSeconds;
    if (clear >= (wasLive ? tune.keepDb : tune.reviveDb)) this.clearAt = time;
    const skip = this.attacked === 'soft' ? tune.softSkipSeconds : tune.skipSeconds;
    const heard = clear >= tune.measureDb && time - this.attackAt >= skip ? this.measure(raw) : null;

    const needle = this.needleFor(this.note);
    const cents = needle.value ?? this.centre;
    const settling = this.liveAtAttack && time - this.attackAt < tune.skipSeconds;
    return {
      time,
      note: this.note,
      hz: this.hzOf(this.note, cents),
      cents,
      live: settling || time - this.clearAt <= tune.holdSeconds,
      settled: needle.settled,
      onset,
      heard,
    };
  }

  private attack({ time }: StreamReading): void {
    this.liveAtAttack = this.note !== null && time - this.clearAt <= tune.holdSeconds;
    this.attackAt = time;
    this.attackDb = -Infinity;
    this.dampedAt = -Infinity;
    this.levels = [];
    this.votes = [];
    this.attacked = 'new';
    if (this.note !== null) this.needleFor(this.note).interrupt();
  }

  private watchLevel({ time, level, quickLevel }: StreamReading): void {
    const since = time - this.attackAt;
    if (since < tune.voteAfterSeconds) {
      this.attackDb = Math.max(this.attackDb, quickLevel);
    } else if (this.attacked === 'new') {
      const quieter = this.lastDb - this.attackDb;
      if (quieter > tune.softDb) this.attacked = 'soft';
      else if (quieter > tune.softRepluckDb) this.attacked = 'quiet';
      else this.acceptAttack();
    }
    this.levels.push(level);
    if (this.levels.length > Math.round(tune.dampedWithinSeconds * 60) + 1) this.levels.shift();
    if (since > tune.attackSeconds && level < Math.max(...this.levels) - tune.dampedDb) this.dampedAt = time;
  }

  private acceptAttack(): void {
    this.attacked = 'plucked';
    this.lastDb = this.attackDb;
    this.startedAt = this.attackAt;
    this.tally.clear();
  }

  private vote(raw: StreamReading): void {
    const { time, level } = raw;
    const { stream, namer } = this.ears;
    const samples = stream.latest(namer.windowSize);
    if (!samples) return;
    namer.analyse(samples);
    const best = namer.name(this.a4);
    if (!best) return;
    const weight = 10 ** (level / 20) * Math.max(0, best.score);
    this.votes.push({ time, note: best.note, score: best.score, weight });
    this.tally.set(best.note, (this.tally.get(best.note) ?? 0) + weight);
    const attacked = time - this.attackAt < tune.attackSeconds && this.attacked !== 'soft';
    const span = attacked ? tune.attackSeconds : tune.changeSeconds;
    this.votes = this.votes.filter((v) => time - v.time < span);

    const leader = this.leader();
    // Between two keys the votes are split, but the sound is clear: either will do.
    const beside = Math.max(this.shareOf(leader.note - 1), this.shareOf(leader.note + 1));
    leader.share += beside;
    if (leader.note === this.note || leader.share < (attacked ? tune.voteShare : tune.changeShare)) return;
    if (attacked ? leader.count < tune.votes : time - this.votes[0]!.time < (this.note === null ? tune.firstSeconds : tune.changeSeconds * 0.9)) return;
    if (this.note !== null) {
      if ((!attacked || this.attacked === 'quiet') && leader.score < tune.changeScore) return;
      const jump = leader.note - this.note;
      if (Math.abs(jump) === 1 && this.isBetween(leader.note, this.note)) return;
      // As a note fades, one overtone may outlast the rest. It is still that note if most of the sound was.
      const fading = !attacked && time - this.attackAt > 2 * tune.attackSeconds && level < this.lastDb - tune.fadedDb;
      if (fading && isHarmonicJump(jump) && (this.tally.get(leader.note) ?? 0) < (this.tally.get(this.note) ?? 0)) return;
    }
    // Rumble can look like a note, so make sure this one stands out from the room.
    const short = stream.latest(this.ears.partials.shortWindow);
    const heard = this.detectedFrom(leader.note, raw);
    const found = short && this.ears.partials.estimate(short, this.hzOf(leader.note, heard ?? 0));
    if (found && found.snrDb >= tune.startDb) this.begin(leader.note, time, heard);
  }

  private leader(): { note: number; count: number; share: number; score: number } {
    if (this.votes.length === 0) return { note: 0, count: 0, share: 0, score: 0 };
    const weights = new Map<number, number>();
    let total = 0;
    for (const v of this.votes) {
      weights.set(v.note, (weights.get(v.note) ?? 0) + v.weight);
      total += v.weight;
    }
    const [note, weight] = [...weights].reduce((a, b) => (b[1] > a[1] ? b : a));
    const scores = this.votes.filter((v) => v.note === note).map((v) => v.score);
    return { note, count: scores.length, share: total > 0 ? weight / total : 0, score: median(scores) };
  }

  private shareOf(note: number): number {
    let share = 0;
    let total = 0;
    for (const v of this.votes) {
      total += v.weight;
      if (v.note === note) share += v.weight;
    }
    return total > 0 ? share / total : 0;
  }

  /** True if what is sounding is about midway between a note and its neighbour, so the one shown should stay. */
  private isBetween(note: number, neighbour: number): boolean {
    const heard = this.listen(note, 0);
    if (!heard || heard.length === 0) return true;
    const cents = this.ears.stretch.combine(note, heard) * (neighbour - note);
    return cents > 100 - tune.leaveCents;
  }

  private begin(note: number, time: number, heard: number | null = null): void {
    if (this.attacked === 'quiet') this.acceptAttack();
    if (this.turnedTo(note, time, heard) && this.carry(note)) return;
    this.note = note;
    this.startedAt = time - this.attackAt < tune.attackSeconds ? this.attackAt : time - tune.skipSeconds;
    const needle = this.needleFor(note);
    needle.begin();
    this.centre = needle.centre ?? 0;
    this.clearAt = time;
  }

  /**
   * A sound is only heard near where the tuner listens. A new note may be far from in tune, and a quick peg can outrun the
   * needle, so the plain detector says where to listen.
   */
  private aim(raw: StreamReading): void {
    const heard = this.detectedFrom(this.note!, raw);
    if (heard === null) return;
    if (this.needleFor(this.note!).value === null || Math.abs(heard - this.centre) > tune.lostCents) this.centre = heard;
  }

  /** How many cents from a note the plain detector hears this pitch, or null if it is not sure or hears another. */
  private detectedFrom(note: number, { frequency, confidence }: StreamReading): number | null {
    if (frequency === null || confidence < tune.sureConfidence) return null;
    const cents = (69 + 12 * Math.log2(frequency / this.a4) - note) * 100;
    return Math.abs(cents) < tune.leaveCents ? cents : null;
  }

  /** How far the clearest overtone stands out from the noise. */
  private clearness(time: number): number {
    const { partials, stream } = this.ears;
    const hz = this.hzOf(this.note!, this.centre);
    const short = stream.latest(partials.shortWindow);
    const first = (short && partials.estimate(short, hz)?.snrDb) ?? -Infinity;
    // The long window hears further into the noise, but must not reach back past the attack.
    if (first >= tune.measureDb || time - this.attackAt < partials.longWindow / stream.sampleRate) return first;
    const long = stream.latest(partials.longWindow);
    return Math.max(first, (long && partials.estimate(long, hz)?.snrDb) ?? -Infinity);
  }

  private listen(note: number, centre: number): HeardOvertone[] | null {
    const { stream, meter, namer } = this.ears;
    const hz = this.hzOf(note, centre);
    const samples = stream.latest(meter.samplesFor(hz));
    return samples && meter.measure(samples, hz, namer).map((o) => ({ ...o, cents: o.cents + centre }));
  }

  private needleFor(note: number): Needle {
    let needle = this.needles.get(note);
    if (!needle) this.needles.set(note, (needle = (this.customNeedle ?? needles[this.settings.needle])()));
    return needle;
  }

  /** Takes a reading and lets the needle move. */
  private measure({ time, level }: StreamReading): TrackedPitch['heard'] {
    const { stretch } = this.ears;
    const note = this.note!;
    const heard = this.listen(note, this.centre);
    if (!heard || heard.length === 0) return null;
    if (time - this.startedAt < tune.skipSeconds + tune.learnSeconds) stretch.learn(note, heard);
    const now = stretch.combine(note, heard);
    const hearing: Hearing = {
      time,
      heard,
      combine: (h) => stretch.combine(note, h),
      flatten: (h) => stretch.flatten(note, h),
      level,
      sinceAttack: time - this.attackAt,
      soft: this.attacked === 'soft',
      slowness: this.settings.slowness,
      guardSeconds: this.settings.guardSeconds,
    };
    const needle = this.needleFor(note);
    needle.hear(hearing);
    this.centre = needle.centre ?? now;
    const shown = needle.value ?? 0;
    if (Math.abs(shown) > tune.leaveCents) {
      // Turned far enough to be the neighbour now.
      const steps = Math.round(shown / 100);
      if (this.carry(note + steps)) return this.report(time, note, now);
      const next = this.needleFor(this.note!);
      next.begin();
      const moved = heard.map((o) => ({ ...o, cents: o.cents - 100 * steps }));
      next.hear({ ...hearing, heard: moved, combine: (h) => stretch.combine(note, h), flatten: (h) => stretch.flatten(note, h) });
    }
    return this.report(time, note, now);
  }

  /** True if a peg took the string to its neighbour, rather than another string being plucked. */
  private turnedTo(note: number, time: number, heard: number | null): boolean {
    if (this.note === null || Math.abs(note - this.note) !== 1 || time - this.clearAt > tune.holdSeconds) return false;
    const { value } = this.needleFor(this.note);
    const nearly = value !== null && Math.abs(value - 100 * (note - this.note) - (heard ?? 0)) < tune.nearlyCents;
    return nearly || (heard === null && time - this.attackAt > tune.attackSeconds);
  }

  /** Changes note while a peg turns. True if the needle went along, so the display does not skip or blink. */
  private carry(to: number): boolean {
    const from = this.note!;
    const needle = this.needleFor(from);
    const by = 100 * (from - to);
    this.note = to;
    this.centre += by;
    if (!needle.shift) return false;
    needle.shift(by);
    this.needles.delete(from);
    this.needles.set(to, needle);
    return true;
  }

  private report(time: number, note: number, cents: number): TrackedPitch['heard'] {
    const window = this.hzOf(note, 0) < overtoneConfig.lowHz ? overtoneConfig.lowWindowSeconds : overtoneConfig.windowSeconds;
    return { time: time - window / 2, pitch: note + cents / 100 };
  }

  private hzOf(note: number, cents: number): number {
    return this.a4 * 2 ** ((note - 69 + cents / 100) / 12);
  }
}
