import { glide } from '../config';

/** Keeps a move of the display slow enough to see, so that a quick turn never skips the middle. `dt` is seconds since the last. */
export function limit(cents: number, dt: number): number {
  // After a gap in the readings, it still starts gently.
  const most = glide.mostSpeed * Math.min(dt, 0.02);
  return Math.max(-most, Math.min(most, cents));
}
