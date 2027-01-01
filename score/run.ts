import { fftSettings, needles, originalSettings, tuneSettings, type EngineModeSettings, type NeedleName } from '../src/engine';
import { play } from '../tests/play';
import { judge, lossOf, mean, type Case, type Group, type Result } from './case';
import { recorded } from './recordings';
import { synthetic } from './synthetic';
import { turning } from './turning';

export const cases: Case[] = [...turning, ...recorded, ...synthetic];
export const BASELINE = 'score/baseline.json';

/** Everything that can be compared: each needle, and the algorithms that have none. */
export const contenders: Record<string, EngineModeSettings> = {
  ...Object.fromEntries((Object.keys(needles) as NeedleName[]).map((needle) => [needle, { ...tuneSettings, needle }])),
  original: originalSettings,
  fft: fftSettings,
};

export async function run(c: Case, settings: EngineModeSettings = tuneSettings): Promise<Result> {
  const sound = await c.make();
  return judge(play(sound.samples, sound.rate, c.settings ?? settings), sound);
}

/** Adds the error of shifted recordings, which needs the results of both. */
export function compareShifts(results: Map<string, Result>): void {
  for (const { id, shiftOf } of cases) {
    const [here, there] = [results.get(id), shiftOf && results.get(shiftOf.id)];
    if (!here || !there) continue;
    const errors = here.pitches.flatMap((p, i) => (p === null || there.pitches[i] == null ? [] : [Math.abs((p - there.pitches[i]!) * 100 - shiftOf!.cents)]));
    here.faults.error = mean(errors);
  }
}

/** Every family counts the same, however many sounds it has. */
export const byFamily = (group: Case[], losses: Map<string, number>): number =>
  mean([...new Set(group.map((c) => c.family))].map((f) => mean(group.filter((c) => c.family === f).map((c) => losses.get(c.id)!))));

/** Tune's loss. Its groups count the same. */
export function total(chosen: Case[], losses: Map<string, number>): number {
  const groups: Group[] = ['real tunings', 'real notes', 'made up'];
  return mean(groups.map((g) => chosen.filter((c) => c.group === g)).filter((g) => g.length > 0).map((g) => byFamily(g, losses)));
}

export const lossesOf = (results: Map<string, Result>): Map<string, number> => new Map([...results].map(([id, r]) => [id, lossOf(r.faults)]));
