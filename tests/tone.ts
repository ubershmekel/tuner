/** Sum of harmonics; amps[0] is the fundamental. */
export function tone(hz: number, sampleRate: number, length: number, amps: number[], phase: number): Float64Array {
  return Float64Array.from({ length }, (_, i) =>
    amps.reduce((sum, a, h) => {
      const f = hz * (h + 1);
      return f < sampleRate / 2 ? sum + a * Math.sin((2 * Math.PI * f * i) / sampleRate + phase * (h + 1) ** 2) : sum;
    }, 0),
  );
}
