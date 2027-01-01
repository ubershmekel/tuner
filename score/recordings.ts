import { existsSync } from 'node:fs';
import { readAudio } from '../tests/audio';
import { folder, midiOf, recordings, type Recording } from '../tests/recordings';
import { resample } from '../tests/resample';
import type { Case, Sound, Span } from './case';

/**
 * Each recording is played several ways. Nobody knows the true pitch of a real string to a fraction of a cent, but if the
 * whole recording is shifted by a known amount, the reading must shift by the same.
 */
async function load(r: Recording, { shift = 0, rate, skip = 0, hiss }: { shift?: number; rate?: number; skip?: number; hiss?: number } = {}): Promise<Sound> {
  const audio = await readAudio(`${folder}/${r.file}`);
  const speed = 2 ** (shift / 1200);
  const to = rate ?? audio.sampleRate;
  let samples = audio.samples;
  if (shift !== 0 || to !== audio.sampleRate) samples = resample(samples, audio.sampleRate * speed, to);
  samples = samples.slice(skip);
  if (hiss) {
    let seed = 3;
    const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < samples.length; i++) samples[i]! += 10 ** (hiss / 20) * Math.sqrt(3) * (2 * rand() - 1);
  }
  const at = (t: number) => t / speed - skip / to;
  const spans = r.notes.map(([from, end, name, liveUntil]): Span => ({ from: at(from), to: at(end), midi: midiOf(name), liveUntil: liveUntil && at(liveUntil), turning: r.turning }));
  return { samples, rate: to, spans, silent: r.quiet?.map(([a, b]) => [at(a), at(b)]) };
}

export const recorded: Case[] = recordings.filter((r) => r.notes.length > 0 && existsSync(`${folder}/${r.file}`)).flatMap((r) => {
  const common = { family: r.file, group: 'real notes' as const, heldOut: r.heldOut ?? false, seconds: Math.max(...r.notes.map((n) => n[1])) };
  const name = r.file;
  return [
    { ...common, id: name, make: () => load(r) },
    // Phones record at 48 kHz. Starting part way through a reading makes every reading fall somewhere new.
    { ...common, id: `${name}, 48 kHz`, make: () => load(r, { rate: 48000, skip: 270 }) },
    { ...common, id: `${name}, hiss`, make: () => load(r, { hiss: -58 }) },
    { ...common, id: `${name}, -17 cents`, make: () => load(r, { shift: -17 }), shiftOf: { id: name, cents: -17 } },
  ];
});
