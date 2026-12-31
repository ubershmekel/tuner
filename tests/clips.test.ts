import { existsSync, readdirSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { expect, it } from 'vitest';
import { checkClip, folder } from './clip-checks';
import { clips, waiting } from './clips';

it.skipIf(!existsSync(folder))('lists every recording', () => {
  const stem = (file: string) => basename(file, extname(file));
  const known = new Set([...clips.map((c) => c.file), ...Object.keys(waiting)].map(stem));
  const audio = readdirSync(folder).filter((f) => /\.(wav|mp4|m4a|mov|mp3)$/i.test(f));
  expect(audio.filter((f) => !known.has(stem(f)))).toEqual([]);
});

for (const clip of clips) await checkClip(clip);
