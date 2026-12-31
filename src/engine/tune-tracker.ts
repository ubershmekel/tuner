import { hold, overtones as overtoneConfig, tune, type TuneSettings } from './config';
import { HeldPitch } from './hold';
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
 * Tune mode: shows how a string is tuned, not what the sound is doing this instant.
 * It names the note, reads each overtone by itself, and moves the display only for a lasting change.
 */
export class TuneTracker {
  private note: number | null = null;
  private readonly holds = new Map<number, HeldPitch>();
  /** False from a change of note until its readings agree on a value. */
  private settled = false;
  /** The latest pitch in cents from the note, before the hold. */
  private centre = 0;
  private recent: { time: number; heard: HeardOvertone[] }[] = [];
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
    public settings: TuneSettings,
    private a4: number,
  ) {}

  get lockedNote(): number | null {
    return this.note;
  }

  setA4(a4: number): void {
    if (a4 === this.a4) return;
    this.a4 = a4;
    this.holds.clear();
    this.ears.stretch.clear();
    this.votes = [];
    this.recent = [];
    this.centre = 0;
    this.settled = false;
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

    const clear = damped ? -Infinity : this.clearness(time);
    const wasLive = time - this.clearAt <= tune.holdSeconds;
    if (clear >= (wasLive ? tune.keepDb : tune.reviveDb)) this.clearAt = time;
    const skip = this.attacked === 'soft' ? tune.softSkipSeconds : tune.skipSeconds;
    const heard = clear >= tune.measureDb && time - this.attackAt >= skip ? this.measure(time) : null;

    const held = this.holds.get(this.note);
    const cents = held?.value ?? this.centre;
    const settling = this.liveAtAttack && time - this.attackAt < tune.skipSeconds;
    return {
      time,
      note: this.note,
      hz: this.hzOf(this.note, cents),
      cents,
      live: settling || time - this.clearAt <= tune.holdSeconds,
      settled: this.settled,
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
    this.recent = [];
    this.attacked = 'new';
    if (this.note !== null) this.holds.get(this.note)?.interrupt();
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

  private vote({ time, level }: StreamReading): void {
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
    const found = short && this.ears.partials.estimate(short, this.hzOf(leader.note, 0));
    if (found && found.snrDb >= tune.startDb) this.begin(leader.note, time);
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

  /** True if what is sounding is about midway between a note and its neighbour, so the one shown should stay. */
  private isBetween(note: number, neighbour: number): boolean {
    const heard = this.listen(note, 0);
    if (!heard || heard.length === 0) return true;
    const cents = this.ears.stretch.combine(note, heard) * (neighbour - note);
    return cents > 100 - tune.leaveCents;
  }

  private begin(note: number, time: number): void {
    if (this.attacked === 'quiet') this.acceptAttack();
    this.note = note;
    this.startedAt = time - this.attackAt < tune.attackSeconds ? this.attackAt : time - tune.skipSeconds;
    this.centre = this.holds.get(note)?.value ?? 0;
    this.holds.get(note)?.interrupt();
    this.recent = [];
    this.settled = false;
    this.clearAt = time;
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

  /** Takes a reading, and moves the held value if it should move. */
  private measure(time: number): TrackedPitch['heard'] {
    const { stretch } = this.ears;
    const heard = this.listen(this.note!, this.centre);
    if (!heard || heard.length === 0) return null;
    if (time - this.startedAt < tune.skipSeconds + tune.learnSeconds) stretch.learn(this.note!, heard);
    this.recent.push({ time, heard });
    this.recent = this.recent.filter((r) => time - r.time < this.settings.medianSeconds);
    const now = stretch.combine(this.note!, heard);
    this.centre = now;
    if (this.wasRetuned(time)) {
      this.holds.get(this.note!)!.restart(time, median(this.recent.map((r) => stretch.combine(this.note!, r.heard))));
      this.settled = true;
    }
    if (this.recent.length >= tune.medianReadings) {
      const slow = median(this.recent.map((r) => stretch.combine(this.note!, r.heard)));
      const quick = median(this.recent.filter((r) => time - r.time < tune.quickSeconds).map((r) => stretch.combine(this.note!, r.heard)));
      // A long median is steadier, but lags behind a peg being turned.
      const middle = Math.abs(quick - slow) > tune.quickCents ? quick : slow;
      this.centre = middle;
      this.moveTo(time, middle);
    }
    const hz = this.hzOf(this.note!, 0);
    const window = hz < overtoneConfig.lowHz ? overtoneConfig.lowWindowSeconds : overtoneConfig.windowSeconds;
    return { time: time - window / 2, pitch: this.note! + now / 100 };
  }

  /** True if a real pluck brought this note back clearly out of its old tuning. */
  private wasRetuned(time: number): boolean {
    const value = this.holds.get(this.note!)?.value ?? null;
    if (value === null || this.attacked === 'soft' || time - this.attackAt > tune.attackSeconds || this.recent.length !== hold.retunedReadings) return false;
    const off = this.recent.map((r) => this.ears.stretch.combine(this.note!, r.heard) - value);
    const [low, high] = [Math.min(...off), Math.max(...off)];
    return high - low < hold.stableCents && (low > hold.retunedCents || high < -hold.retunedCents);
  }

  private moveTo(time: number, cents: number): void {
    if (Math.abs(cents) > tune.leaveCents) {
      const steps = Math.round(cents / 100);
      const moved = new HeldPitch();
      moved.step(time, cents - 100 * steps);
      this.note! += steps;
      this.holds.set(this.note!, moved);
      this.recent = [];
      this.centre = cents - 100 * steps;
      return;
    }
    let held = this.holds.get(this.note!);
    if (!held) this.holds.set(this.note!, (held = new HeldPitch()));
    held.step(time, cents, this.settings);
    if (!held.doubtful) this.settled = true;
  }

  private hzOf(note: number, cents: number): number {
    return this.a4 * 2 ** ((note - 69 + cents / 100) / 12);
  }
}
