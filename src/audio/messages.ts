import type { StreamReading } from '../engine';

/** Main thread to detection worker. Audio itself arrives on the port, straight from the worklet. */
export interface WorkerInit {
  sampleRate: number;
  port: MessagePort;
}

/** Detection worker to main thread. */
export type WorkerMessage =
  | (StreamReading & {
      type: 'reading';
      /** Time spent detecting this pitch. */
      detectMs: number;
      /** Samples received since start, and when the last of them arrived. */
      sampleCount: number;
      arrivedMs: number;
    })
  | { type: 'spectrum'; db: Float32Array<ArrayBuffer>; binHz: number; fftSize: number; analyseMs: number };
