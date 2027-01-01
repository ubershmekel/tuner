import { existsSync } from 'node:fs';
import { readAudio } from '../tests/audio';
import { instruments, tuneStrings } from '../tests/made-up-strings';
import { quickResult, quickStrings, quickTurn, quickTurns, sweep, sweepFrom, sweepSound, sweepSounds } from '../tests/quick-pegs';
import { folder } from '../tests/recordings';
import { resample } from '../tests/resample';
import { ringResults, sessions, truePitch, type Displayed, type Ring } from '../tests/tuning-sessions';
import { jumpsIn } from './jumps';
import { mean, type Case, type Faults, type Sound } from './case';

/** Sounds of strings being tuned, where the reading must go along with the peg. */

type Tuning = Parameters<typeof ringResults>[2];
function ringFaults(truths: ((time: number) => number)[], tuning: Tuning) {
  return (readings: Displayed[]): Partial<Faults> => {
    const rings = ringResults(readings, truths, tuning);
    const of = (value: (r: (typeof rings)[number]) => number) => mean(rings.map(value));
    return { wrong: of((r) => r.wrong), stuck: of((r) => r.behind), jumped: mean(tuning.rings.map(([from, to], i) => jumpsIn(readings, from, to, truths[i]!))), moved: of((r) => r.back), error: of((r) => r.error) };
  };
}

async function session(file: string, rate: number): Promise<Sound> {
  const audio = await readAudio(`${folder}/${file}`);
  const samples = rate === audio.sampleRate ? audio.samples : resample(audio.samples, audio.sampleRate, rate);
  const truths = sessions[file]!.rings.map((ring: Ring) => truePitch(samples, rate, ring));
  return { samples, rate, spans: [], judge: ringFaults(truths, sessions[file]!) };
}

/** The pitch is known exactly, and the reading must show every cent on the way. */
function quick(samples: Float32Array, turn: (time: number) => number, midi: number): Sound {
  const judge = (readings: Displayed[]): Partial<Faults> => {
    const { skipped, stuck, error, blank } = quickResult(readings, turn, midi);
    return { skipped, stuck, jumped: jumpsIn(readings, 0.2, Infinity, (t) => midi + turn(t) / 100), error, wrong: blank / 60 };
  };
  return { samples, rate: RATE, spans: [], judge };
}

const RATE = 48000;
const common = { group: 'made-up pegs' as const, heldOut: false };

const quickPegs = (family: string, rough: number): Case[] =>
  Object.entries(quickTurns).flatMap(([name, turn]) => quickStrings.map(([string, hz, midi]) => (
    { ...common, id: `${family}: ${string}, ${name}`, family, seconds: 4, make: () => quick(quickTurn(hz, turn, RATE, rough), turn, midi) })));

export const turning: Case[] = [
  ...Object.keys(sessions).filter((file) => existsSync(`${folder}/${file}`)).flatMap((file) => [44100, 48000].map((rate): Case => (
    { id: `${file}, ${rate / 1000} kHz`, family: file, group: 'real tunings', heldOut: false, seconds: 80, make: () => session(file, rate) }))),
  ...Object.keys(instruments).flatMap((name) => ([1, -1] as const).map((way): Case => ({
    ...common, id: `${name} tuned ${way > 0 ? 'up' : 'down'}`, family: 'made-up instruments tuned', seconds: 25,
    make: () => {
      const made = tuneStrings(instruments[name]!, way, RATE);
      return { samples: made.samples, rate: RATE, spans: [], judge: ringFaults(made.truths, made) };
    },
  }))),
  ...quickPegs('quick pegs', 0),
  ...quickPegs('quick pegs, hand on the string', 3),
  ...[20, 10, 6, 4].flatMap((seconds) => Object.entries(sweepSounds).map(([name, levels]): Case => ({
    ...common, id: `400 to 200 Hz in ${seconds} s, ${name}`, family: 'sliding from 400 to 200 Hz', seconds,
    make: () => quick(sweepSound(seconds, levels, RATE), sweep(seconds), sweepFrom.midi),
  }))),
];
