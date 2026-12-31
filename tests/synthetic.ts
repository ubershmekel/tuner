import { describe, expect, it } from 'vitest';
import { centsBetween, PitchDetector } from '../src/engine';
import { tone } from './tone';

const shapes = {
  pure: [0.3],
  rich: [0.2, 0.15, 0.1, 0.08, 0.05, 0.03],
  'weak fundamental': [0.03, 0.2, 0.15, 0.1, 0.05],
};

/** One test file per sample rate, so Vitest runs them in parallel. */
export function testSyntheticTones(sampleRate: number): void {
  describe('synthetic tones', () => {
    for (const [name, amps] of Object.entries(shapes)) {
      it(`${name} at ${sampleRate} Hz reads within 0.1 cents from 60 to 1500 Hz`, () => {
        const d = new PitchDetector(sampleRate);
        let worst = 0;
        let worstHz = 0;
        for (let hz = 60; hz <= 1500; hz *= 1.0137) {
          for (const phase of [0, 1, 2.3]) {
            const r = d.detect(tone(hz, sampleRate, d.windowSize, amps, phase));
            const err = r.frequency === null ? Infinity : Math.abs(centsBetween(r.frequency, hz));
            if (err > worst) [worst, worstHz] = [err, hz];
          }
        }
        console.log(`${name} @${sampleRate}: worst ${worst.toFixed(4)} cents at ${worstHz.toFixed(1)} Hz`);
        expect(worst).toBeLessThan(0.1);
      });
    }
  });
}
