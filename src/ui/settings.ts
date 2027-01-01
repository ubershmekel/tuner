import { algorithms, type AlgorithmId } from './algorithms';
import { modes, type ModeId } from './modes';

export interface Settings {
  mode: ModeId;
  a4: number;
  /** 0..100. 50 is the mode as designed. */
  steadiness: number;
  /** What moves the reading in Tune. */
  algorithm: AlgorithmId;
  /** Shows a row of guitar strings that tick themselves once in tune. */
  showStrings: boolean;
  /** Spectrogram stops scrolling while nothing sounds. */
  pauseInSilence: boolean;
}

const KEY = 'tuner-settings';
export const A4_MIN = 400;
export const A4_MAX = 480;
const defaults: Settings = { mode: 'tune', a4: 440, steadiness: 50, algorithm: 'gliding', showStrings: false, pauseInSilence: true };

const inRange = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && value >= min && value <= max ? value : fallback;

export function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    return {
      mode: saved.mode && Object.hasOwn(modes, saved.mode) ? saved.mode : defaults.mode,
      a4: inRange(saved.a4, A4_MIN, A4_MAX, defaults.a4),
      steadiness: inRange(saved.steadiness, 0, 100, defaults.steadiness),
      algorithm: saved.algorithm && Object.hasOwn(algorithms, saved.algorithm) ? saved.algorithm : defaults.algorithm,
      showStrings: saved.showStrings === true,
      pauseInSilence: saved.pauseInSilence !== false,
    };
  } catch {
    return { ...defaults };
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Private browsing may refuse storage. The settings still apply until the page closes.
  }
}
