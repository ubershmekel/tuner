import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  centsBetween, median, noteName, PitchDetector, PitchStream, PitchTracker, tuneSettings, type TrackedPitch,
} from '../src/engine';
import { readWav } from './wav';

// The recording is git-ignored, so this can only run where it exists.
const fixture = 'raw-local/guitar-fixture.wav';
const windows: [number, number, number][] = [
  [1.6, 4.2, 110.06],
  [4.8, 5.8, 145.85],
  [9.7, 10.8, 146.85],
  [11.4, 15.2, 195.96],
  [15.7, 16.3, 245.7],
  [21.5, 22.3, 246.9],
  [23.4, 24.0, 328.2],
  [27.6, 28.3, 329.73],
  [29.1, 30.9, 82.43],
];

describe.skipIf(!existsSync(fixture))('guitar recording, raw detector', () => {
  const { samples, sampleRate } = existsSync(fixture)
    ? readWav(readFileSync(fixture))
    : { samples: new Float32Array(), sampleRate: 44100 };
  it.each(windows)('%s–%s s has median %s Hz within 1 cent', (from, to, hz) => {
    const d = new PitchDetector(sampleRate);
    const got: number[] = [];
    let total = 0;
    for (let t = from; t <= to; t += 1 / 60) {
      const centre = Math.round(t * sampleRate);
      const start = centre - (d.windowSize >> 1);
      const r = d.detect(samples.subarray(start, start + d.windowSize));
      total++;
      if (r.frequency !== null && r.confidence >= 0.85) got.push(r.frequency);
    }
    const err = centsBetween(median(got), hz);
    const wrong = got.filter((f) => Math.abs(centsBetween(f, hz)) > 100).length;
    console.log(`${from}-${to}s: ${median(got).toFixed(2)} Hz, ${err.toFixed(2)} cents off, ${got.length}/${total} confident, ${wrong} wrong note`);
    expect(Math.abs(err)).toBeLessThan(1);
  });
});

describe.skipIf(!existsSync(fixture))('guitar recording, as Tune shows it', () => {
  if (!existsSync(fixture)) return;
  const { samples, sampleRate } = readWav(readFileSync(fixture));
  const shown: TrackedPitch[] = [];
  const stream = new PitchStream(sampleRate);
  const tracker = new PitchTracker(tuneSettings);
  for (let i = 0; i < samples.length; i += 512) {
    stream.push(samples.subarray(i, i + 512));
    for (let r = stream.next(); r; r = stream.next()) {
      const p = tracker.update(r);
      if (p) shown.push(p);
    }
  }

  it.each(windows)('%s–%s s shows %s Hz within 1 cent and never another note', (from, to, hz) => {
    const inside = shown.filter((p) => p.time >= from && p.time <= to);
    expect(Math.abs(centsBetween(median(inside.map((p) => p.hz)), hz))).toBeLessThan(1);
    const wrong = inside.filter((p) => Math.abs(centsBetween(p.hz, hz)) > 60);
    expect(wrong.map((p) => `${p.time.toFixed(3)} s: ${p.hz.toFixed(1)} Hz, live ${p.live}`)).toEqual([]);
  });

  it('moves less than 0.25 cents per frame from 250 ms after each pluck', () => {
    let sum = 0;
    let count = 0;
    let pluck = -Infinity;
    for (let i = 1; i < shown.length; i++) {
      const [a, b] = [shown[i - 1]!, shown[i]!];
      if (b.onset) pluck = b.time;
      if (!a.live || !b.live || a.note !== b.note || b.time - pluck < 0.25) continue;
      sum += Math.abs(b.cents - a.cents);
      count++;
    }
    console.log(`movement ${(sum / count).toFixed(3)} cents per frame over ${count} frames`);
    expect(count).toBeGreaterThan(1200); // most of the 33 s, so this cannot pass by skipping frames
    expect(sum / count).toBeLessThan(0.25);
  });

  it('shows each new string within 300 ms', () => {
    // Finds the pluck from the waveform itself, not from the engine's own pluck detector.
    const step = Math.round(sampleRate * 0.01);
    const energy = (t: number) => {
      const at = Math.round(t * sampleRate);
      return samples.subarray(at, at + step).reduce((sum, v) => sum + v * v, 1e-9);
    };
    const changes = shown.filter((p, i) => i > 0 && shown[i - 1]!.note !== p.note);
    const names = changes.map((p) => Object.values(noteName(p.note)).join(''));
    expect(names).toEqual(['A2', 'D3', 'G3', 'B3', 'E4', 'E2', 'A2']);
    const delays = changes.map((p) => {
      let pluck = p.time;
      let biggest = 0;
      for (let t = p.time - 0.5; t < p.time; t += 0.01) {
        const rise = energy(t) - energy(t - 0.01);
        if (rise > biggest) [biggest, pluck] = [rise, t];
      }
      return (p.time - pluck) * 1000;
    });
    console.log('ms to show each new string:', delays.map((d) => d.toFixed(0)).join(', '));
    expect(Math.max(...delays)).toBeLessThan(300);
  });
});
