const EASE_SECONDS = 0.3;
/** The closest zoom, and the space kept clear above and below the trace, in semitones. */
const MIN_HALF = 4;
const MARGIN = 1.5;

/** Fits the visible notes, easing in as older notes leave the graph. */
export class NoteView {
  /** Fractional MIDI number at the middle, and semitones from there to the top. */
  centre = 57;
  half = MIN_HALF;
  private started = false;

  update(low: number, high: number, dt: number): void {
    const half = Math.max(MIN_HALF, (high - low) / 2 + MARGIN);
    const centre = (low + high) / 2;
    const mix = this.started ? 1 - Math.exp(-dt / EASE_SECONDS) : 1;
    this.started = true;
    // Each edge can expand on its own when a new note arrives.
    const bottom = this.centre - this.half;
    const top = this.centre + this.half;
    const from = Math.min(low - MARGIN, bottom + (centre - half - bottom) * mix);
    const to = Math.max(high + MARGIN, top + (centre + half - top) * mix);
    this.centre = (from + to) / 2;
    this.half = (to - from) / 2;
  }
}
