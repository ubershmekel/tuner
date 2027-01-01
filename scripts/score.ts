// How well Tune does, as one number. Lower is better. Run it before and after a change:
//   npm run score                          the needle the app uses
//   npm run score -- stepping gliding      these needles side by side
//   npm run score -- all                   every needle in src/engine/needles
//   npm run score -- gliding --rings       each pluck of the tuning sessions too
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { tuneSettings, type EngineReading, type NeedleName } from '../src/engine';
import { needles } from '../src/engine/needles';
import { readAudio } from '../tests/audio';
import { key, KEYS, pianoStretch, withoutFundamental } from '../tests/keys';
import { instruments, tuneStrings } from '../tests/made-up-strings';
import { play } from '../tests/play';
import { midiOf, movements, playedNotes, resultsOf } from '../tests/played-notes';
import { quickResult, type QuickResult, quickStrings, quickTurn, quickTurns, sweep, sweepFrom, sweepSound, sweepSounds } from '../tests/quick-pegs';
import { resample } from '../tests/resample';
import { ringResults, sessions, truePitch, type RingResult } from '../tests/tuning-sessions';

/**
 * What each fault costs. A second of the wrong note, or of none, is as bad as 10 cents of movement. `error` keeps the
 * needle honest: a frozen reading never moves, but is wrong as soon as a peg is turned. `skipped` is for jumping over the
 * middle of a turn, which the owner noticed and the other faults did not.
 */
const COST = { wrongSecond: 10, movedCent: 1, lateSecond: 5, errorCent: 1, skippedCent: 0.5 };

/** Each group counts for a third, because following a peg matters as much as holding still, however many sounds test it. */
type Group = 'tuning' | 'holding' | 'made up';

interface Row {
  name: string;
  group: Group;
  /** Average per note. */
  wrong: number;
  /** Cents moved when it should not have: at all while holding, or the wrong way while tuning. */
  moved: number;
  /** Seconds until the right note is shown, or while tuning, seconds more than 3 cents behind the peg. */
  late: number;
  error: number;
  /** Cents jumped over while a peg turned quickly. */
  skipped?: number;
  rings?: RingResult[];
}

const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
const lossOf = (r: Row) => r.wrong * COST.wrongSecond + r.moved * COST.movedCent + r.late * COST.lateSecond + r.error * COST.errorCent + (r.skipped ?? 0) * COST.skippedCent;

type Player = (samples: Float32Array, rate: number) => EngineReading[];

async function load(file: string, rate: number) {
  const path = `raw-local/${file}`;
  if (!existsSync(path)) return null;
  const { samples, sampleRate } = await readAudio(path);
  return rate === sampleRate ? samples : resample(samples, sampleRate, rate);
}

async function recording(play: Player, file: string, rate: number): Promise<Row | null> {
  const samples = await load(file, rate);
  if (!samples) return null;
  const readings = play(samples, rate);
  const results = resultsOf(readings, playedNotes[file]!);
  // Between notes, only the last note played may be on the screen, or the next one early.
  const played = playedNotes[file]!;
  let stray = 0;
  for (const { raw, pitch } of readings) {
    const next = played.findIndex(([from]) => from > raw.time);
    const at = next < 0 ? played.length : next;
    const last = played[at - 1];
    if (!pitch?.live || !last || raw.time < last[1]) continue;
    if (![last, played[at]].some((p) => p && midiOf(p[2]) === pitch.note)) stray++;
  }
  const turned = file === 'guitar-fixture.wav'; // its pegs were turned, so it should move
  return {
    name: `${file} at ${rate / 1000} kHz`,
    group: 'holding',
    wrong: mean(results.map((r) => r.wrongReadings / 60)) + (turned ? 0 : stray / 60 / results.length),
    moved: turned ? 0 : mean([...movements(results).values()].map((m) => m.movement || 0)),
    late: mean(results.map((r) => r.shownAfter ?? 1)),
    error: 0,
  };
}

