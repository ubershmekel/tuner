const MAX_HALF = 9;
const EASE_SECONDS = 0.3;

/** Chooses which notes the Follow and Measure graphs show: all of the trace if it fits, and always the newest pitch. */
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

  update(low: number, high: number, latest: number, dt: number): void {
    const half = Math.min(MAX_HALF, Math.max(this.minHalf, (high - low) / 2 + this.margin));
    const reach = half - this.margin;
    const centre = Math.min(latest + reach, Math.max(latest - reach, (low + high) / 2));
    const mix = this.started ? 1 - Math.exp(-dt / EASE_SECONDS) : 1;
    this.started = true;
    this.centre += (centre - this.centre) * mix;
    this.half += (half - this.half) * mix;
  }
}
