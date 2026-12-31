import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { followSettings, HeldNotes, median, PitchEngine, quantile, tuneSettings, type TrackedPitch } from '../src/engine';
import { readAudio } from './audio';
import { folder } from './clip-checks';
import { play, shownIn } from './play';
import { voice, VOICE_RATE, type VoiceOptions } from './voice';

const pitchOf = (p: TrackedPitch) => p.note + p.cents / 100;
const follow = (samples: Float32Array, rate = VOICE_RATE) => shownIn(play(samples, rate, followSettings));

function heldIn(shown: TrackedPitch[]) {
  const held = new HeldNotes();
  for (const { heard } of shown) if (heard) held.add(heard.time, heard.pitch);
  return held.notes;
}

const sung: [string, number, VoiceOptions, number][] = [
  ['ordinary vibrato', 57, { rate: 5.5, depth: 50 }, 0.8],
  ['wide, fast vibrato with swinging loudness', 57, { rate: 6.5, depth: 100, tremoloDb: 8 }, 0.7],
  ['a low voice', 45, { rate: 5.5, depth: 60, tremoloDb: 6 }, 0.8],
  ['a high, breathy voice', 76, { rate: 5.5, depth: 80, tremoloDb: 6, breath: 0.03 }, 0.8],
];

describe.each(sung)('%s', (name, note, options, least) => {
  const shown = follow(voice(3, () => note, options).samples).filter((p) => p.time > 0.5);

  it('appears quickly', () => {
    expect(follow(voice(1, () => note, options).samples)[0]!.time).toBeLessThan(0.3);
  });

  it('stays live and keeps its depth', () => {
    expect(shown.length).toBeGreaterThan(140);
    expect(shown.every((p) => p.live)).toBe(true);
    const pitches = shown.map(pitchOf);
    const kept = (Math.max(...pitches) - Math.min(...pitches)) / ((2 * options.depth!) / 100);
    console.log(`${name}: shows ${(kept * 100).toFixed(0)}% of the vibrato`);
    expect(kept).toBeGreaterThan(least);
    expect(kept).toBeLessThan(1.1);
  });

  it('is one held note whose average is the pitch aimed for', () => {
    const held = heldIn(shown);
    expect(held).toHaveLength(1);
    expect(Math.abs(held[0]!.pitch - note) * 100).toBeLessThan(5);
  });
});

it.each([
  ['up an octave in 1 s', 57, 69, 1],
  ['up an octave in 0.3 s', 57, 69, 0.3],
  ['down an octave in 0.5 s', 64, 52, 0.5],
])('follows a slide %s without a break', (_, from, to, seconds) => {
  const { samples, pitchAt } = voice(3, (t) => from + (to - from) * Math.min(1, Math.max(0, (t - 1) / seconds)));
  const shown = follow(samples).filter((p) => p.time > 0.5);
  expect(shown.every((p) => p.live)).toBe(true);
  const errorAt = (lag: number) => quantile(shown.map((p) => Math.abs(pitchOf(p) - pitchAt(p.time - lag)) * 100), 0.95);
  const lags = Array.from({ length: 13 }, (_, i) => i / 100);
  const lag = lags.reduce((a, b) => (errorAt(b) < errorAt(a) ? b : a));
  console.log(`slide: ${(lag * 1000).toFixed(0)} ms behind, within ${errorAt(lag).toFixed(0)} cents`);
  expect(lag).toBeLessThan(0.08);
  expect(errorAt(lag)).toBeLessThan(20);
});

it.each([
  ['a fifth up', 57, 64, 0],
  ['an octave down, softer', 69, 57, -12],
  ['an octave up, softer', 57, 69, -12],
])('shows a leap of %s within 200 ms and nothing in between', (_, from, to, gain) => {
  const { samples } = voice(3, (t) => (t < 1.5 ? from : to), { gainDb: (t) => (t < 1.5 ? 0 : gain) });
  const shown = follow(samples).filter((p) => p.time > 0.5 && p.live);
  expect(new Set(shown.map((p) => p.note))).toEqual(new Set([from, to]));
  expect(shown.find((p) => p.note === to)!.time).toBeLessThan(1.7);
  expect(heldIn(shown).map((h) => h.note)).toEqual([from, to]);
});

it('shows nothing for noise alone', () => {
  expect(follow(voice(4, () => 57, { breath: 0.004, gainDb: () => -200 }).samples).filter((p) => p.live)).toEqual([]);
});

