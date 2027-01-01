import { midiOf, nameOf, type Recording } from './recordings';
import type { Displayed } from './tuning-sessions';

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
const hasValue = (p: NonNullable<Displayed['pitch']>) => p.settled !== false;

/** What was displayed during each played note. Dimmed readings count, because they are still on the screen. */
export function resultsOf(readings: Displayed[], played: Recording['notes']): PlayedResult[] {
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
