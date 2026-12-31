import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { describe, expect, it } from 'vitest';
import { centsBetween, median, noteName, PitchDetector, type TrackedPitch } from '../src/engine';
import { clips, waiting } from './clips';
import { play, shownIn } from './play';
import { readWav } from './wav';

// The recordings are git-ignored, so each clip only runs where its file exists.
const folder = 'raw-local';
const nameOf = (p: TrackedPitch) => Object.values(noteName(p.note)).join('');

it.skipIf(!existsSync(folder))('lists every recording', () => {
  const stem = (file: string) => basename(file, extname(file));
  const known = new Set([...clips.map((c) => c.file), ...Object.keys(waiting)].map(stem));
  const audio = readdirSync(folder).filter((f) => /\.(wav|mp4|m4a|mov|mp3)$/i.test(f));
  expect(audio.filter((f) => !known.has(stem(f)))).toEqual([]);
});

for (const clip of clips) {
  const path = `${folder}/${clip.file}`;
  describe.skipIf(!existsSync(path))(`${clip.file}, ${clip.about}`, () => {
    if (!existsSync(path)) {
      it('needs the recording', () => {});
      return;
    }
    const { samples, sampleRate } = readWav(readFileSync(path));
    const readings = play(samples, sampleRate);
    const shown = shownIn(readings);
    const between = (from: number, to: number) => readings.filter((r) => r.raw.time >= from && r.raw.time < to);

    // Checks for every clip.

    it('shows the right notes, each within 300 ms', () => {
      // Finds the pluck from the waveform itself, not from the engine's own pluck detector.
      const step = Math.round(sampleRate * 0.01);
      const energy = (t: number) => {
        const at = Math.max(0, Math.round(t * sampleRate));
        return samples.subarray(at, at + step).reduce((sum, v) => sum + v * v, 1e-9);
      };
      const changes = shown.filter((p, i) => shown[i - 1]?.note !== p.note);
      expect(changes.map(nameOf)).toEqual(clip.notes);
      const delays = changes.map((p) => {
        let pluck = p.time;
        let biggest = 0;
        for (let t = p.time - 0.5; t < p.time; t += 0.01) {
          const rise = energy(t) - energy(t - 0.01);
          if (rise > biggest) [biggest, pluck] = [rise, t];
        }
        return (p.time - pluck) * 1000;
      });
      console.log(`${clip.file}: ms to show each note:`, delays.map((d) => d.toFixed(0)).join(', '));
      expect(Math.max(...delays)).toBeLessThan(300);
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
      console.log(`${clip.file}: movement ${(sum / count).toFixed(3)} cents per frame over ${count} frames`);
      expect(count).toBeGreaterThan(clip.steadyFrames);
      expect(sum / count).toBeLessThan(0.25);
    });

    // Checks for what each clip was recorded to show.

    const { medians = [], ringing = [], replucked = [], quiet = [] } = clip;

    it.each(medians)('%s–%s s: the raw detector has median %s Hz within 1 cent', (from, to, hz) => {
      const d = new PitchDetector(sampleRate);
      const got: number[] = [];
      for (let t = from; t <= to; t += 1 / 60) {
        const start = Math.round(t * sampleRate) - (d.windowSize >> 1);
        const r = d.detect(samples.subarray(start, start + d.windowSize));
        if (r.frequency !== null && r.confidence >= 0.85) got.push(r.frequency);
      }
      expect(Math.abs(centsBetween(median(got), hz))).toBeLessThan(1);
    });

    it.each(medians)('%s–%s s shows %s Hz within 1 cent and never another note', (from, to, hz) => {
      const inside = shown.filter((p) => p.time >= from && p.time <= to);
      expect(Math.abs(centsBetween(median(inside.map((p) => p.hz)), hz))).toBeLessThan(1);
      const wrong = inside.filter((p) => Math.abs(centsBetween(p.hz, hz)) > 60);
      expect(wrong.map((p) => `${p.time.toFixed(3)} s: ${p.hz.toFixed(1)} Hz, live ${p.live}`)).toEqual([]);
    });

    it.each(ringing)('%s is followed as it fades', (name, pluck, end, seconds) => {
      const ring = shown.filter((p) => p.time > pluck + 0.3 && p.time < end);
      const live = ring.filter((p) => p.live);
      const wanted = ring.filter((p) => p.time < pluck + seconds);
      const cover = wanted.filter((p) => p.live).length / wanted.length;
      console.log(`${name}: last shown at ${(live.at(-1)!.time - pluck).toFixed(1)} s, live ${(cover * 100).toFixed(0)}% of the first ${seconds} s`);
      expect(live.filter((p) => nameOf(p) !== name)).toEqual([]);
      expect(cover).toBeGreaterThan(0.97);
    });

    it.each(replucked)('%s is not nudged by plucking it again', (name, plucks) => {
      const nudges = plucks.slice(1).map((pluck) => {
        const before = between(0, pluck - 0.03).at(-1)!.pitch!;
        const after = between(pluck, pluck + 0.55).map((r) => r.pitch!).filter((p) => p.live);
        expect(after.length).toBeGreaterThan(20);
        expect(new Set(after.map(nameOf))).toEqual(new Set([name]));
        return Math.max(...after.map((p) => Math.abs(centsBetween(p.hz, before.hz))));
      });
      console.log(`${name}: nudged by ${nudges.map((n) => n.toFixed(2)).join(', ')} cents`);
      expect(Math.max(...nudges)).toBeLessThan(0.75);
    });

    it.each(replucked)('%s settles on the pitch the detector hears', (_, plucks) => {
      const last = plucks.at(-1)!;
      const settled = between(last + 0.8, last + 1.1);
      const heard = median(settled.filter((r) => r.raw.confidence > 0.95).map((r) => r.raw.frequency!));
      expect(Math.abs(centsBetween(median(settled.map((r) => r.pitch!.hz)), heard))).toBeLessThan(0.5);
    });

    it.each(quiet)('shows nothing in the quiet from %s to %s s', (from, to) => {
      expect(shown.filter((p) => p.live && p.time >= from && p.time <= to)).toEqual([]);
    });
  });
}
