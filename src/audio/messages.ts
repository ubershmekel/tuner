import type { EngineModeSettings, StreamReading, TrackedPitch } from '../engine';

/** Main thread to detection worker. Audio itself arrives on the port, straight from the worklet. */
export interface WorkerInit {
  sampleRate: number;
  port: MessagePort;
}

/** May be sent again at any time while listening. */
export interface EngineSettings {
  tracker: EngineModeSettings;
  a4: number;
  /** Also send the columns of a spectrogram. */
  spectrogram: boolean;
}

export type ToWorker = ({ type: 'start' } & WorkerInit & EngineSettings) | ({ type: 'settings' } & EngineSettings);

/** Detection worker to main thread. */
export type WorkerMessage =
  | (StreamReading & {
      type: 'reading';
      /** The steady pitch to display, or null before the first note. */
      pitch: TrackedPitch | null;
      /** Time spent detecting this pitch. */
      detectMs: number;
      /** Samples received since start, and when the last of them arrived. */
      sampleCount: number;
      arrivedMs: number;
    })
  | {
      type: 'spectrum';
      db: Float32Array<ArrayBuffer>;
      binHz: number;
      /** End of the audio it covers, on the same clock as the readings, and how much it covers. */
      time: number;
      seconds: number;
      analyseMs: number;
    }
  | {
      type: 'column';
      /** Levels in dB by pitch. See spectrogram.ts. */
      levels: Float32Array<ArrayBuffer>;
      /** End of the audio it covers, on the same clock as the readings. */
      time: number;
      sounding: boolean;
      analyseMs: number;
    };
