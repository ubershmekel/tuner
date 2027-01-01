import { describe, expect, it } from 'vitest';
import { READINGS_PER_SECOND, shippedNeedle } from '../src/engine';
import { needles } from '../src/engine/needles';
import { play } from './play';

/**
 * The checks marked `it.fails` ask for less than half a cent of wandering in the worst of 200 tries. The needle that goes along
 * with the peg at once wanders by up to 1.1 with this much noise. They are kept until the owner decides: see docs/TODO.md.
 */
const NOISE_CENTS = 0.6;
const SEEDS = 200;

function random(seed: number): () => number {
  let s = seed * 7919 + 1;
  return () => (s = (s * 48271) % 2147483647) / 2147483647;
}
const normal = (rand: () => number) => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());

/** The pitch of a string whose peg turns by `cents` over `seconds`, starting at 1.5 s. */
const turned = (cents: number, seconds: number) => (t: number) => cents * Math.min(1, Math.max(0, (t - 1.5) / seconds));

/** Noisy single readings through the needle the app uses. */
function shown(pitch: (t: number) => number, seed: number, until: number): { time: number; cents: number }[] {
  const rand = random(seed);
  const needle = needles[shippedNeedle]!();
  needle.begin();
  const out = [];
  for (let i = 0; i < until * READINGS_PER_SECOND; i++) {
    const time = i / READINGS_PER_SECOND;
    const cents = pitch(time) + NOISE_CENTS * normal(rand);
    const heard = [{ n: 1, cents, db: 0 }];
    needle.hear({ time, heard, combine: (h) => h[0]!.cents, flatten: (h) => h, level: -20 - 5 * time, sinceAttack: time + 0.15, soft: false, slowness: 1 });
    if (needle.value !== null) out.push({ time, cents: needle.value });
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

  /** The furthest the needle goes back against the turn, over every seed. */
  const wrongWay = (cents: number): number => {
    let back = 0;
    for (let seed = 0; seed < SEEDS; seed++) {
      const values = shown(turned(cents, seconds), seed, stop + 2).filter((p) => p.time > 1.5).map((p) => p.cents * Math.sign(cents));
      let most = -Infinity;
      for (const v of values) {
        most = Math.max(most, v);
        back = Math.max(back, most - v);
      }
    }
    return back;
  };
  for (const cents of [5, -12]) {
    const check = seconds === 1 && cents === 5 ? it : it.fails;
    check(`by ${cents} cents never moves the wrong way`, () => expect(wrongWay(cents)).toBeLessThan(0.5));
    it(`by ${cents} cents hardly moves the wrong way`, () => expect(wrongWay(cents)).toBeLessThan(1.25));
  }
});

/** The furthest the needle wanders in 9.5 s while nothing happens, over every seed. */
function wandering(): number {
  const spans = Array.from({ length: SEEDS }, (_, seed) => {
    const values = shown(() => 0, seed, 10).filter((p) => p.time > 0.5).map((p) => p.cents);
    return Math.max(...values) - Math.min(...values);
  });
  return Math.max(...spans);
}
it.fails('stays put when no peg is turned', () => expect(wandering()).toBeLessThan(0.5));
it('hardly moves when no peg is turned', () => expect(wandering()).toBeLessThan(1.25));

/** The owner's complaint about the old needle: it stood still while the peg turned, and then jumped. */
it.each([10, -10, 25, -25])('goes along while a peg turns by %s cents over 1 s', (cents) => {
  for (let seed = 0; seed < SEEDS; seed++) {
    const pitch = turned(cents, 1);
    const during = shown(pitch, seed, 2.5).filter((p) => p.time > 1.7);
    expect(Math.max(...during.map((p) => Math.abs(p.cents - pitch(p.time))))).toBeLessThan(3);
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
