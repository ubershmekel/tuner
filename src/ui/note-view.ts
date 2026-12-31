const MIN_HALF = 4;
const MAX_HALF = 9;
/** Semitones kept clear above and below the trace. */
const MARGIN = 1.5;
const EASE_SECONDS = 0.3;

/** Chooses which notes the Follow graph shows: all of the trace if it fits, and always the newest pitch. */
export class NoteView {
  /** Fractional MIDI number at the middle, and semitones from there to the top. */
  centre = 57;
  half = MIN_HALF;
  private started = false;

  update(low: number, high: number, latest: number, dt: number): void {
    const half = Math.min(MAX_HALF, Math.max(MIN_HALF, (high - low) / 2 + MARGIN));
    const reach = half - MARGIN;
    const centre = Math.min(latest + reach, Math.max(latest - reach, (low + high) / 2));
    const mix = this.started ? 1 - Math.exp(-dt / EASE_SECONDS) : 1;
    this.started = true;
    this.centre += (centre - this.centre) * mix;
    this.half += (half - this.half) * mix;
  }
}
