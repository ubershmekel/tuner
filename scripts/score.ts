// One number for how well Tune does, lower is better. Run it before and after a change: npm run score
import { existsSync } from 'node:fs';
import { readAudio } from '../tests/audio';
import { key, KEYS, pianoStretch, withoutFundamental } from '../tests/keys';
import { play } from '../tests/play';
import { midiOf, movements, playedNotes, resultsOf } from '../tests/played-notes';
import { resample } from '../tests/resample';

/**
 * What each fault costs. A second of the wrong note is as bad as 10 cents of movement. `error` keeps the hold honest:
 * a frozen reading never moves, but is wrong after a peg is turned.
 */
const COST = { wrongSecond: 10, movedCent: 1, lateSecond: 5, errorCent: 1 };

interface Row {
  name: string;
  /** Average per note. */
  wrong: number;
  moved: number;
  late: number;
  error: number;
}

const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
const lossOf = (r: Row) => r.wrong * COST.wrongSecond + r.moved * COST.movedCent + r.late * COST.lateSecond + r.error * COST.errorCent;

async function recording(file: string, rate: number): Promise<Row | null> {
  const path = `raw-local/${file}`;
  if (!existsSync(path)) return null;
  let { samples, sampleRate } = await readAudio(path);
  if (rate !== sampleRate) [samples, sampleRate] = [resample(samples, sampleRate, rate), rate];
  const readings = play(samples, sampleRate);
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
    wrong: mean(results.map((r) => r.wrongReadings / 60)) + (file === 'guitar-fixture.wav' ? 0 : stray / 60 / results.length),
    moved: turned ? 0 : mean([...movements(results).values()].map((m) => m.movement || 0)),
    late: mean(results.map((r) => r.shownAfter ?? 1)),
    error: 0,
  };
}

/** Every third key, whose true pitch is known. */
function synthetic(name: string, amps?: number[]): Row {
  const rows = KEYS.filter((k) => k % 3 === 0).map((midi) => {
    const off = ((midi * 7) % 31) - 15;
    const last = play(key({ midi, off, amps, stretch: pianoStretch(midi) }), 44100).at(-1)!.pitch;
    return last?.note === midi ? { wrong: 0, error: Math.abs(last.cents - off) } : { wrong: 1, error: 0 };
  });
  return { name, wrong: mean(rows.map((r) => r.wrong)), moved: 0, late: 0, error: mean(rows.map((r) => r.error)) };
}

/** A ringing string retuned over half a second. The error is the average over the 2 s after the peg stops. */
function turnedPegs(): Row {
  const rate = 44100;
  const errors = [2, -3, 5, -8, 15, -30].flatMap((cents, i) => [82.41, 196, 659.26].map((hz) => {
    let phase = 0;
    let seed = 5 + i;
    let jitter = 0;
    const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const samples = Float32Array.from({ length: 4 * rate }, (_, k) => {
      const t = k / rate;
      if (k % 735 === 0) jitter = 0.6 * Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand());
      const now = cents * Math.min(1, Math.max(0, (t - 1.5) / 0.5)) + jitter;
      phase += (2 * Math.PI * hz * 2 ** (now / 1200)) / rate;
      return t < 0.2 ? 0 : 0.1 * Math.exp(-0.6 * t) * (Math.sin(phase) + 0.6 * Math.sin(2 * phase) + 0.4 * Math.sin(3 * phase));
    });
    return mean(play(samples, rate).filter((r) => r.raw.time > 2).map((r) => (r.pitch ? Math.abs(1200 * Math.log2(r.pitch.hz / hz) - cents) : 50)));
  }));
  return { name: 'pegs turned while ringing', wrong: 0, moved: 0, late: 0, error: mean(errors) };
}

const part = process.argv[2];
const jobs: Record<string, () => Promise<Row | null> | Row> = {
  synthetic: () => synthetic('synthetic piano'),
  pegs: turnedPegs,
  hollow: () => synthetic('synthetic, no fundamental', withoutFundamental),
};
for (const file of Object.keys(playedNotes)) for (const rate of [44100, 48000]) jobs[`${file}@${rate}`] = () => recording(file, rate);

if (part) {
  process.stdout.write(JSON.stringify(await jobs[part]!()));
} else {
  // Each part in its own process, side by side.
  const { execFile } = await import('node:child_process');
  const rows = await Promise.all(
    Object.keys(jobs).map((job) => new Promise<Row | null>((done, fail) => execFile(process.execPath, [process.argv[1]!, job], (e, out) => (e ? fail(e) : done(JSON.parse(out)))))),
  );
  const found = rows.filter((r) => r !== null);
  console.table(Object.fromEntries(found.map((r) => [r.name, {
    'wrong s': r.wrong.toFixed(3), 'moved cents': r.moved.toFixed(2), 'late s': r.late.toFixed(2), 'error cents': r.error.toFixed(2), loss: lossOf(r).toFixed(2),
  }])));
  console.log(`Loss: ${mean(found.map(lossOf)).toFixed(3)}`);
}
