import type { EngineReading, TrackedPitch } from '../src/engine';

/** When each note is played in a recording: attack, end, name. From the owner's reference script. */
export type Played = [from: number, to: number, name: string];

export const playedNotes: Record<string, Played[]> = {
  'piano-fixture.wav': [
    [1.23, 4.2, 'E3'], [4.57, 6.4, 'E4'], [6.68, 8.4, 'A4'], [8.63, 10.8, 'G♯4'], [11.6, 13.3, 'E4'],
    [15.22, 17.3, 'E4'], [18.13, 20.3, 'C2'], [20.5, 21.6, 'A1'], [21.82, 24.4, 'E1'], [24.6, 26.5, 'C1'],
    [26.73, 29.6, 'A0'], [29.8, 32.2, 'B0'], [32.43, 34.1, 'C1'], [35.3, 36.5, 'C1'], [38.02, 38.9, 'F6'],
    [39.08, 40.6, 'E6'], [41.17, 43.7, 'C6'], [44.35, 46.5, 'E5'], [47.47, 50.4, 'E4'],
  ],
  'guitar-fixture-hard-plucks.wav': [
    [0.28, 2.1, 'E2'], [2.23, 4, 'E2'], [4.16, 6.3, 'E2'], [6.78, 8.6, 'A2'], [8.91, 11, 'A2'],
    [11.28, 13, 'A2'], [13.54, 15.3, 'D3'], [15.51, 17.2, 'D3'], [17.44, 19.4, 'D3'], [20.19, 21.7, 'G3'],
    [21.94, 23.4, 'G3'], [24.14, 25.6, 'G3'], [25.81, 27.3, 'G3'], [27.49, 29, 'G3'], [29.56, 30.9, 'B3'],
    [31.59, 32.7, 'B3'], [33.61, 34.8, 'B3'], [35.36, 37, 'B3'], [37.39, 38.8, 'B3'], [39.43, 40.7, 'E4'],
    [40.99, 42.2, 'E4'], [42.46, 44.2, 'E4'], [44.89, 46.3, 'E4'],
  ],
  // Pegs were being turned in this one.
  'guitar-fixture.wav': [
    [1.43, 4.3, 'A2'], [5.93, 7, 'D3'], [9.56, 10.9, 'D3'], [11.19, 12.7, 'G3'], [12.89, 14.2, 'G3'],
    [15.46, 16.4, 'B3'], [21.33, 22.7, 'B3'], [23.19, 24, 'E4'], [27.43, 28.4, 'E4'], [28.94, 30.9, 'E2'],
    [31.73, 32.9, 'A2'],
  ],
};

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const midiOf = (name: string): number => NAMES.indexOf(name.slice(0, -1)) + 12 * (Number(name.at(-1)) + 1);
export const nameOf = (midi: number): string => `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;

export interface PlayedResult {
  name: string;
  from: number;
  /** Seconds from the attack until the right note is shown for good, or null if it is not shown at the end. */
  shownAfter: number | null;
  /** The notes shown from 0.3 s after the attack. */
  names: string[];
  /** How many readings showed another note, or none, from 0.3 s after the attack. */
  wrongReadings: number;
  /** Readings that count towards movement. */
  values: number[];
  /** Share of the note, from 0.3 s, that is shown undimmed. */
  live: number;
}

/** A pitch with a value to show. A new note has none until it settles. */
const hasValue = (p: TrackedPitch) => (p as { settled?: boolean }).settled !== false;

/** What was displayed during each played note. Dimmed readings count, because they are still on the screen. */
export function resultsOf(readings: EngineReading[], played: Played[]): PlayedResult[] {
  const seen = new Set<string>();
  return played.map(([from, to, name]) => {
    const during = readings.filter((r) => r.raw.time >= from && r.raw.time < to);
    const wrong = during.filter((r) => r.pitch?.note !== midiOf(name));
    const last = wrong.at(-1);
    const settled = during.filter((r) => r.raw.time >= from + 0.3);
    const values = during.flatMap(({ raw, pitch }) =>
      pitch && pitch.note === midiOf(name) && hasValue(pitch) && (seen.has(name) || raw.time > from + 0.5) ? [pitch.cents] : [],
    );
    seen.add(name);
    return {
      name,
      from,
      shownAfter: last === during.at(-1) ? null : last ? last.raw.time - from : 0,
      names: [...new Set(settled.map((r) => (r.pitch ? nameOf(r.pitch.note) : 'nothing')))],
      wrongReadings: settled.filter((r) => r.pitch?.note !== midiOf(name)).length,
      values,
      live: settled.filter((r) => r.pitch?.live).length / settled.length,
    };
  });
}

/** Max minus min over every repeat of each note. */
export function movements(results: PlayedResult[]): Map<string, { cents: number; movement: number }> {
  const all = new Map<string, number[]>();
  for (const r of results) all.set(r.name, [...(all.get(r.name) ?? []), ...r.values]);
  return new Map(
    [...all].map(([name, v]) => {
      const sorted = [...v].sort((a, b) => a - b);
      return [name, { cents: sorted[sorted.length >> 1] ?? NaN, movement: v.length ? sorted.at(-1)! - sorted[0]! : NaN }];
    }),
  );
}
