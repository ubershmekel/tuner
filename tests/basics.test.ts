import { expect, it } from 'vitest';
import { nearestNote, PitchDetector, SpectrumAnalyser } from '../src/engine';
import { tone } from './tone';

it('silence gives no pitch', () => {
  const d = new PitchDetector(48000);
  expect(d.detect(new Float32Array(d.windowSize)).frequency).toBeNull();
});

it('spectrum puts a full-scale sine at 0 dB in the right bin', () => {
  const s = new SpectrumAnalyser(48000);
  const bin = 150;
  const db = s.analyse(tone(bin * s.binHz, 48000, s.size, [1], 0));
  expect(db.indexOf(Math.max(...db))).toBe(bin);
  expect(db[bin]).toBeCloseTo(0, 1);
});

it('names notes', () => {
  expect(nearestNote(440)).toMatchObject({ name: 'A', octave: 4 });
  expect(nearestNote(82.41)).toMatchObject({ name: 'E', octave: 2 });
  expect(nearestNote(261.63)).toMatchObject({ name: 'C', octave: 4 });
  expect(nearestNote(438).cents).toBeCloseTo(-7.89, 1);
});
