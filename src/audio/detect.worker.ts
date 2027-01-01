import { COLUMNS_PER_SECOND, PitchEngine, READINGS_PER_SECOND, SpectrogramAnalyser, SpectrumAnalyser } from '../engine';
import type { ToWorker, WorkerMessage } from './messages';

const READINGS_PER_SPECTRUM = 3;
const READINGS_PER_COLUMN = READINGS_PER_SECOND / COLUMNS_PER_SECOND;

const send = (message: WorkerMessage, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(message, transfer);

let engine: PitchEngine | null = null;
let spectrogram = false;

self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  spectrogram = data.spectrogram;
  if (data.type === 'start') {
    const analyser = new SpectrumAnalyser(data.sampleRate);
    engine = new PitchEngine(data.sampleRate, data.tracker, data.a4, analyser.size);
    listen(engine, analyser, data.port);
  } else if (engine) {
    engine.configure(data.tracker, data.a4);
  }
};

function listen(engine: PitchEngine, analyser: SpectrumAnalyser, port: MessagePort): void {
  const columns = new SpectrogramAnalyser(engine.stream.sampleRate);
  let readings = 0;
  port.onmessage = ({ data: chunk }: MessageEvent<Float32Array>) => {
    engine.push(chunk);
    const arrivedMs = performance.now();
    for (;;) {
      const t0 = performance.now();
      const reading = engine.next();
      if (!reading) return;
      const detectMs = performance.now() - t0;
      const { raw, pitch, sounding } = reading;
      send({ type: 'reading', ...raw, pitch, detectMs, sampleCount: engine.stream.sampleCount, arrivedMs });

      const wide = spectrogram && readings % READINGS_PER_COLUMN === 0 ? engine.stream.latest(columns.size) : null;
      if (wide) {
        const t1 = performance.now();
        const levels = columns.analyse(wide);
        send({ type: 'column', levels, time: raw.time, sounding, analyseMs: performance.now() - t1 }, [levels.buffer]);
      }

      const samples = readings++ % READINGS_PER_SPECTRUM === 0 ? engine.stream.latest(analyser.size) : null;
      if (samples) {
        const t1 = performance.now();
        const db = analyser.analyse(samples);
        const analyseMs = performance.now() - t1;
        const seconds = analyser.size / engine.stream.sampleRate;
        send({ type: 'spectrum', db, binHz: analyser.binHz, time: raw.time, seconds, analyseMs }, [db.buffer]);
      }
    }
  };
}
