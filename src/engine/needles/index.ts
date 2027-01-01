import { GlidingNeedle } from './gliding';
import type { NeedleMaker } from './needle';
import { rememberingNeedle } from './remembering';
import { SteppingNeedle } from './stepping';

/** Every version of Tune's needle, to compare with `npm run score`. The app only loads the one that engine.ts uses. */
export const needles: Record<string, NeedleMaker> = {
  gliding: () => new GlidingNeedle(),
  remembering: rememberingNeedle,
  stepping: () => new SteppingNeedle(),
};
