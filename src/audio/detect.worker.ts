import { PitchStream, SpectrumAnalyser } from '../engine';
import type { WorkerInit, WorkerMessage } from './messages';

const READINGS_PER_SPECTRUM = 3;

const send = (message: WorkerMessage, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(message, transfer);

self.onmessage = ({ data: { sampleRate, port } }: MessageEvent<WorkerInit>) => {
  const analyser = new SpectrumAnalyser(sampleRate);
  const stream = new PitchStream(sampleRate, Math.max(16384, analyser.size));
  let readings = 0;

  port.onmessage = ({ data: chunk }: MessageEvent<Float32Array>) => {
    stream.push(chunk);
    const arrivedMs = performance.now();
    for (;;) {
      const t0 = performance.now();
      const reading = stream.next();
      if (!reading) return;
      const detectMs = performance.now() - t0;
      send({ type: 'reading', ...reading, detectMs, sampleCount: stream.sampleCount, arrivedMs });

      const samples = readings++ % READINGS_PER_SPECTRUM === 0 ? stream.latest(analyser.size) : null;
      if (samples) {
        const t1 = performance.now();
        const db = analyser.analyse(samples);
        send(
          { type: 'spectrum', db, binHz: analyser.binHz, fftSize: analyser.size, analyseMs: performance.now() - t1 },
          [db.buffer],
        );
      }
    }
  };
};