/** A whole tuning, string by string, against the true pitch. */
async function session(play: Player, file: string, rate: number): Promise<Row | null> {
  const samples = await load(file, rate);
  if (!samples) return null;
  const truths = sessions[file]!.rings.map((ring) => truePitch(samples, rate, ring));
  return judged(`${file} at ${rate / 1000} kHz`, 'tuning', ringResults(play(samples, rate), truths, sessions[file]!));
}

function judged(name: string, group: Group, rings: RingResult[]): Row {
  return {
    name,
    group,
    wrong: mean(rings.map((r) => r.wrong)),
    moved: mean(rings.map((r) => r.back)),
    late: mean(rings.map((r) => r.behind)),
    error: mean(rings.map((r) => r.error)),
    rings,
  };
}

/** An instrument nobody has recorded for this yet, tuned from below and from above. */
function madeUp(play: Player, name: string): Row {
  const rate = 48000;
  const rings = ([1, -1] as const).flatMap((way) => {
    const made = tuneStrings(instruments[name]!, way, rate);
    return ringResults(play(made.samples, rate), made.truths, made);
  });
  return judged(`${name} strings tuned`, 'made up', rings);
}

/** Every third key, whose true pitch is known. */
function synthetic(play: Player, name: string, amps?: number[]): Row {
  const rows = KEYS.filter((k) => k % 3 === 0).map((midi) => {
    const off = ((midi * 7) % 31) - 15;
    const last = play(key({ midi, off, amps, stretch: pianoStretch(midi) }), 44100).at(-1)!.pitch;
    return last?.note === midi ? { wrong: 0, error: Math.abs(last.cents - off) } : { wrong: 1, error: 0 };
  });
  return { name, group: 'made up', wrong: mean(rows.map((r) => r.wrong)), moved: 0, late: 0, error: mean(rows.map((r) => r.error)) };
}

/** A ringing string retuned over half a second. The error is the average from when the peg starts to turn. */
function turnedPegs(play: Player): Row {
  const rate = 44100;
  const errors = [2, -3, 5, -8, 15, -30].flatMap((cents, i) => [82.41, 196, 659.26].map((hz) => {
    let phase = 0;
    let seed = 5 + i;
    let jitter = 0;
    const turned = (t: number) => cents * Math.min(1, Math.max(0, (t - 1.5) / 0.5));
    const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const samples = Float32Array.from({ length: 4 * rate }, (_, k) => {
      const t = k / rate;
      if (k % 735 === 0) jitter = 0.6 * Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand());
      phase += (2 * Math.PI * hz * 2 ** ((turned(t) + jitter) / 1200)) / rate;
      return t < 0.2 ? 0 : 0.1 * Math.exp(-0.6 * t) * (Math.sin(phase) + 0.6 * Math.sin(2 * phase) + 0.4 * Math.sin(3 * phase));
    });
    return mean(play(samples, rate).filter((r) => r.raw.time > 1.5).map((r) => (r.pitch ? Math.abs(1200 * Math.log2(r.pitch.hz / hz) - turned(r.raw.time)) : 50)));
  }));
  return { name: 'pegs turned while ringing', group: 'made up', wrong: 0, moved: 0, late: 0, error: mean(errors) };
}

/** From 400 to 200 Hz, quicker and quicker. */
const sweeps = (play: Player): Row =>
  quickRow('sliding from 400 to 200 Hz', [20, 10, 6, 4].flatMap((s) =>
    Object.values(sweepSounds).map((levels) => quickResult(play(sweepSound(s, levels, 48000), 48000), sweep(s), sweepFrom.midi))));

/** Clicks and wide turns of the peg, which must be shown all the way. */
function quickPegs(play: Player, name: string, rough: number): Row {
  const rate = 48000;
  return quickRow(name, Object.values(quickTurns).flatMap((turn) => quickStrings.map(([, hz, midi]) => quickResult(play(quickTurn(hz, turn, rate, rough), rate), turn, midi))));
}

