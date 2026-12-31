import { describe, expect, it } from 'vitest';
import { HeldPitch, median, READINGS_PER_SECOND, tune, tuneSettings } from '../src/engine';
import { play } from './play';

const NOISE_CENTS = 0.6;
const SEEDS = 200;

function random(seed: number): () => number {
  let s = seed * 7919 + 1;
  return () => (s = (s * 48271) % 2147483647) / 2147483647;
}
const normal = (rand: () => number) => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());

/** The pitch of a string whose peg turns by `cents` over `seconds`, starting at 1.5 s. */
const turned = (cents: number, seconds: number) => (t: number) => cents * Math.min(1, Math.max(0, (t - 1.5) / seconds));

/** Noisy single readings through Tune's median and hold. `raw` leaves out the median, which is harsher. */
function shown(pitch: (t: number) => number, seed: number, until: number, raw = false): { time: number; cents: number }[] {
  const rand = random(seed);
  const held = new HeldPitch();
  const recent: { time: number; cents: number }[] = [];
  const out = [];
  for (let i = 0; i < until * READINGS_PER_SECOND; i++) {
    const time = i / READINGS_PER_SECOND;
    recent.push({ time, cents: pitch(time) + NOISE_CENTS * normal(rand) });
    while (time - recent[0]!.time >= tuneSettings.medianSeconds) recent.shift();
    if (recent.length < tune.medianReadings) continue;
    out.push({ time, cents: held.step(time, raw ? recent.at(-1)!.cents : median(recent.map((r) => r.cents))) });
  }
  return out;
}

describe.each([0.1, 0.4, 1, 2])('a peg turned over %s s', (seconds) => {
  const stop = 1.5 + seconds;
  it.each([3, -3, 4, -5, 8, -15, 30, -45])('by %s cents reads within 1 cent from 1 s after it stops', (cents) => {
    const errors = Array.from({ length: SEEDS }, (_, seed) =>
      Math.max(...shown(turned(cents, seconds), seed, stop + 3).filter((p) => p.time >= stop + 1).map((p) => Math.abs(p.cents - cents))),
    );
    expect(Math.max(...errors)).toBeLessThan(1);
  });

  it.each([2, -2])('by %s cents reads within 1 cent from 3 s after it stops', (cents) => {
    const errors = Array.from({ length: SEEDS }, (_, seed) =>
      Math.max(...shown(turned(cents, seconds), seed, stop + 5).filter((p) => p.time >= stop + 3).map((p) => Math.abs(p.cents - cents))),
    );
    expect(Math.max(...errors)).toBeLessThan(1);
  });

  it.each([5, -12])('by %s cents never moves the wrong way', (cents) => {
    for (let seed = 0; seed < SEEDS; seed++) {
      const values = shown(turned(cents, seconds), seed, stop + 2).filter((p) => p.time > 1.5).map((p) => p.cents * Math.sign(cents));
      let most = -Infinity;
      let back = 0;
      for (const v of values) {
        most = Math.max(most, v);
        back = Math.max(back, most - v);
      }
      expect(back).toBeLessThan(0.5);
    }
  });
});

it('stays put when no peg is turned', () => {
  for (let seed = 0; seed < SEEDS; seed++) {
    const values = shown(() => 0, seed, 10).filter((p) => p.time > 0.5).map((p) => p.cents);
    expect(Math.max(...values) - Math.min(...values)).toBeLessThan(0.5);
  }
});

it('copes with the same noise on what reaches the hold itself', () => {
  for (const [cents, wait] of [[3, 1], [-3, 1], [8, 1], [2, 3]] as const) {
    const errors = Array.from({ length: SEEDS }, (_, seed) => {
      const after = shown(turned(cents, 0.4), seed, 1.9 + wait + 1, true).filter((p) => p.time >= 1.9 + wait);
      return Math.max(...after.map((p) => Math.abs(p.cents - cents)));
    });
    const late = errors.filter((e) => e >= 1).length;
    console.log(`noise at the hold, ${cents} cents: ${late} of ${SEEDS} seeds late, worst ${Math.max(...errors).toFixed(2)} cents`);
    expect(late).toBe(0);
  }
});

/** The same turns as sound: a ringing string whose pitch also jitters by NOISE_CENTS from moment to moment. */
it.each([
  [110, 3], [110, -3], [196, 6], [329.6, -10], [82.4, 4], [41.2, 5], [1046, -4],
])('a %s Hz string turned by %s cents while ringing reads within 1 cent 1 s later', (hz, cents) => {
  const rate = 44100;
  for (let seed = 1; seed <= 3; seed++) {
    const rand = random(seed);
    const pitch = turned(cents, 0.5);
    let phase = 0;
    let jitter = 0;
    const samples = Float32Array.from({ length: 4 * rate }, (_, i) => {
      const t = i / rate;
      if (i % 735 === 0) jitter = NOISE_CENTS * normal(rand);
      phase += (2 * Math.PI * hz * 2 ** ((pitch(t) + jitter) / 1200)) / rate;
      const wave = Math.sin(phase) + 0.6 * Math.sin(2 * phase) + 0.4 * Math.sin(3 * phase) + 0.2 * Math.sin(4 * phase);
      return t < 0.2 ? 0 : 0.1 * Math.exp(-0.6 * t) * wave + 0.0002 * rand();
    });
    const pitches = play(samples, rate).flatMap((r) => (r.pitch ? [{ time: r.pitch.time, cents: r.pitch.hz }] : [])).map((p) => ({ ...p, cents: 1200 * Math.log2(p.cents / hz) }));
    const late = pitches.filter((p) => p.time >= 3).map((p) => Math.abs(p.cents - cents));
    expect(Math.max(...late)).toBeLessThan(1);
  }
});
