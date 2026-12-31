/** Reads a mono 16-bit PCM or 32-bit float WAV file. */
export function readWav(file: Buffer): { samples: Float32Array; sampleRate: number } {
  let format = 0;
  let bits = 0;
  let sampleRate = 0;
  for (let at = 12; at + 8 <= file.length; ) {
    const id = file.toString('ascii', at, at + 4);
    const size = file.readUInt32LE(at + 4);
    const body = at + 8;
    if (id === 'fmt ') {
      format = file.readUInt16LE(body);
      if (file.readUInt16LE(body + 2) !== 1) throw new Error('Expected mono');
      sampleRate = file.readUInt32LE(body + 4);
      bits = file.readUInt16LE(body + 14);
    } else if (id === 'data') {
      const count = Math.floor(Math.min(size, file.length - body) / (bits / 8));
      if (format === 1 && bits === 16)
        return { sampleRate, samples: Float32Array.from({ length: count }, (_, i) => file.readInt16LE(body + i * 2) / 32768) };
      if (format === 3 && bits === 32)
        return { sampleRate, samples: Float32Array.from({ length: count }, (_, i) => file.readFloatLE(body + i * 4)) };
      throw new Error(`Unsupported WAV: format ${format}, ${bits} bits`);
    }
    at = body + size + (size & 1);
  }
  throw new Error('No audio data');
}
