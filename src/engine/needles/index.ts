import { GlidingNeedle } from './gliding';
import type { NeedleMaker } from './needle';
import { rememberingNeedle } from './remembering';
import { SteppingNeedle } from './stepping';

export type NeedleName = 'gliding' | 'remembering' | 'stepping';

/** Every version of Tune's needle, to compare with `npm run score`. Settings offers the ones in ui/algorithms.ts. */
export const needles: Record<NeedleName, NeedleMaker> = {
  gliding: () => new GlidingNeedle(),
  remembering: rememberingNeedle,
  stepping: () => new SteppingNeedle(),
};
