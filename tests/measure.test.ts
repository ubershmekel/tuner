import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BENDING_CENTS, centsBetween, findPeaks, fundamentalIn, measureSettings, nearestMultiple, PitchEngine, SoundMeter, SpectrumAnalyser, strongest, strongestOvertones } from '../src/engine';
import { readAudio } from './audio';
import { folder } from './clip-checks';
import { tone } from './tone';
import { voice, VOICE_RATE } from './voice';

interface Result {
  hz: number;
  spreadCents: number;
  seconds: number;
  at: number;
  spectrum: NonNullable<ReturnType<SoundMeter['spectrum']>>;
}

/** Runs audio through the engine and the meter as the app does. Gives each sound as it stood when the next began. */
function measure(samples: Float32Array, rate: number): Result[] {
  const analyser = new SpectrumAnalyser(rate);
  const engine = new PitchEngine(rate, measureSettings, 440, analyser.size);
  const meter = new SoundMeter();
  const out: Result[] = [];
  const last = { sound: null as object | null, at: 0 };
  let readings = 0;
  for (let i = 0; i < samples.length; i += 512) {
    engine.push(samples.subarray(i, i + 512));
    for (let r = engine.next(); r; r = engine.next()) {
      const heard = r.pitch?.heard;
      if (heard) meter.addPitch(heard.time, 440 * 2 ** ((heard.pitch - 69) / 12));
      const latest = readings++ % 3 === 0 ? engine.stream.latest(analyser.size) : null;
      if (latest) meter.addSpectrum(r.raw.time, analyser.size / rate, analyser.analyse(latest), analyser.binHz);
      if (!meter.sound) continue;
      if (meter.sound !== last.sound) {
        last.sound = meter.sound;
        last.at = r.raw.time;
        out.push(null!);
      }
      const spectrum = meter.spectrum();
      if (spectrum) out[out.length - 1] = { ...meter.measurement!, at: last.at, spectrum };
    }
  }
  return out;
}

const pad = (parts: ArrayLike<number>[], rate: number) => {
  const gap = new Float32Array(rate / 2);
  return Float32Array.from([gap, ...parts, gap].flatMap((p) => Array.from(p)));
};

/** Overtones that are not exact multiples, as a real horn's are not. */
const HORN = [[1, 0.1], [2.03, 0.2], [2.95, 0.05], [4.1, 0.02]] as const;
const horn = (hz: number, seconds: number, rate: number) =>
  Float32Array.from({ length: seconds * rate }, (_, i) =>
    HORN.reduce((sum, [ratio, amp]) => sum + amp * Math.sin((2 * Math.PI * hz * ratio * i) / rate), 0),
  );

describe('peaks', () => {
  it.each([44100, 48000])('finds overtones where they really are, at %s Hz', (rate) => {
    const analyser = new SpectrumAnalyser(rate);
    for (const hz of [87.31, 223.5, 440.7, 901.3]) {
      const peaks = findPeaks(analyser.analyse(horn(hz, 0.5, rate)), analyser.binHz);
      expect(peaks).toHaveLength(HORN.length);
      peaks.forEach((p, i) => expect(Math.abs(centsBetween(p.hz, hz * HORN[i]![0]))).toBeLessThan(0.5));
    }
  });

  it('finds none in noise', () => {
    const analyser = new SpectrumAnalyser(VOICE_RATE);
    const { samples } = voice(1, () => 57, { gainDb: () => -200 });
    expect(findPeaks(analyser.analyse(samples), analyser.binHz)).toEqual([]);
  });

  it('counts an overtone that wobbles as one peak, in the middle', () => {
    const analyser = new SpectrumAnalyser(VOICE_RATE);
    const { samples } = voice(1, () => 81, { depth: 40 });
    const peaks = findPeaks(analyser.analyse(samples.subarray(9000)), analyser.binHz);
    const first = peaks.filter((p) => p.hz < 1200);
    expect(first).toHaveLength(1);
    expect(Math.abs(centsBetween(first[0]!.hz, 880))).toBeLessThan(15);
  });

  it('keeps the strongest, in order of pitch', () => {
    const peaks = [{ hz: 100, db: -30 }, { hz: 200, db: -10 }, { hz: 300, db: -20 }];
    expect(strongest(peaks, 2).map((p) => p.hz)).toEqual([200, 300]);
  });

  it('compares overtones with the fundamental in the same spectrum, unless it is too faint', () => {
    const peaks = [{ hz: 60, db: -40 }, { hz: 205, db: -20 }, { hz: 410, db: -10 }, { hz: 640, db: -30 }];
    expect(fundamentalIn(peaks, 200)).toBe(205);
    expect(fundamentalIn(peaks.map((p) => (p.hz === 205 ? { ...p, db: -50 } : p)), 200)).toBe(200);
    const overtones = strongestOvertones(peaks, 200, 5);
    expect(overtones.map((o) => o.hz)).toEqual([410, 640]);
    expect(overtones[0]).toMatchObject({ ratio: 2, relativeDb: 0 });
  });

  it('compares a peak with the nearest multiple of the fundamental', () => {
    expect(nearestMultiple(406, 200)).toMatchObject({ n: 2, hz: 400, cents: expect.closeTo(25.8, 1) });
    expect(nearestMultiple(199, 200)).toMatchObject({ n: 1 });
    expect(nearestMultiple(60, 200)).toBeNull();
  });
});

