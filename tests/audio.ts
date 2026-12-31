import { readFileSync } from 'node:fs';
import { FLACDecoder } from '@wasm-audio-decoders/flac';
import { readWav } from './wav';

/** Reads a mono WAV or FLAC file. */
export async function readAudio(path: string): Promise<{ samples: Float32Array; sampleRate: number }> {
  const file = readFileSync(path);
  if (!path.endsWith('.flac')) return readWav(file);
  const decoder = new FLACDecoder();
  await decoder.ready;
  const { channelData, sampleRate, errors } = await decoder.decodeFile(file);
  decoder.free();
  if (errors.length > 0 || channelData.length !== 1) throw new Error(`Could not read ${path} as mono FLAC`);
  return { samples: channelData[0]!, sampleRate };
}
