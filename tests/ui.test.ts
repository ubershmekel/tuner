import { expect, it } from 'vitest';
import { PitchGraph, tuningOf } from '../src/ui/pitch-graph';
import { StringProgress } from '../src/ui/strings';
import { Zoom } from '../src/ui/zoom';

function hold(zoom: Zoom, cents: (i: number) => number, frames = 180): number {
  for (let i = 0; i < frames; i++) zoom.update(cents(i), 1 / 60);
  return zoom.range;
}

it('zooms in near the target, and back out when the pitch leaves', () => {
  const z = new Zoom();
  expect(hold(z, () => 40)).toBeCloseTo(60, 0);
  expect(hold(z, () => 1)).toBeCloseTo(8, 0);
  expect(hold(z, () => 30)).toBeCloseTo(60, 0);
});

it('does not flicker when the pitch hovers at a zoom boundary', () => {
  const z = new Zoom();
  hold(z, () => 1);
  let min = Infinity;
  let max = 0;
  for (let i = 0; i < 300; i++) {
    z.update(5.2 + Math.sin(i / 3), 1 / 60);
    min = Math.min(min, z.range);
    max = Math.max(max, z.range);
  }
  expect(max - min).toBeLessThan(0.2);
});

it('turns green only within 2 cents', () => {
  expect([-2.1, -2, 0, 2, 2.1].map(tuningOf)).toEqual(['low', 'good', 'good', 'good', 'high']);
});

it('scrolls the graph only while a note sounds', () => {
  const graph = new PitchGraph();
  const add = (time: number, live: boolean) => graph.add({ time, note: 40, cents: 0, live, onset: false });
  for (let i = 0; i <= 100; i++) add(i / 100, true);
  expect(graph.end).toBeCloseTo(1);
  for (let i = 101; i <= 1000; i++) add(i / 100, false);
  expect(graph.end).toBeCloseTo(1);
  add(10.01, true);
  expect(graph.end).toBeCloseTo(1.25);
  // The mic restarted, so audio time went back to the beginning.
  add(0.1, true);
  expect(graph.end).toBeCloseTo(1.5);
});

it('ticks a string only after it is held in tune', () => {
  const s = new StringProgress();
  s.update(40, 1, true, 0);
  s.update(40, 5, true, 0.5);
  s.update(40, 1, true, 0.6);
  s.update(40, 1, true, 1.2);
  expect(s.ticked.has(40)).toBe(false);
  s.update(40, 1, true, 1.4);
  expect(s.ticked.has(40)).toBe(true);
});
