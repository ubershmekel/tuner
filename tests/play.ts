import { PitchEngine, tuneSettings, type EngineReading, type TrackedPitch, type TrackerSettings } from '../src/engine';

/** Runs audio through the engine as the app would. */
export function play(samples: Float32Array, sampleRate: number, settings: TrackerSettings = tuneSettings): EngineReading[] {
  const engine = new PitchEngine(sampleRate, settings);
  const out: EngineReading[] = [];
  for (let i = 0; i < samples.length; i += 512) {
    engine.push(samples.subarray(i, i + 512));
    for (let r = engine.next(); r; r = engine.next()) out.push(r);
  }
  return out;
}

export const shownIn = (readings: EngineReading[]): TrackedPitch[] => readings.flatMap((r) => r.pitch ?? []);
