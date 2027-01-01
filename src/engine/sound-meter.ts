import { HeldNotes, type HeldNote } from './held';
import { SPECTRUM_HIGH_HZ } from './peaks';
import { quantile } from './stats';

export interface Measurement {
  /** Average pitch. */
  hz: number;
  /** Half the range holding the middle 90% of the pitch readings, in cents. */
  spreadCents: number;
  /** 0 for a picture of one moment. */
  seconds: number;
}

export interface Spectrum {
  db: ArrayLike<number>;
  binHz: number;
}

interface Slice extends Spectrum {
  db: Float32Array;
  from: number;
  to: number;
}

/**
 * With more spread than this the overtones are smeared, so their pitches are only rough. In horns-test-video.wav, heard by
 * Follow, a horn that spreads by 27 still has overtones within 10 cents, and one that spreads by 29 does not.
 */
export const BENDING_CENTS = 28;

/** Spectra are kept this long, because a sound only counts as held some time after it began. */
const KEEP_SECONDS = 1.5;
/** The end of a sound may be a sagging breath, so its last spectra are left out, as HeldNotes does with the pitch. */
const TAIL_SECONDS = 0.2;

const toMidi = (hz: number) => 69 + 12 * Math.log2(hz / 440);

export function measureHeldNote({ pitch, from, to, averaged }: HeldNote, a4 = 440): Measurement {
  const spread = averaged.length > 0 ? (quantile(averaged, 0.95) - quantile(averaged, 0.05)) / 2 : 0;
  return { hz: a4 * 2 ** ((pitch - 69) / 12), spreadCents: spread * 100, seconds: to - from };
}

/**
 * Averages the pitch and the spectrum of a held sound. Keeps the last one after it ends, so there is
 * time to put the instrument down and look. Times are seconds of audio.
 */
export class SoundMeter {
  private held = new HeldNotes();
  private note: HeldNote | null = null;
  /** Added to a graph time to get the corresponding audio time for this note. */
  private audioOffset = 0;
  private readonly past = new WeakMap<HeldNote, Spectrum>();
  private recent: Slice[] = [];
  /** Power per bin, summed over the spectra that lie inside the note. */
  private sum = new Float64Array(0);
  private count = 0;
  private countedTo = -Infinity;
  /** The spectrum centred closest to the middle of the note, for notes too short to hold a whole one. */
  private nearest: Slice | null = null;
  private binHz = 1;
  /** Nothing heard from now on belongs to the last sound. */
  private closed = false;

  /** True while the measured sound is still being held, as far as has been heard. */
  get holding(): boolean {
    return this.note !== null && this.held.holding === this.note;
  }

  /** Differs for each sound, so a caller can tell whether it is a new one. */
  get sound(): HeldNote | null {
    return this.note;
  }

  get measurement(): Measurement | null {
    return this.note && measureHeldNote(this.note);
  }

  /** Average spectrum of the measured sound up to 8 kHz, or null if there is none yet. */
  spectrum(note = this.note): Spectrum | null {
    if (!note) return null;
    if (note !== this.note) return this.past.get(note) ?? null;
    const power = this.count > 0 ? this.sum.map((p) => p / this.count) : null;
    const db = power ? power.map((p) => 10 * Math.log10(p)) : this.nearest?.db;
    const binHz = power ? this.binHz : this.nearest?.binHz;
    return db && binHz ? { db: db.slice(0, Math.ceil(SPECTRUM_HIGH_HZ / binHz) + 1), binHz } : null;
  }

  addPitch(time: number, hz: number): void {
    this.held.add(time, toMidi(hz));
    this.held.forgetBefore(time - KEEP_SECONDS);
    this.track(this.held.holding, 0);
  }

  /** Uses the same held note as the graph, so its details stay with the line that was tapped. */
  track(note: HeldNote | null, audioOffset: number): void {
    if (!note || note === this.note) return;
    const spectrum = this.spectrum();
    if (this.note && spectrum) this.past.set(this.note, spectrum);
    this.note = note;
    this.audioOffset = audioOffset;
    this.closed = false;
    this.count = 0;
    this.countedTo = -Infinity;
    this.nearest = null;
    this.updateSpectrum();
  }

  /** `time` is the end of the audio the spectrum covers, which is `seconds` long. */
  addSpectrum(time: number, seconds: number, db: Float32Array, binHz: number): void {
    this.recent.push({ db, binHz, from: time - seconds, to: time });
    while (this.recent[0]!.to < time - KEEP_SECONDS) this.recent.shift();
    this.updateSpectrum();
  }

  private updateSpectrum(): void {
    const { note } = this;
    if (!note || this.closed) return;
    const from = note.from + this.audioOffset;
    const to = note.to + this.audioOffset;
    const miss = (s: Slice) => Math.abs((s.from + s.to - from - to) / 2);
    for (const s of this.recent) {
      if (s.to < from || s.from > to) continue;
      if (!this.nearest || miss(s) < miss(this.nearest)) this.nearest = s;
      if (s.to <= this.countedTo || s.from < from || s.to > to - TAIL_SECONDS) continue;
      if (this.count === 0) {
        this.binHz = s.binHz;
        this.sum = new Float64Array(s.db.length);
      }
      for (let k = 0; k < s.db.length; k++) this.sum[k]! += 10 ** (s.db[k]! / 10);
      this.count++;
      this.countedTo = s.to;
    }
  }

  /** The microphone started again, so times begin from zero. Keeps the last sound. */
  restart(): void {
    this.held = new HeldNotes();
    this.recent = [];
    this.closed = true;
  }
}
