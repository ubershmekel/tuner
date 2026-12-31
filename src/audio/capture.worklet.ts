// Runs on the audio thread. Collects samples into small batches and hands them to the worker.
declare const registerProcessor: (name: string, ctor: unknown) => void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

const BATCH = 512;

class CaptureProcessor extends AudioWorkletProcessor {
  private out: MessagePort | null = null;
  private batch = new Float32Array(BATCH);
  private filled = 0;

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<MessagePort>) => {
      this.out = e.data;
    };
  }

  process(inputs: Float32Array[][]): boolean {
    const input = inputs[0]?.[0];
    if (!input || !this.out) return true;
    for (let at = 0; at < input.length; ) {
      const n = Math.min(BATCH - this.filled, input.length - at);
      this.batch.set(input.subarray(at, at + n), this.filled);
      this.filled += n;
      at += n;
      if (this.filled === BATCH) {
        this.out.postMessage(this.batch, [this.batch.buffer]);
        this.batch = new Float32Array(BATCH);
        this.filled = 0;
      }
    }
    return true;
  }
}

registerProcessor('capture', CaptureProcessor);
