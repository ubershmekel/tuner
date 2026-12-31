/** Half-heights of the graph in cents, widest first. */
const LEVELS = [60, 25, 8];
const ZOOM_IN_AT = 0.65;
const ZOOM_IN_DELAY = 0.35;
const EASE_SECONDS = 0.18;

/** Picks how many cents the graph covers. Zooms out at once, but in only after the pitch stays near. */
export class Zoom {
  /** Current half-height in cents, easing towards the chosen level. */
  range = LEVELS[0]!;
  private level = 0;
  private nearFor = 0;

  update(cents: number | null, dt: number): void {
    if (cents !== null) {
      const off = Math.abs(cents);
      while (this.level > 0 && off > LEVELS[this.level]!) {
        this.level--;
        this.nearFor = 0;
      }
      const next = LEVELS[this.level + 1];
      this.nearFor = next !== undefined && off < next * ZOOM_IN_AT ? this.nearFor + dt : 0;
      if (this.nearFor > ZOOM_IN_DELAY) {
        this.level++;
        this.nearFor = 0;
      }
    }
    // Ease the logarithm, so zooming looks equally fast at every scale.
    const goal = Math.log(LEVELS[this.level]!);
    const now = Math.log(this.range);
    this.range = Math.exp(now + (goal - now) * (1 - Math.exp(-dt / EASE_SECONDS)));
  }
}
