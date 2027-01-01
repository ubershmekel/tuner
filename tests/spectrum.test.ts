import { expect, it } from 'vitest';
import { SpectrumAnalyser, type TrackedPitch } from '../src/engine';
import { placeLabels, SpectrumView } from '../src/ui/spectrum-view';

const RATE = 48000;
const analyser = new SpectrumAnalyser(RATE);
/** A spectrum of steady tones, given as Hz and amplitude. */
const spectrumOf = (...tones: [number, number][]) =>
  analyser.analyse(
    Float32Array.from({ length: analyser.size }, (_, i) =>
      tones.reduce((sum, [hz, amp]) => sum + amp * Math.sin((2 * Math.PI * hz * i) / RATE), 0),
    ),
  );
const pitch = (hz: number, live = true): TrackedPitch => ({ time: 0, note: 57, hz, cents: 0, live, settled: true, onset: false, heard: null });
const horn = spectrumOf([220, 0.1], [446, 0.2], [660, 0.05]);
const other = spectrumOf([300, 0.1], [600, 0.02]);

function view() {
  const v = new SpectrumView();
  v.addPitch(pitch(220));
  v.addSpectrum(horn, analyser.binHz, 1);
  return v;
}
const hzs = (v: SpectrumView) => v.peaks.map((p) => Math.round(p.hz));

it('says how far an overtone strays from the exact multiple', () => {
  const v = view();
  v.select(v.peaks[1]!);
  expect(v.describe(440)).toEqual(['446.0 Hz, A4 +23 cents', '23 cents above 2 × 220.0 Hz, strongest']);
  v.select(v.peaks[0]!);
  expect(v.describe(440)![1]).toBe('The fundamental, level −6 dB');
  v.select(v.peaks[2]!);
  expect(v.describe(440)![1]).toMatch(/^Exactly 3 × 220.0 Hz/);
});

it('makes no comparison without a pitch', () => {
  const v = new SpectrumView();
  v.addSpectrum(horn, analyser.binHz, 1);
  v.select(v.peaks[2]!);
  expect(v.describe(440)![1]).toBe('Level −12 dB');
});

it('keeps what it said about a peak once that sound is over', () => {
  const v = view();
  v.select(v.peaks[1]!);
  const said = v.describe(440);
  v.addPitch(pitch(300));
  v.addSpectrum(other, analyser.binHz, 2);
  expect(hzs(v)).toEqual([300, 600]);
  expect(v.describe(440)).toEqual(said);
});

it('ignores everything while frozen', () => {
  const v = view();
  v.setFrozen(true);
  v.addPitch(pitch(300));
  v.addSpectrum(other, analyser.binHz, 2);
  expect(hzs(v)).toEqual([220, 446, 660]);
  expect(v.pitch!.hz).toBe(220);
  v.setFrozen(false);
  v.addSpectrum(other, analyser.binHz, 3);
  expect(hzs(v)).toEqual([300, 600]);
});

it('labels what the curve shows at the moment it is frozen', () => {
  const v = view();
  v.addSpectrum(other, analyser.binHz, 1.05);
  expect(hzs(v)).toEqual([220, 446, 660]);
  v.setFrozen(true);
  expect(hzs(v)).toEqual([300, 600]);
});

it('counts a held peak that moved as one', () => {
  const v = view();
  v.setHolding(true);
  for (let i = 0; i <= 10; i++) v.addSpectrum(spectrumOf([880 + i * 4, 0.1 + (i % 3) * 0.02]), analyser.binHz, 2 + i / 20);
  v.setFrozen(true);
  expect(hzs(v).filter((hz) => hz > 800)).toHaveLength(1);
});

it('holds the highest level of each frequency until turned off', () => {
  const v = view();
  v.setHolding(true);
  v.addSpectrum(other, analyser.binHz, 2);
  expect(hzs(v)).toEqual([220, 300, 446, 600, 660]);
  v.setHolding(false);
  expect(hzs(v)).toEqual([300, 600]);
});

it('offers the curve on screen for saving only while it stands still and has a pitch', () => {
  const v = view();
  expect(v.picture).toBeNull();
  v.setFrozen(true);
  expect(v.picture!.measurement.hz).toBe(220);
  const frozen = v.picture!.spectrum;
  const [k220, k300] = [220, 300].map((hz) => Math.round(hz / frozen.binHz)) as [number, number];
  expect(frozen.db[k220]).toBe(horn[k220]);
  v.setFrozen(false);
  v.setHolding(true);
  v.addSpectrum(other, analyser.binHz, 2);
  expect([v.picture!.spectrum.db[k220], v.picture!.spectrum.db[k300]]).toEqual([horn[k220], other[k300]]);
  v.setFrozen(true);
  v.setHolding(false);
  expect(v.picture!.spectrum.db[k220]).toBe(other[k220]);
});

it('remembers the last moment with a pitch, for saving a note too short to be held', () => {
  const v = new SpectrumView();
  v.addSpectrum(other, analyser.binHz, 0.5);
  expect(v.heard).toBeNull();
  v.addPitch(pitch(220));
  v.addSpectrum(horn, analyser.binHz, 1);
  v.addPitch(pitch(220, false));
  v.addSpectrum(other, analyser.binHz, 2);
  expect(v.heard!.measurement.hz).toBe(220);
  expect(v.heard!.spectrum.db).toEqual(Array.from(horn).slice(0, v.heard!.spectrum.db.length));
  v.reset();
  expect(v.heard).toBeNull();
});

it('offers a picture of a note that has just stopped, but not once it has left the curve', () => {
  const v = view();
  v.addPitch(pitch(220, false));
  v.setFrozen(true);
  expect(v.picture!.measurement.hz).toBe(220);
  v.setFrozen(false);
  v.addSpectrum(spectrumOf(), analyser.binHz, 2);
  v.setFrozen(true);
  expect(v.picture).toBeNull();
});

it('goes on finding peaks after the microphone restarts its clock', () => {
  const v = view();
  v.addSpectrum(other, analyser.binHz, 0.4);
  expect(hzs(v)).toEqual([300, 600]);
});

it('places labels so that none overlap and no line crosses one', () => {
  for (const [xs, rows] of [[[10, 20, 30, 40, 50], 5], [[10, 60, 130, 140, 300], 5], [[5, 200, 390], 3]] as [number[], number][]) {
    const widths = xs.map(() => 100);
    const placed = placeLabels(xs, widths, rows);
    xs.forEach((x, i) =>
      xs.slice(0, i).forEach((earlier, j) => {
        // The line runs from its own row down through every lower one.
        if (placed[j]! >= placed[i]!) expect(earlier + widths[j]!).toBeLessThan(x);
      }),
    );
  }
  expect(placeLabels([0, 200], [100, 100], 4)).toEqual([0, 0]);
});
