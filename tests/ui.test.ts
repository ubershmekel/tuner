import { describe, expect, it } from 'vitest';
import { Captures, isCapture } from '../src/ui/captures';
import type { TrackedPitch } from '../src/engine';
import { PitchGraph } from '../src/ui/pitch-graph';
import { NoteView } from '../src/ui/note-view';
import { StringProgress } from '../src/ui/strings';
import { signed } from '../src/ui/text';
import { tuningOf, Verdict } from '../src/ui/verdict';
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

describe('the verdict', () => {
  const at = (cents: number, note = 45, settled = true): TrackedPitch => ({ time: 0, note, hz: 110, cents, live: true, settled, onset: false, heard: null });
  const judge = (...pitches: TrackedPitch[]) => {
    const v = new Verdict();
    return pitches.map((p) => v.judge(p).tuning);
  };

  it('stays green until past 3 cents, and needs 2 to come back', () => {
    expect(judge(at(2.5), at(1.9), at(2.9), at(-3), at(3.1), at(2.5), at(2))).toEqual(['high', 'good', 'good', 'good', 'high', 'high', 'good']);
  });

  it('says nothing until a note settles, and does not carry green over to another note', () => {
    expect(judge(at(0, 45, false), at(0), at(0, 50, false), at(2.5, 50))).toEqual([null, 'good', null, 'high']);
  });
});

it('leaves a note off the graph until it settles, and still marks its pluck', () => {
  const graph = new PitchGraph();
  const add = (time: number, note: number, settled: boolean, onset = false) => graph.add({ time, note, cents: 5, live: true, settled, onset });
  for (let i = 0; i < 30; i++) add(i / 60, 40, true);
  const { end } = graph;
  for (let i = 30; i < 36; i++) add(i / 60, 45, false, i === 30);
  expect(graph.end).toBe(end);
  expect(graph.extent()!.latest).toBeCloseTo(40.05);
  for (let i = 36; i < 60; i++) add(i / 60, 45, true);
  expect(graph.extent()!.latest).toBeCloseTo(45.05);
  expect(graph.plucks).toHaveLength(1);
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

it('widens immediately to show both ends of a wide leap and zooms in after the old note leaves', () => {
  const view = new NoteView();
  view.update(40, 40, 1 / 60);
  for (let i = 0; i < 90; i++) {
    view.update(40, 80, 1 / 60);
    expect(view.centre - view.half).toBeLessThan(39);
    expect(view.centre + view.half).toBeGreaterThan(81);
  }
  for (let i = 0; i < 300; i++) view.update(80, 80, 1 / 60);
  expect(view.centre).toBeCloseTo(80);
  expect(view.half).toBeCloseTo(4);
});

it('does not move the Follow view for a blip', () => {
  const graph = new PitchGraph();
  const add = (time: number, note: number) => graph.add({ time, note, cents: 0, live: true, onset: false });
  for (let i = 0; i < 60; i++) add(i / 60, 57);
  for (let i = 0; i < 5; i++) add(2 + i / 60, 33);
  expect(graph.extent()).toEqual({ low: 57, high: 57, latest: 57 });
  for (let i = 5; i < 30; i++) add(2 + i / 60, 33);
  expect(graph.extent()).toEqual({ low: 33, high: 57, latest: 33 });
});

it('writes cents with a sign, and none for zero', () => {
  expect([12.34, -12.34, 0.2, -0.2].map((c) => signed(c))).toEqual(['+12', '−12', '0', '0']);
  expect([-12.34, -0.04].map((c) => signed(c, 1))).toEqual(['−12.3', '0.0']);
});

it('reads back a saved capture and refuses a damaged one', () => {
  const good = { id: 1, name: 'Horn', hz: 220, spreadCents: 2, seconds: 1, spectrum: { db: [-90, -80], binHz: 2.9 } };
  expect(isCapture(JSON.parse(JSON.stringify(good)))).toBe(true);
  for (const bad of [null, 3, {}, { ...good, hz: null }, { ...good, spectrum: undefined }, { ...good, spectrum: { db: [null], binHz: 1 } }]) {
    expect(isCapture(bad)).toBe(false);
  }
});

it('keeps one capture of a sound saved twice', () => {
  const captures = new Captures();
  const held = { hz: 220, spreadCents: 3, seconds: 1 };
  const first = captures.add(held, { db: [-20, -30.01], binHz: 3 });
  expect(captures.add({ ...held }, { db: [-20, -30.02], binHz: 3 })).toBe(first);
  expect(captures.add({ ...held, seconds: 2 }, { db: [-20, -30], binHz: 3 })).not.toBe(first);
  expect(captures.add(held, { db: [-20, -31], binHz: 3 })).not.toBe(first);
  expect(captures.list.length).toBe(3);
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
