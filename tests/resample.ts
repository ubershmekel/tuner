/** Windowed-sinc resampling, as a browser does when the microphone and the audio engine run at different rates. */
export function resample(samples: Float32Array, from: number, to: number): Float32Array {
  const HALF = 16;
  const step = from / to;
  const cut = Math.min(1, to / from);
  return Float32Array.from({ length: Math.floor((samples.length - 1) / step) }, (_, i) => {
    const at = i * step;
    const first = Math.ceil(at - HALF);
    let sum = 0;
    for (let k = Math.max(0, first); k < Math.min(samples.length, first + 2 * HALF); k++) {
      const d = k - at;
      const sinc = d === 0 ? 1 : Math.sin(Math.PI * d * cut) / (Math.PI * d * cut);
      sum += samples[k]! * cut * sinc * (0.5 + 0.5 * Math.cos((Math.PI * d) / HALF));
    }
    return sum;
  });
}
