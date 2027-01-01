// Cuts the short test clips listed in tests/recordings.ts out of the full recordings. Needs ffmpeg.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { cutFolder, cuts } from '../tests/recordings.ts';

const folder = `raw-local/${cutFolder}`;
mkdirSync(folder, { recursive: true });
for (const [file, source, from, to] of cuts) {
  execFileSync('ffmpeg', [
    '-loglevel', 'error', '-y', '-ss', `${from}`, '-t', `${to - from}`, '-i', `raw-local/${source}`,
    // Drops the recording date and device name, and makes the same file every time.
    '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact',
    '-sample_fmt', 's16', '-compression_level', '12', `${folder}/${file}`,
  ], { stdio: 'inherit' });
}
console.log(`Wrote ${cuts.length} clips to ${folder}`);
