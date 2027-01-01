import workletUrl from './capture.worklet.ts?worker&url';
import type { EngineSettings, ToWorker, WorkerMessage } from './messages';

export type MicStatus =
  | { state: 'idle' | 'starting' | 'listening' }
  /** Everything is released. Calling start() again is the way back, unless only reloading the page can help. */
  | { state: 'stopped'; reason: string; reload: boolean };

/** What we ask for. Browsers may ignore it, so the page shows what they report instead. */
export const requestedProcessing = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
} as const;

export interface MicInfo {
  contextRate: number;
  baseLatency: number | undefined;
  label: string;
  settings: MediaTrackSettings;
}

interface Session {
  stream?: MediaStream;
  context?: AudioContext;
  worker?: Worker;
  wakeLock?: WakeLockSentinel | undefined;
}

/**
 * File names change with each publish and the old files are deleted, so a page left open since before one
 * cannot load its worker, however often it tries. Reloading gets the new names.
 */
const NOT_LOADED = 'Part of the app could not be loaded. There may be a new version, or no connection. Reload the page to go on.';

/** Longest gap in the audio before we call it stopped. */
const STALL_MS = 2000;

export class Mic {
  onStatus: (status: MicStatus) => void = () => {};
  onMessage: (message: WorkerMessage) => void = () => {};

  private session: Session | null = null;
  private listening = false;
  private lastSound = 0;

  constructor(private settings: EngineSettings) {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || !this.session) return;
      // Phones suspend audio in the background. Try to resume; the stall check reports it if that fails.
      this.lastSound = performance.now();
      void this.session.context?.resume().catch(() => {});
      void this.keepAwake(this.session);
    });
    setInterval(() => this.checkForStall(), 500);
  }

  /** Applies at once, without restarting the audio. */
  configure(settings: EngineSettings): void {
    this.settings = settings;
    this.session?.worker?.postMessage({ type: 'settings', ...settings } satisfies ToWorker);
  }

  /** Must be called from a tap. */
  async start(): Promise<void> {
    this.release();
    const session: Session = (this.session = {});
    const current = () => this.session === session;
    this.onStatus({ state: 'starting' });

    if (!navigator.mediaDevices?.getUserMedia) {
      this.stop(
        window.isSecureContext
          ? 'This browser does not offer microphone access. Try Safari or Chrome.'
          : 'Browsers only allow the microphone on a secure page. Open this page with https://',
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { ...requestedProcessing } });
      if (!current()) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      session.stream = stream;

      // Created after the mic opens, because opening it can change the hardware rate on iPhone.
      const context = (session.context = new AudioContext());
      try {
        await context.audioWorklet.addModule(workletUrl);
      } catch {
        if (current()) this.stop(NOT_LOADED, true);
        return;
      }
      if (!current()) return;

      const worker = (session.worker = new Worker(new URL('./detect.worker.ts', import.meta.url), { type: 'module' }));
      worker.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
        if (!current()) return;
        this.lastSound = performance.now();
        this.onMessage(data);
      };
      worker.onerror = (e) => {
        if (!current()) return;
        // A crash has a message. A script that failed to load has none, and the console says nothing either.
        if (e.message) this.stop(`Pitch detection crashed: ${e.message}`);
        else this.stop(NOT_LOADED, true);
      };

      const node = new AudioWorkletNode(context, 'capture', { numberOfInputs: 1, numberOfOutputs: 1 });
      const channel = new MessageChannel();
      node.port.postMessage(channel.port1, [channel.port1]);
      worker.postMessage(
        { type: 'start', sampleRate: context.sampleRate, port: channel.port2, ...this.settings } satisfies ToWorker,
        [channel.port2],
      );
      context.createMediaStreamSource(stream).connect(node);
      node.connect(context.destination); // Outputs silence. Some browsers skip nodes that lead nowhere.

      stream.getAudioTracks()[0]!.addEventListener('ended', () => {
        if (current()) this.stop('The microphone was disconnected or its permission was removed.');
      });
      context.addEventListener('statechange', () => {
        if (current() && context.state !== 'running' && !document.hidden) void context.resume().catch(() => {});
      });

      void context.resume().catch(() => {});
      this.lastSound = performance.now();
      this.listening = true;
      this.onStatus({ state: 'listening' });
      void this.keepAwake(session);
    } catch (error) {
      if (current()) this.stop(explain(error));
    }
  }

  info(): MicInfo | null {
    const track = this.session?.stream?.getAudioTracks()[0];
    const context = this.session?.context;
    if (!track || !context) return null;
    return {
      contextRate: context.sampleRate,
      baseLatency: context.baseLatency,
      label: track.label,
      settings: track.getSettings(),
    };
  }

  stop(reason: string, reload = false): void {
    this.release();
    this.onStatus({ state: 'stopped', reason, reload });
  }

  private release(): void {
    const s = this.session;
    this.session = null;
    this.listening = false;
    s?.stream?.getTracks().forEach((t) => t.stop());
    s?.worker?.terminate();
    void s?.context?.close().catch(() => {});
    void s?.wakeLock?.release().catch(() => {});
  }

  private checkForStall(): void {
    if (!this.listening || document.hidden || performance.now() - this.lastSound < STALL_MS) return;
    const muted = this.session?.stream?.getAudioTracks()[0]?.muted;
    this.stop(
      muted
        ? 'The phone paused the microphone. A call or another app may be using it.'
        : 'Sound stopped arriving. This can happen after a call, or after switching apps.',
    );
  }

  private async keepAwake(session: Session): Promise<void> {
    try {
      const lock = await navigator.wakeLock?.request('screen');
      if (this.session === session) session.wakeLock = lock;
      else await lock?.release();
    } catch {
      // Unsupported, or refused on low battery. Listening still works.
    }
  }
}

function explain(error: unknown): string {
  const { name, message } = error instanceof Error ? error : { name: '', message: String(error) };
  switch (name) {
    case 'NotAllowedError':
      return 'Microphone access was refused. Allow it for this site in the browser’s settings, then try again.';
    case 'NotFoundError':
      return 'No microphone was found.';
    case 'NotReadableError':
      return 'The microphone is busy. Close other apps that may be using it, then try again.';
    default:
      return `The microphone could not start: ${message}`;
  }
}