describe('held notes', () => {
  const hold = (steps: [(t: number) => number, number][]) => {
    const held = new HeldNotes();
    let i = 0;
    for (const [at, seconds] of steps) for (let n = 0; n < seconds * 60; n++) held.add(i++ / 60, at(n / 60));
    return held;
  };

  it('ignores single bad readings', () => {
    const held = new HeldNotes();
    for (let i = 0; i < 90; i++) held.add(i / 60, i % 10 === 5 ? 56.2 : 57);
    expect(held.notes).toHaveLength(1);
    expect(held.notes[0]!.pitch).toBeCloseTo(57, 5);
  });

  it('gives a slide no average', () => {
    expect(hold([[(t) => 50 + 6 * t, 1.5]]).notes).toEqual([]);
  });

  it('keeps the slide out of the averages on either side', () => {
    const { notes } = hold([[() => 57.1, 1], [(t) => 57.1 + 10 * t, 0.4], [() => 61.1, 1]]);
    expect(notes).toHaveLength(2);
    expect(notes[0]!.pitch).toBeCloseTo(57.1, 1);
    expect(notes[1]!.pitch).toBeCloseTo(61.1, 1);
  });

  it('starts afresh after a leap, with none of the old note in the average', () => {
    const { notes } = hold([[() => 60, 0.1], [() => 62, 1], [() => 57, 1]]);
    expect(notes.map((n) => n.pitch)).toEqual([expect.closeTo(62, 5), expect.closeTo(57, 5)]);
  });

  it('leaves out a quick scoop up to the note', () => {
    const { notes } = hold([[(t) => 59.3 + 18 * t, 0.15], [() => 62, 0.5]]);
    expect(notes).toHaveLength(1);
    expect(Math.abs(notes[0]!.pitch - 62)).toBeLessThan(0.05);
  });

  it('starts again after silence', () => {
    const held = new HeldNotes();
    for (let i = 0; i < 60; i++) held.add(i / 60, 57);
    for (let i = 0; i < 60; i++) held.add(1.25 + i / 60, 57);
    expect(held.notes).toHaveLength(2);
  });
});

it('changes mode while a note sounds without losing it', () => {
  const { samples } = voice(3, () => 57);
  const engine = new PitchEngine(VOICE_RATE, followSettings);
  const shown: TrackedPitch[] = [];
  for (let i = 0; i < samples.length; i += 512) {
    if (i === 512 * 90) engine.configure(tuneSettings, 440);
    if (i === 512 * 180) engine.configure(followSettings, 440);
    engine.push(samples.subarray(i, i + 512));
    for (let r = engine.next(); r; r = engine.next()) if (r.pitch) shown.push(r.pitch);
  }
  expect(shown.every((p) => p.live && p.note === 57)).toBe(true);
  expect(shown.at(-1)!.time).toBeGreaterThan(2.9);
});

const horn = `${folder}/horns-test-video.wav`;
const audio = existsSync(horn) ? await readAudio(horn) : null;
describe.skipIf(!audio)('horns-test-video.wav, blown horns with bends', () => {
  const shown = audio ? follow(audio.samples, audio.sampleRate) : [];
  const live = shown.filter((p) => p.live);
  const between = (from: number, to: number) => shown.filter((p) => p.time >= from && p.time <= to);

  // Median of the raw detector with its longer window, read off separately.
  it.each([
    [12.1, 12.5, 222.4],
    [18.1, 18.4, 224.3],
  ])('%s to %s s reads %s Hz within 25 cents', (from, to, hz) => {
    const got = median(between(from, to).map((p) => p.hz));
    expect(Math.abs(1200 * Math.log2(got / hz))).toBeLessThan(25);
  });

  it('follows the rise from 6.6 to 7.4 s without a break', () => {
    const rise = between(6.6, 7.4);
    expect(rise.every((p) => p.live)).toBe(true);
    expect(pitchOf(rise.at(-1)!) - pitchOf(rise[0]!)).toBeGreaterThan(1);
  });

  it('shows nothing in the quiet before the first horn', () => {
    expect(live.filter((p) => p.time < 1.6)).toEqual([]);
  });

  it('finds held notes', () => {
    const held = heldIn(shown);
    console.log('held:', held.map((h) => `${h.from.toFixed(1)}-${h.to.toFixed(1)}: ${h.pitch.toFixed(2)}`).join(', '));
    expect(held.some((h) => h.from < 12.4 && h.to > 12.4 && h.note === 57)).toBe(true);
  });
});
