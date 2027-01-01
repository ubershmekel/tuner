import type { NeedleName } from '../engine';

/** The algorithms for Tune that Settings offers, in order. */
export const algorithms = {
  gliding: 'Hand-written',
  remembering: 'Neural network',
} satisfies Partial<Record<NeedleName, string>>;

export type AlgorithmId = keyof typeof algorithms;