describe('measuring', () => {
  it('retains the spectrum for each graph note across compressed gaps and microphone restarts', () => {
    const meter = new SoundMeter();
    const first = { from: 1, to: 2, pitch: 57, note: 57, averaged: [] };
    const second = { from: 2.25, to: 3.25, pitch: 81, note: 81, averaged: [] };
    meter.track(first, 7);
    meter.addSpectrum(8.6, 0.34, Float32Array.of(-30, -15), 3);
    meter.restart();
    meter.addSpectrum(0.6, 0.34, Float32Array.of(-10, -20), 2.7);
    meter.track(second, -2.25);
    expect(meter.spectrum(first)).toEqual({ db: Float64Array.of(-30, -15), binHz: 3 });
    expect(meter.spectrum(second)).toEqual({ db: Float64Array.of(-10, -20), binHz: 2.7 });
  });

  it('gives the pitch, length and overtones of a held sound', () => {
    const rate = 48000;
    const hz = 223.5;
    const [sound, ...others] = measure(pad([tone(hz, rate, 2 * rate, [0.1, 0.2, 0.05], 0)], rate), rate);
    expect(others).toEqual([]);
    expect(Math.abs(centsBetween(sound!.hz, hz))).toBeLessThan(0.1);
    expect(sound!.spreadCents).toBeLessThan(0.1);
    expect(Math.abs(sound!.seconds - 2)).toBeLessThan(0.15);
    const peaks = findPeaks(sound!.spectrum.db, sound!.spectrum.binHz);
    expect(peaks).toHaveLength(3);
    peaks.forEach((p, i) => expect(Math.abs(centsBetween(p.hz, hz * (i + 1)))).toBeLessThan(0.5));
  });

  it('measures a sound too short to hold a whole spectrum', () => {
    const rate = 48000;
    const sounds = measure(pad([tone(300, rate, 0.5 * rate, [0.1, 0.2], 0)], rate), rate);
    expect(sounds).toHaveLength(1);
    const peaks = findPeaks(sounds[0]!.spectrum.db, sounds[0]!.spectrum.binHz);
    expect(peaks).toHaveLength(2);
    peaks.forEach((p, i) => expect(Math.abs(centsBetween(p.hz, 300 * (i + 1)))).toBeLessThan(2));
  });

  it('keeps two sounds apart', () => {
    const rate = 48000;
    const gap = new Float32Array(rate / 2);
    const sounds = measure(pad([tone(220, rate, rate, [0.2, 0.1], 0), gap, tone(277, rate, rate, [0.2, 0.1], 0)], rate), rate);
    expect(sounds.map((s) => Math.round(s.hz))).toEqual([220, 277]);
    for (const { hz, spectrum } of sounds) {
      const peaks = findPeaks(spectrum.db, spectrum.binHz);
      expect(peaks.map((p) => Math.round(p.hz / hz))).toEqual([1, 2]);
    }
  });

  it('reports vibrato as spread around the pitch aimed for', () => {
    const [sound] = measure(voice(3, () => 57, { depth: 50 }).samples, VOICE_RATE);
    console.log(`vibrato of 50 cents: average off by ${centsBetween(sound!.hz, 220).toFixed(1)}, spread ${sound!.spreadCents.toFixed(1)}`);
    expect(Math.abs(centsBetween(sound!.hz, 220))).toBeLessThan(5);
    expect(sound!.spreadCents).toBeGreaterThan(30);
    expect(sound!.spreadCents).toBeLessThan(55);
  });

  it('keeps the last sound when the microphone restarts, and then measures a new one', () => {
    const meter = new SoundMeter();
    const db = new Float32Array(8193).fill(-90);
    const blow = (hz: number) => {
      for (let i = 0; i < 90; i++) {
        meter.addPitch(i / 60, hz);
        if (i % 3 === 0) meter.addSpectrum(i / 60, 0.34, db, 2.93);
      }
    };
    blow(220);
    const before = meter.measurement;
    meter.restart();
    expect(meter.holding).toBe(false);
    expect(meter.measurement).toEqual(before);
    blow(330);
    expect(meter.measurement!.hz).toBeCloseTo(330, 3);
  });
});

const path = `${folder}/horns-test-video.wav`;
const audio = existsSync(path) ? await readAudio(path) : null;
describe.skipIf(!audio)('horns-test-video.wav, measured', () => {
  const sounds = audio ? measure(audio.samples, audio.sampleRate) : [];

  it('measures the steadiest horn', () => {
    for (const s of sounds) {
      const overtones = strongestOvertones(findPeaks(s.spectrum.db, s.spectrum.binHz), s.hz, 6);
      console.log(
        `${s.at.toFixed(1)} s: ${s.hz.toFixed(1)} Hz ±${s.spreadCents.toFixed(1)} over ${s.seconds.toFixed(2)} s:`,
        overtones.map((o) => `${o.ratio.toFixed(3)}× ${o.relativeDb.toFixed(0)}`).join(', '),
      );
    }
    // Read off separately, as in follow.test.ts.
    const steady = sounds.find((s) => s.at > 11.8 && s.at < 12.6)!;
    expect(Math.abs(centsBetween(steady.hz, 222.4))).toBeLessThan(25);
  });

  // A blown tube's overtones lock to exact multiples. That only shows while the pitch is steady: the notes
  // here that bend further smear their overtones, by up to 125 cents in the worst one, so the app says so.
  it('finds the overtones of the steady ones within 10 cents of exact multiples', () => {
    const steady = sounds.filter((s) => s.spreadCents < BENDING_CENTS);
    expect(steady).toHaveLength(2);
    for (const s of steady) {
      const overtones = strongestOvertones(findPeaks(s.spectrum.db, s.spectrum.binHz), s.hz, 4);
      expect(overtones).toHaveLength(4);
      for (const o of overtones) expect(Math.abs(nearestMultiple(o.ratio, 1)!.cents)).toBeLessThan(10);
    }
  });
});
