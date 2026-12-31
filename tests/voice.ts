export interface VoiceOptions {
  /** Vibrato, in Hz and in cents either side. */
  rate?: number;
  depth?: number;
  /** How far the loudness swings with the vibrato, in dB from loudest to quietest. */
  tremoloDb?: number;
  /** Loudness of the breath relative to full scale. */
  breath?: number;
  /** Level in dB at each moment, on top of the usual one. */
  gainDb?: (t: number) => number;
}

export const VOICE_RATE = 48000;

/**
 * A stand-in for singing: harmonics shaped by the resonances of an "ah", with vibrato, a little
 * random wander and breath noise. `midi` gives the pitch the singer is aiming for at each moment.
 * It is no substitute for a real recording.
 */
export function voice(seconds: number, midi: (t: number) => number, options: VoiceOptions = {}): { samples: Float32Array; pitchAt: (t: number) => number } {
  const { rate = 5.5, depth = 0, tremoloDb = 0, breath = 0.002, gainDb = () => 0 } = options;
  let seed = 7;
  const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1;
  const swing = (t: number) => Math.sin(2 * Math.PI * rate * t);
  const pitchAt = (t: number) => midi(t) + (depth / 100) * swing(t);
  const formant = (hz: number) =>
    [[700, 130, 1], [1200, 150, 0.6], [2600, 250, 0.3]].reduce((sum, [f, width, gain]) => sum + gain! / (1 + ((hz - f!) / width!) ** 2), 0.05);
  let phase = 0;
  let wander = 0;
  const samples = Float32Array.from({ length: seconds * VOICE_RATE }, (_, i) => {
    const t = i / VOICE_RATE;
    wander += (rand() * 4 - wander) * 0.0005;
    const hz = 440 * 2 ** ((pitchAt(t) + wander - 69) / 12);
    phase = (phase + hz / VOICE_RATE) % 1;
    let wave = 0;
    for (let h = 1; h <= 20 && h * hz < 5000; h++) wave += (formant(h * hz) / h) * Math.sin(2 * Math.PI * h * phase);
    const loud = 10 ** ((gainDb(t) + (tremoloDb / 2) * (swing(t) - 1)) / 20);
    return 0.3 * loud * Math.min(1, t / 0.08) * wave + breath * rand();
  });
  return { samples, pitchAt };
}
