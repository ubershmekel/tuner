/**
 * One number for how well the pitch engine does over every sound we have. Lower is better.
 *   npm run score                       compares it with score/baseline.json
 *   npm run score -- --save             makes this the new baseline
 *   npm run score -- gliding stepping   compares these algorithms for Tune side by side, or `all` of them
 *   npm run score -- original:0.2:0.08  the same with other times, see contender() in run.ts
 */
import { fork } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { tuneSettings } from '../src/engine';
import { FAULTS, mean, type Case, type Group, type Result } from './case';
import { BASELINE, byFamily, cases, compareShifts, contender, contenders, lossesOf, run, total } from './run';

/** A process that runs the sounds it is sent, one at a time. */
function work(name: string): void {
  process.on('message', async (id: string) => {
    const c = cases.find((other) => other.id === id)!;
    process.send!(await run(c, contender(name)!));
  });
}

/** Shares the sounds out among the processor's cores, the longest first, so they all finish together. */
async function resultsOf(name: string): Promise<Map<string, Result>> {
  const todo = [...cases].sort((a, b) => b.seconds - a.seconds);
  const results = new Map<string, Result>();
  await Promise.all(Array.from({ length: Math.max(1, availableParallelism() - 2) }, () => new Promise<void>((done, fail) => {
    const worker = fork(process.argv[1]!, ['--work', name]);
    let current: Case | undefined;
    const next = () => {
      current = todo.shift();
      if (current) worker.send(current.id);
      else worker.disconnect();
    };
    worker.on('message', (result) => {
      results.set(current!.id, result as Result);
      next();
    });
    worker.on('exit', (code) => (code || current ? fail(new Error(`Scoring stopped at ${current?.id}`)) : done()));
    next();
  })));
  compareShifts(results);
  return results;
}

async function main(names: string[], save: boolean): Promise<void> {
  const unknown = names.filter((n) => n !== 'all' && !contender(n));
  if (unknown.length > 0) throw new Error(`Nothing called ${unknown.join(', ')}. There are ${Object.keys(contenders).join(', ')}.`);
  const start = performance.now();
  if (names.length > 0) await compare(names.includes('all') ? Object.keys(contenders) : names);
  else await score(save);
  console.log(`${cases.length} sounds in ${((performance.now() - start) / 1000).toFixed(0)} s`);
}

const tuned = cases.filter((c) => !c.heldOut);
const held = cases.filter((c) => c.heldOut);
const families = (group: Case[]) => [...new Set(group.map((c) => c.family))].map((f) => [f, cases.filter((c) => c.family === f)] as const);

async function compare(names: string[]): Promise<void> {
  const columns: [string, Map<string, number>][] = [];
  for (const n of names) columns.push([n, lossesOf(await resultsOf(n))]);
  const row = (value: (losses: Map<string, number>) => number) => Object.fromEntries(columns.map(([n, losses]) => [n, value(losses).toFixed(2)]));
  const ofTune = cases.filter((c) => c.group !== 'Follow');
  console.table(Object.fromEntries([
    ...families(ofTune).map(([f, group]) => [f, row((l) => byFamily(group, l))]),
    ...(['real tunings', 'real notes', 'made up'] as Group[]).map((g) => [`ALL ${g}`, row((l) => byFamily(tuned.filter((c) => c.group === g), l))]),
    ['LOSS', row((l) => total(tuned, l))],
    ['HELD-OUT LOSS', row((l) => total(held, l))],
  ]));
}

async function score(save: boolean): Promise<void> {
  const results = await resultsOf(tuneSettings.needle);
  const losses = lossesOf(results);
  const before = new Map<string, number>(existsSync(BASELINE) ? Object.entries(JSON.parse(readFileSync(BASELINE, 'utf8'))) : []);
  const both = (group: Case[], value: (losses: Map<string, number>) => number) =>
    ({ loss: value(losses).toFixed(2), was: group.every((c) => before.has(c.id)) ? value(before).toFixed(2) : '' });

  console.table(Object.fromEntries(families(cases).map(([family, group]) => {
    const faults = FAULTS.map((k) => [k, mean(group.map((c) => results.get(c.id)!.faults[k])).toFixed(2)]);
    return [family, { ...both(group, (l) => byFamily(group, l)), worst: Math.max(...group.map((c) => losses.get(c.id)!)).toFixed(1), ...Object.fromEntries(faults) }];
  })));

  const worst = (value: (c: Case) => number) => [...tuned].sort((a, b) => value(b) - value(a)).slice(0, 8);
  console.log('\nWorst sounds (held-out ones are not listed, so nobody tunes to them):');
  for (const c of worst((c) => losses.get(c.id)!)) console.log(`  ${losses.get(c.id)!.toFixed(2).padStart(6)}  ${c.id}`);
  const change = (c: Case) => losses.get(c.id)! - (before.get(c.id) ?? losses.get(c.id)!);
  const poorer = worst(change).filter((c) => change(c) > 0.05);
  if (poorer.length) console.log('\nMost worsened:');
  for (const c of poorer) console.log(`  ${`+${change(c).toFixed(2)}`.padStart(6)}  ${c.id}`);

  console.log();
  for (const [name, group, value] of [
    ['Loss', tuned.filter((c) => c.group !== 'Follow'), (l) => total(tuned, l)],
    ['Held-out loss', held.filter((c) => c.group !== 'Follow'), (l) => total(held, l)],
    ['Follow, on its own', cases.filter((c) => c.group === 'Follow'), (l) => byFamily(cases.filter((c) => c.group === 'Follow'), l)],
  ] as [string, Case[], (l: Map<string, number>) => number][]) {
    const { loss, was } = both(group, value);
    console.log(`${name}: ${loss}${was && ` (baseline ${was})`}`);
  }
  if (!save) return;
  // Sounds missing on this machine keep their old numbers.
  for (const [id, loss] of losses) before.set(id, Number(loss.toFixed(3)));
  writeFileSync(BASELINE, `${JSON.stringify(Object.fromEntries(before), null, 1)}\n`);
  console.log(`Saved to ${BASELINE}`);
}

const args = process.argv.slice(2);
if (args[0] === '--work') work(args[1]!);
else await main(args.filter((a) => !a.startsWith('--')), args.includes('--save'));
