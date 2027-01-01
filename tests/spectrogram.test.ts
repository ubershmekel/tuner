import { expect, it } from 'vitest';
import { COLUMNS_PER_SECOND, hzToRow, PitchEngine, rowToHz, SPECTROGRAM_ROWS, SpectrogramAnalyser, spectrumSettings } from '../src/engine';
import { SpectrogramView } from '../src/ui/spectrogram-view';

const RATES = [44100, 48000];
const sound = (length: number, at: (i: number) => number) => Float32Array.from({ length }, (_, i) => at(i));
const sine = (rate: number, hz: number, amp = 0.1) => (i: number) => amp * Math.sin((2 * Math.PI * hz * i) / rate);
const loudestRow = (levels: Float32Array) => levels.indexOf(Math.max(...levels));

it.each(RATES)('puts a tone at its own pitch and level in every window, at %i Hz', (rate) => {
  const analyser = new SpectrogramAnalyser(rate);
  // Includes both changes of window.
  for (const hz of [60, 110, 220, 250, 300, 440, 880, 1000, 1200, 3000, 7000]) {
    const levels = analyser.analyse(sound(analyser.size, sine(rate, hz)));
    expect(Math.abs(1200 * Math.log2(rowToHz(loudestRow(levels)) / hz)), `${hz} Hz`).toBeLessThan(25);
    // A Hann window loses up to 1.42 dB when a tone falls between two bins.
    expect(Math.abs(Math.max(...levels) + 20), `${hz} Hz`).toBeLessThan(1.43);
  }
});

it('keeps the overtones of a bass string apart', () => {
  const analyser = new SpectrogramAnalyser(48000);
  const e1 = 41.2;
  const levels = analyser.analyse(sound(analyser.size, (i) => [2, 3, 4, 5, 6].reduce((sum, n) => sum + sine(48000, n * e1)(i), 0)));
  const at = (hz: number) => levels[Math.round(hzToRow(hz))]!;
  for (const n of [2, 3, 4, 5]) expect(Math.min(at(n * e1), at((n + 1) * e1)) - at((n + 0.5) * e1)).toBeGreaterThan(30);
});

it('shows a click at the same moment at every pitch', () => {
  const analyser = new SpectrogramAnalyser(48000);
  const click = analyser.size;
  const samples = sound(click * 2, (i) => (i === click ? 1 : 0));
  const loudestAt = [100, 500, 4000].map((hz) => {
    let best = { start: 0, level: -Infinity };
    for (let start = 64; start < click; start += 64) {
      const level = analyser.analyse(samples.subarray(start, start + analyser.size))[Math.round(hzToRow(hz))]!;
      if (level > best.level) best = { start, level };
    }
    return best.start + analyser.size / 2;
  });
  for (const at of loudestAt) expect(Math.abs(at - click)).toBeLessThanOrEqual(64);
});

it('counts both notes and noises as sound, but not the room', () => {
  const rate = 48000;
  let seed = 3;
  const noise = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1;
  const engine = new PitchEngine(rate, spectrumSettings);
  // A second each of: room, a note, room, hiss.
  const samples = sound(rate * 4, (i) => {
    const second = Math.floor(i / rate);
    return noise() * (second === 3 ? 0.05 : 0.001) + (second === 1 ? sine(rate, 220)(i) : 0);
  });
  const heard: number[][] = [[], [], [], []];
  for (let at = 0; at < samples.length; at += 512) {
    engine.push(samples.subarray(at, at + 512));
    for (let r = engine.next(); r; r = engine.next()) {
      const into = r.raw.time % 1;
      if (into > 0.4) heard[Math.floor(r.raw.time)]?.push(Number(r.sounding));
    }
  }
  expect(heard.map((h) => h.reduce((a, b) => a + b, 0) / h.length)).toEqual([0, 1, 0, 1]);
});

const level = (db: number, hz?: number) => {
  const levels = new Float32Array(SPECTROGRAM_ROWS).fill(hz ? -110 : db);
  if (hz) levels[Math.round(hzToRow(hz))] = db;
  return levels;
};
/** Adds seconds of columns from a start time. */
function add(view: SpectrogramView, from: number, seconds: number, sounding: boolean, db = -30): void {
  for (let i = 0; i < Math.round(seconds * COLUMNS_PER_SECOND); i++) view.addColumn(level(db), from + i / COLUMNS_PER_SECOND, sounding);
}
const gaps = (view: SpectrogramView) => view.columns.filter((c) => !c.levels).length;

it('waits while nothing sounds, and marks where silence was left out', () => {
  const view = new SpectrogramView();
  add(view, 0, 5, false);
  expect(view.columns).toHaveLength(0);
  add(view, 5, 1, true);
  add(view, 6, 0.3, false);
  add(view, 6.3, 1, true);
  expect(gaps(view)).toBe(0);
  add(view, 7.3, 10, false);
  const waiting = view.columns.length;
  expect(waiting / COLUMNS_PER_SECOND).toBeLessThan(3);
  add(view, 17.3, 5, false);
  expect(view.columns).toHaveLength(waiting);
  add(view, 22.3, 1, true);
  expect(gaps(view)).toBe(1);
});

it('scrolls through silence if asked to, and can change its mind', () => {
  const view = new SpectrogramView();
  view.pauseInSilence = false;
  add(view, 0, 5, false);
  expect(view.columns).toHaveLength(5 * COLUMNS_PER_SECOND);
  expect(gaps(view)).toBe(0);
  view.pauseInSilence = true;
  add(view, 5, 2, false);
  expect(view.columns).toHaveLength(5 * COLUMNS_PER_SECOND);
  view.pauseInSilence = false;
  add(view, 7, 1, false);
  expect(view.columns).toHaveLength(6 * COLUMNS_PER_SECOND + 1);
  expect(gaps(view)).toBe(1);
});

it('carries on after the microphone restarts its clock', () => {
  const view = new SpectrogramView();
  add(view, 50, 1, true);
  add(view, 0.3, 1, true);
  expect(view.columns).toHaveLength(2 * COLUMNS_PER_SECOND + 1);
  expect(gaps(view)).toBe(1);
});

it('ignores everything while frozen', () => {
  const view = new SpectrogramView();
  add(view, 0, 1, true);
  const before = [...view.columns];
  view.setFrozen(true);
  add(view, 1, 1, true);
  expect(view.columns).toEqual(before);
  view.setFrozen(false);
  add(view, 2, 1, true);
  expect(gaps(view)).toBe(1);
});

it('keeps a limited history, and fits the brightness to what is on screen', () => {
  const view = new SpectrogramView();
  add(view, 0, 1, true, -10);
  expect(view.top).toBe(-10);
  add(view, 1, 10, true, -40);
  expect(view.top).toBe(-10);
  add(view, 11, 10, true, -40);
  expect(view.top).toBe(-40);
  expect(view.columns).toHaveLength(12 * COLUMNS_PER_SECOND);
  add(view, 21, 20, true, -100);
  expect(view.top).toBe(-65);
});