function quickRow(name: string, all: QuickResult[]): Row {
  const of = (value: (r: (typeof all)[number]) => number) => mean(all.map(value));
  return { name, group: 'made up', wrong: of((r) => r.blank / 60), moved: 0, late: of((r) => r.stuck), error: of((r) => r.error), skipped: of((r) => r.skipped) };
}

const jobs: Record<string, (play: Player) => Promise<Row | null> | Row> = {
  synthetic: (play) => synthetic(play, 'synthetic piano'),
  pegs: turnedPegs,
  quick: (play) => quickPegs(play, 'quick pegs', 0),
  sweeps,
  rough: (play) => quickPegs(play, 'quick pegs, hand on the string', 3),
  hollow: (play) => synthetic(play, 'synthetic, no fundamental', withoutFundamental),
};
for (const name of Object.keys(instruments)) jobs[name] = (play) => madeUp(play, name);
for (const file of Object.keys(sessions)) for (const rate of [48000, 44100]) jobs[`${file}@${rate}`] = (play) => session(play, file, rate);
for (const file of Object.keys(playedNotes)) for (const rate of [44100, 48000]) jobs[`${file}@${rate}`] = (play) => recording(play, file, rate);

/** Runs one part in its own process. */
const run = (needle: string, job: string) =>
  new Promise<Row | null>((done, fail) => {
    execFile(process.execPath, [process.argv[1]!, '--part', needle, job], { maxBuffer: 1e8 }, (e, out) => (e ? fail(e) : done(JSON.parse(out) as Row | null)));
  });

async function score(chosen: string[], showRings: boolean): Promise<void> {
  const todo = chosen.flatMap((needle) => Object.keys(jobs).map((job) => ({ needle, job })));
  const rows = new Map<string, Row[]>(chosen.map((n) => [n, []]));
  await Promise.all(
    Array.from({ length: Math.max(1, availableParallelism() - 2) }, async () => {
      for (let next = todo.shift(); next; next = todo.shift()) {
        const row = await run(next.needle, next.job);
        if (row) rows.get(next.needle)!.push(row);
      }
    }),
  );
  const totals: Record<string, Record<string, string>> = {};
  for (const needle of chosen) {
    const found = rows.get(needle)!.sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name));
    console.log(`\n${needle}${needle === tuneSettings.needle ? ' (the one the app starts with)' : ''}`);
    console.table(Object.fromEntries(found.map((r) => [r.name, {
      'wrong s': r.wrong.toFixed(3), 'moved cents': r.moved.toFixed(2), 'late s': r.late.toFixed(2), 'error cents': r.error.toFixed(2), 'skipped cents': r.skipped?.toFixed(1) ?? '', loss: lossOf(r).toFixed(2),
    }])));
    if (showRings) for (const r of found) if (r.rings) {
      console.log(r.name);
      console.table(r.rings.map((g) => ({ name: g.name, from: g.from, wrong: g.wrong.toFixed(2), behind: g.behind.toFixed(2), error: g.error.toFixed(1), back: g.back.toFixed(1) })));
    }
    const groups = [...new Set(found.map((r) => r.group))];
    const byGroup = groups.map((g) => mean(found.filter((r) => r.group === g).map(lossOf)));
    totals[needle] = { ...Object.fromEntries(groups.map((g, i) => [g, byGroup[i]!.toFixed(2)])), loss: mean(byGroup).toFixed(3) };
  }
  console.log('\nLoss. Lower is better.');
  console.table(totals);
}

const args = process.argv.slice(2);
if (args[0] === '--part') {
  const needle = needles[args[1] as NeedleName];
  process.stdout.write(JSON.stringify(await jobs[args[2]!]!((samples, rate) => play(samples, rate, undefined, needle))));
} else {
  const names = args.filter((a) => !a.startsWith('--'));
  const unknown = names.filter((n) => n !== 'all' && !Object.hasOwn(needles, n));
  if (unknown.length > 0) throw new Error(`No needle called ${unknown.join(', ')}. There are ${Object.keys(needles).join(', ')}.`);
  await score(names.includes('all') ? Object.keys(needles) : names.length > 0 ? names : [tuneSettings.needle], args.includes('--rings'));
}
