import { existsSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { checkClip, folder } from './clip-checks';
import { clipOf, cutFolder, cuts } from './clips';

it.skipIf(!existsSync(`${folder}/${cutFolder}`))('has every short clip and no others', () => {
  expect(readdirSync(`${folder}/${cutFolder}`).sort()).toEqual(cuts.map((c) => c.file).sort());
});

for (const cut of cuts) await checkClip(clipOf(cut));
