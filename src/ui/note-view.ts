const EASE_SECONDS = 0.3;

/** Fits the visible notes, easing in as older notes leave the graph. */
export class NoteView {
  /** Fractional MIDI number at the middle, and semitones from there to the top. */
  centre = 57;
  half: number;
  private started = false;

  /** The closest zoom, and the space kept clear above and below the trace, in semitones. */
  constructor(
    private readonly minHalf = 4,
    private readonly margin = 1.5,
  ) {
    this.half = minHalf;
  }

  update(low: number, high: number, dt: number): void {
    const half = Math.max(this.minHalf, (high - low) / 2 + this.margin);
    const centre = (low + high) / 2;
    const mix = this.started ? 1 - Math.exp(-dt / EASE_SECONDS) : 1;
    this.started = true;
    // Each edge can expand on its own when a new note arrives.
    const bottom = this.centre - this.half;
    const top = this.centre + this.half;
    const from = Math.min(low - this.margin, bottom + (centre - half - bottom) * mix);
    const to = Math.max(high + this.margin, top + (centre + half - top) * mix);
    this.centre = (from + to) / 2;
    this.half = (to - from) / 2;
  }
}
