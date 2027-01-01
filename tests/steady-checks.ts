import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readAudio } from './audio';
import { folder } from './clip-checks';
import { play } from './play';
import { resample } from './resample';
import { movements, playedNotes, resultsOf } from './played-notes';

interface Extra {
  /** Finger noises, and the pluck that follows each. */
  touches?: [number, number][];
  /** Strings that were retuned, and by how many cents at least. */
  turns?: [string, number][];
  /** Plays it at 48 kHz, as phones do, starting this many samples in so that no reading falls where it did before. */
  resampledFrom?: number;
  /**
   * Notes that move further than their limit on purpose: a needle that follows a peg at once also shows the pitch settling
   * after a pluck. The number is a ceiling, just above what they move now, so that they cannot quietly get worse.
   * docs/TODO.md has the numbers. The limits are kept until the owner decides. A note that stays put again must leave this list.
   */
  conflicts?: Record<string, number>;
}

/** The owner's targets for Tune: right note within 0.3 s, and a reading that stays put. `limits` is cents of movement per note. */
export async function checkSteady(file: string, limitOf: ((name: string) => number) | null, extra: Extra = {}): Promise<void> {
  const path = `${folder}/${file}`;
  const { resampledFrom } = extra;
  const recorded = existsSync(path) ? await readAudio(path) : null;
  const audio =
    recorded && resampledFrom !== undefined
      ? { samples: resample(recorded.samples, recorded.sampleRate, 48000).subarray(resampledFrom), sampleRate: 48000 }
      : recorded;
  const title = resampledFrom === undefined ? file : `${file} at 48 kHz from ${resampledFrom}`;
  describe.skipIf(!audio)(`${title}, note by note`, () => {
    const played = playedNotes[file]!;
    const readings = audio ? play(audio.samples, audio.sampleRate) : [];
    const results = audio ? resultsOf(readings, played) : [];

    it.each(played.map(([from, , name], i) => [name, from, i] as const))('%s at %s s is shown within 0.3 s and stays', (name, _, i) => {
      const { names, shownAfter } = results[i]!;
      expect(names).toEqual([name]);
      expect(shownAfter).toBeLessThan(0.3);
    });

    const moved = movements(results);
    if (audio) {
      const rows = [...moved].map(([name, m]) => `${name} ${m.cents.toFixed(1)} (moves ${m.movement.toFixed(2)})`);
      console.log(`${title}: ${rows.join(', ')}\nslowest to show: ${Math.max(...results.map((r) => r.shownAfter ?? Infinity)).toFixed(2)} s; least time live: ${(100 * Math.min(...results.map((r) => r.live))).toFixed(0)}%`);
    }
    const { touches = [], turns = [], conflicts = {} } = extra;
    // A finger landing on a string, just before the real pluck.
    it.each(touches)('a finger touching the strings at %s s is ignored until the pluck at %s s', (from, pluck) => {
      const before = readings.filter((r) => r.raw.time < from - 0.03).at(-1)!.pitch!;
      const during = readings.filter((r) => r.raw.time >= from - 0.03 && r.raw.time < pluck).map((r) => r.pitch!);
      expect(during.filter((p) => p.onset || p.note !== before.note)).toEqual([]);
      expect(Math.max(...during.map((p) => Math.abs(p.cents - before.cents)))).toBeLessThan(0.3);
    });
    it.each(turns)('%s moves by at least %s cents, because its peg was turned', (name, cents) => {
      expect(moved.get(name)!.movement).toBeGreaterThan(cents);
    });
    if (!limitOf) return;
    for (const name of new Set(played.map((p) => p[2]))) {
      const check = name in conflicts ? it.fails : it;
      check(`${name} does not move`, () => expect(moved.get(name)!.movement).toBeLessThanOrEqual(limitOf(name)));
    }
    it.each(Object.entries(conflicts))('%s moves by less than %s cents', (name, ceiling) => {
      expect(moved.get(name)!.movement).toBeLessThan(ceiling);
    });
  });
}
