import { originalSettings, tuneSettings, withSteadiness, type EngineModeSettings } from '../engine';

/** A time in seconds that Settings lets the owner change, to find what feels right. */
export interface Knob {
  name: string;
  hint: string;
  max: number;
  step: number;
  /** What the algorithm was designed with. */
  standard: number;
}

export const knobs = {
  median: {
    name: 'Median',
    hint: 'Shows the middle reading of this long. Removes brief slips, but every move comes about half as long late.',
    max: 0.4,
    step: 0.02,
    standard: originalSettings.medianSeconds,
  },
  ease: {
    name: 'Easing',
    hint: 'How gradually the reading moves to where it should be. Zero jumps straight there.',
    max: 0.4,
    step: 0.02,
    standard: originalSettings.easeSeconds,
  },
} satisfies Record<string, Knob>;

export type KnobId = keyof typeof knobs;
export type KnobValues = Record<KnobId, number>;
export const knobIds = Object.keys(knobs) as KnobId[];
export const standardKnobs = Object.fromEntries(knobIds.map((id) => [id, knobs[id].standard])) as KnobValues;

interface Algorithm {
  name: string;
  hint: string;
  knobs: KnobId[];
  settings(values: KnobValues, steadiness: number): EngineModeSettings;
}

/** The algorithms for Tune that Settings offers, in order. */
export const algorithms = {
  rules: {
    name: 'Rules',
    hint: 'Follows each overtone, and trusts the steadiest most.',
    knobs: [],
    settings: (_, steadiness) => withSteadiness(tuneSettings, steadiness),
  },
  original: {
    name: 'Original',
    hint: 'The first version: the pitch of the whole wave (McLeod), lightly smoothed. Uses the times below instead of Steadiness.',
    knobs: ['median', 'ease'],
    settings: ({ median, ease }) => ({ ...originalSettings, medianSeconds: median, easeSeconds: ease }),
  },
} satisfies Record<string, Algorithm>;

export type AlgorithmId = keyof typeof algorithms;
export const algorithmOf = (id: AlgorithmId): Algorithm => algorithms[id];

/** Such as "Original, median 0.10 s, easing 0.08 s". */
export const describeAlgorithm = (id: AlgorithmId, values: KnobValues): string =>
  [algorithms[id].name, ...algorithmOf(id).knobs.map((k) => `${knobs[k].name.toLowerCase()} ${values[k].toFixed(2)} s`)].join(', ');
