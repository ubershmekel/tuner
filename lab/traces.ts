// What a needle hears during each recording, so that needles can be tried in milliseconds instead of seconds.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { glide, GlidingNeedle, quantile, type HeardOvertone, type Hearing, type Needle } from '../src/engine';
import { readAudio } from '../tests/audio';
import { play } from '../tests/play';
import { movements, resultsOf } from '../tests/played-notes';
import { notesOf } from '../tests/recordings';
import { ringResults, sessions, truePitch, type Displayed } from '../tests/tuning-sessions';

/** One reading: what was on the screen, and what the needle was told. */
export interface Step {
  time: number;
  note: number | null;
  live: boolean;
  /** The needle's own numbers: which note it is for, and what happened in order. */
  events: ({ kind: 'begin' | 'interrupt'; needle: number } | { kind: 'shift'; needle: number; cents: number } | { kind: 'hear'; needle: number; flat: HeardOvertone[]; level: number; sinceAttack: number; soft: boolean })[];
}

export interface Trace {
  file: string;
  kind: 'tuning' | 'holding';
  steps: Step[];
  /** For a tuning: the true pitch every 1/60 s from `from`, for each ring. */
  truths?: { from: number; to: number; pitches: (number | null)[] }[];
}

const folder = 'node_modules/.cache/traces';
const median = (v: number[]) => quantile(v, 0.5);

export async function record(file: string): Promise<Trace | null> {
  const path = `raw-local/${file}`;
  if (!existsSync(path)) return null;
  const { samples, sampleRate } = await readAudio(path);
  let events: Step['events'] = [];
  const perStep: Step['events'][] = [];
  let made = 0;
  /** Listens to everything the real needle is told. */
  const spy = (): Needle => {
    const real = new GlidingNeedle();
    const needle = made++;
    return {
      get value() { return real.value; },
      get centre() { return real.centre; },
      get settled() { return real.settled; },
      begin() { events.push({ kind: 'begin', needle }); real.begin(); },
      shift(cents) { events.push({ kind: 'shift', needle, cents }); real.shift(cents); },
      interrupt() { events.push({ kind: 'interrupt', needle }); real.interrupt(); },
      hear(h: Hearing) {
        events.push({ kind: 'hear', needle, flat: h.flatten(h.heard), level: h.level, sinceAttack: h.sinceAttack, soft: h.soft });
        real.hear(h);
      },
    };
  };
  const readings = play(samples, sampleRate, undefined, spy, () => { perStep.push(events); events = []; });
  const session = sessions[file];
  return {
    file,
    kind: session ? 'tuning' : 'holding',
    steps: readings.map(({ raw, pitch }, i) => ({ time: raw.time, note: pitch?.note ?? null, live: pitch?.live ?? false, events: perStep[i]! })),
    truths: session?.rings.map((ring) => {
      const truth = truePitch(samples, sampleRate, ring);
      const [from, to] = ring;
      return { from, to, pitches: Array.from({ length: Math.ceil((to - from) * 60) + 1 }, (_, i) => truth(from + i / 60)).map((p) => (Number.isNaN(p) ? null : p)) };
    }),
  };
}

export const files = [...Object.keys(sessions), 'guitar-fixture-hard-plucks.wav', 'piano-fixture.wav'];

export function load(file: string): Trace {
  return JSON.parse(readFileSync(`${folder}/${file}.json`, 'utf8')) as Trace;
}

/** What another needle would have shown. */
export function replay(trace: Trace, make: () => Needle): Displayed[] {
  const all = new Map<number, Needle>();
  let current: Needle | null = null;
  const of = (n: number) => {
    if (!all.has(n)) all.set(n, make());
    return all.get(n)!;
  };
  return trace.steps.map(({ time, note, live, events }) => {
    for (const e of events) {
      const needle = of(e.needle);
      if (e.kind === 'hear') needle.hear({ ...e, time, heard: e.flat, combine: (h) => median(h.map((o) => o.cents)), flatten: (h) => h, slowness: 1, guardSeconds: glide.doubtSeconds });
      else if (e.kind === 'shift') needle.shift?.(e.cents);
      else if (e.kind === 'interrupt') needle.interrupt();
      else (current = needle).begin();
    }
    return { raw: { time }, pitch: note === null || !current ? null : { note, cents: current.value ?? 0, live, settled: current.settled } };
  });
}

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

/** The part of the score that a needle can change, weighed as in score/case.ts. */
export function lossOf(trace: Trace, make: () => Needle): number {
  const shown = replay(trace, make);
  if (trace.kind === 'holding') return mean([...movements(resultsOf(shown, notesOf(trace.file))).values()].map((m) => m.movement || 0));
  const truths = trace.truths!.map(({ from, pitches }) => (time: number) => pitches[Math.round((time - from) * 60)] ?? NaN);
  const rings = ringResults(shown, truths, sessions[trace.file]!);
  return mean(rings.map((r) => r.wrong * 10 + r.back + r.behind * 5 + r.error));
}

if (process.argv[2] === 'record') {
  mkdirSync(folder, { recursive: true });
  const file = process.argv[3]!;
  const trace = files.includes(file) ? await record(file) : null;
  if (trace) writeFileSync(`${folder}/${trace.file}.json`, JSON.stringify(trace));
}
